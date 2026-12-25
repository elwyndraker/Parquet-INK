import { getAddress, parseAbiItem, zeroAddress, type Address, type Hex, type Log } from "viem";
import { publicClient } from "../lib/chain";
import { all, logEvent, one, run, tx, type CoinRow } from "../lib/db";
import { HOOKIT, swapTrade } from "../lib/hookit";
import { KRAKT, priceFromSqrt, UNISWAP } from "../lib/krakt";
import { launchpadOf } from "../lib/launchpads";
import { creditPayouts } from "./payouts";

/** Ink's public RPC answers at most 1,000 blocks of logs per query. Blocks are 1 s apart. */
const CHUNK = 1_000n;
const CONFIRMATIONS = 3n;
const ZERO = "0x0000000000000000000000000000000000000000";

const transferEvent = parseAbiItem("event Transfer(address indexed from, address indexed to, uint256 value)");
// Same as HOOK_ABI in lib/krakt.ts, one event each so viem types their arguments.
const buyEvent = parseAbiItem("event Buy(address indexed token, address indexed trader, address indexed referrer, bytes32 marketId, uint256 quoteIn, uint256 tokensOut, uint256 platformFee, uint256 projectFee, uint160 sqrtPriceX96)");
const sellEvent = parseAbiItem("event Sell(address indexed token, address indexed trader, address indexed referrer, bytes32 marketId, uint256 tokensIn, uint256 quoteOut, uint256 platformFee, uint256 projectFee, uint160 sqrtPriceX96)");
const payoutEvent = parseAbiItem("event PayoutPaid(address indexed token, address indexed recipient, address indexed to, uint256 amount)");
// Hookit: trades are the Uniswap v4 pool's own swaps, and fees arrive when the fee wallet claims them.
const swapEvent = parseAbiItem("event Swap(bytes32 indexed id, address indexed sender, int128 amount0, int128 amount1, uint160 sqrtPriceX96, uint128 liquidity, int24 tick, uint24 fee)");
const claimedEvent = parseAbiItem("event Claimed(address indexed account, address indexed currency, uint256 amount)");
const balanceAbi = [{ type: "function", name: "balanceOf", stateMutability: "view", inputs: [{ type: "address" }], outputs: [{ type: "uint256" }] }] as const;

async function cursor(name: string): Promise<bigint | null> {
  const r = await one<{ block: number }>("SELECT block FROM cursors WHERE name = ?", name);
  return r ? BigInt(r.block) : null;
}
async function setCursor(name: string, block: bigint) {
  await run("INSERT INTO cursors (name, block) VALUES (?, ?) ON CONFLICT(name) DO UPDATE SET block = excluded.block", name, Number(block));
}

async function head(): Promise<bigint> {
  return (await publicClient.getBlockNumber({ cacheTime: 0 })) - CONFIRMATIONS;
}

/**
 * For every coin, in a few log queries per chunk:
 *   Transfer (coin)          → holder balances
 *   Buy / Sell (Krakt hook), Swap (Hookit coins' pools) → trades and the price chart (price from the pool's sqrtPriceX96 after the trade)
 *   PayoutPaid (Krakt market), Claimed (Hookit escrow)  → fees reaching the coin's fee wallet: the coin's pot
 */
export async function indexCoinEvents() {
  const coins = await all<CoinRow>("SELECT * FROM coins");
  if (!coins.length) return;
  const latest = await head();
  let from: bigint = (await cursor("coins")) ?? BigInt(Math.min(...coins.map((c) => c.launched_block))) - 1n;
  const byToken = new Map(coins.map((c) => [c.address, c]));
  const tokens = coins.map((c) => getAddress(c.address)) as Address[];
  const hookit = coins.filter((c) => launchpadOf(c.launchpad) === "hookit");
  const byPool = new Map(hookit.map((c) => [c.market_id.toLowerCase(), c]));
  const krakt = coins.filter((c) => launchpadOf(c.launchpad) === "krakt").map((c) => getAddress(c.address)) as Address[];

  for (let i = 0; i < 20 && from < latest; i++) {
    const to: bigint = from + CHUNK < latest ? from + CHUNK : latest;
    const range = { fromBlock: from + 1n, toBlock: to };
    // An empty list would match every coin on Ink, so a launchpad with no coins is not asked.
    const [transfers, buys, sells, payouts, poolSwaps, claims] = await Promise.all([
      publicClient.getLogs({ address: tokens, event: transferEvent, ...range }),
      krakt.length ? publicClient.getLogs({ address: KRAKT.hook, event: buyEvent, args: { token: krakt }, ...range }) : [],
      krakt.length ? publicClient.getLogs({ address: KRAKT.hook, event: sellEvent, args: { token: krakt }, ...range }) : [],
      krakt.length ? publicClient.getLogs({ address: KRAKT.market, event: payoutEvent, args: { token: krakt }, ...range }) : [],
      hookit.length ? publicClient.getLogs({ address: UNISWAP.poolManager, event: swapEvent, args: { id: hookit.map((c) => c.market_id as Hex) }, ...range }) : [],
      hookit.length ? publicClient.getLogs({ address: HOOKIT.feeEscrow, event: claimedEvent, args: { account: hookit.map((c) => getAddress(c.fee_wallet)), currency: zeroAddress }, ...range }) : [],
    ]);
    const swaps = [
      ...buys.map((l) => ({ log: l, token: l.args.token!, side: "buy" as const, trader: l.args.trader!, quote: l.args.quoteIn!, amount: l.args.tokensOut!, sqrt: l.args.sqrtPriceX96! })),
      ...sells.map((l) => ({ log: l, token: l.args.token!, side: "sell" as const, trader: l.args.trader!, quote: l.args.quoteOut!, amount: l.args.tokensIn!, sqrt: l.args.sqrtPriceX96! })),
      ...poolSwaps.flatMap((l) => {
        const c = byPool.get(l.args.id!.toLowerCase());
        const t = c && swapTrade(l, transfers.filter((x) => x.address.toLowerCase() === c.address), c.project_fee_bps);
        return t ? [{ log: l, token: c.address, ...t }] : [];
      }),
    ];
    const ts = await blockTimes([...transfers, ...buys, ...sells, ...poolSwaps], from + 1n, to);
    const touched = new Map<string, Set<string>>();
    for (const log of transfers) {
      const addr = log.address.toLowerCase();
      if (!byToken.has(addr)) continue;
      const set = touched.get(addr) ?? new Set();
      for (const a of [log.args.from, log.args.to]) if (a && a !== ZERO) set.add(a.toLowerCase());
      touched.set(addr, set);
    }
    const trades: unknown[][] = [];
    for (const { log, token, side, trader, quote, amount, sqrt } of swaps) {
      const coin = byToken.get(token.toLowerCase());
      if (!coin || amount === 0n) continue;
      trades.push([log.transactionHash, log.logIndex, coin.address, Number(log.blockNumber), ts(log.blockNumber!), side, trader.toLowerCase(), quote.toString(), amount.toString(), priceFromSqrt(sqrt)]);
    }
    const balances = await readBalances(touched);
    await tx(async () => {
      for (const t of trades) await run("INSERT INTO trades (tx, log_index, coin, block, ts, side, trader, quote_amount, token_amount, price) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING", ...t);
      for (const [coin, holder, bal] of balances) {
        if (bal === 0n) await run("DELETE FROM holders WHERE coin = ? AND holder = ?", coin, holder);
        else await run("INSERT INTO holders (coin, holder, balance) VALUES (?, ?, ?) ON CONFLICT(coin, holder) DO UPDATE SET balance = excluded.balance", coin, holder, bal.toString());
      }
    });
    // Fees: only payouts to the coin's own fee wallet count (it is the only payout wallet).
    for (const c of coins) {
      const mine = launchpadOf(c.launchpad) === "hookit"
        ? claims.filter((p) => p.args.account!.toLowerCase() === c.fee_wallet)
        : payouts.filter((p) => p.args.token!.toLowerCase() === c.address && p.args.to!.toLowerCase() === c.fee_wallet);
      if (mine.length) await creditPayouts(c, mine.map((p) => ({ hash: p.transactionHash, logIndex: p.logIndex, blockNumber: p.blockNumber, amount: p.args.amount! })));
    }
    await setCursor("coins", to);
    from = to;
  }
}

/** Balances read fresh from the token contract, so reprocessing a block range is always safe. */
async function readBalances(touched: Map<string, Set<string>>): Promise<[string, string, bigint][]> {
  const jobs: [string, string][] = [];
  for (const [coin, set] of touched) for (const h of set) jobs.push([coin, h]);
  const out: [string, string, bigint][] = [];
  for (let i = 0; i < jobs.length; i += 200) {
    const slice = jobs.slice(i, i + 200);
    const res = await publicClient.multicall({
      contracts: slice.map(([coin, h]) => ({ address: coin as Address, abi: balanceAbi, functionName: "balanceOf", args: [h as Address] })),
    });
    res.forEach((r, j) => { if (r.status === "success") out.push([slice[j][0], slice[j][1], r.result as bigint]); });
  }
  return out;
}

/** Block timestamps, interpolated between the chunk's ends (Ink blocks are 1 s apart). */
async function blockTimes(logs: Log[], from: bigint, to: bigint): Promise<(b: bigint) => number> {
  if (!logs.length) return () => 0;
  const [a, b] = await Promise.all([publicClient.getBlock({ blockNumber: from }), publicClient.getBlock({ blockNumber: to })]);
  const t0 = Number(a.timestamp), t1 = Number(b.timestamp), span = Number(to - from) || 1;
  return (n: bigint) => Math.round(t0 + ((Number(n - from)) / span) * (t1 - t0));
}

/** Coins launched but not registered (e.g. the worker stopped mid-launch) are picked up by worker/launches.ts. */
export async function logIndexerLag() {
  const c = await cursor("coins");
  if (c === null) return;
  const lag = (await head()) - c;
  if (lag > 600n) await logEvent("warn", `Indexer is ${lag} blocks behind Ink`);
}
