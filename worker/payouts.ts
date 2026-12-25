import { BaseError, ContractFunctionRevertedError, encodeFunctionData, formatEther, formatUnits, getAddress, parseAbi, type Address } from "viem";
import { NATIVE, RULES } from "../lib/config";
import { isContract, publicClient } from "../lib/chain";
import { all, logEvent, now, one, run, tx, type CoinRow } from "../lib/db";
import { disperseAddress, ERC20_ABI, type Launch, type Payout } from "../lib/krakt";
import { buyQuote, fairPrice, RateLimited } from "../lib/lifi";
import { padOf } from "../lib/pads";
import { allocate, chunk, eligible, findBlocked, keepForGas, splitPot, usdValue } from "../lib/payout-math";
import { ethUsdOf, usdOf, weiUsd } from "../lib/prices";
import { rules } from "../lib/settings";
import { firstBuyable } from "../lib/stocks";
import { tokenByAddress, tokenBySymbol, type TokenInfo } from "../lib/tokens";
import { liveTurn, nextSnapshotAt } from "../lib/turns";
import { accountAt, ensureGas, send, settle, step, systemAccount } from "./wallets";

const DISPERSE_ABI = parseAbi(["function disperseToken(address token, address[] to, uint256[] amounts)", "error TransferFailed(address to)"]);
const MAX_UINT = 2n ** 256n - 1n;

/** The coin's launchpad record, as stored (no RPC call). */
export const launchOf = (c: CoinRow): Launch => ({
  token: getAddress(c.address), creator: getAddress(c.fee_wallet), quote: NATIVE, module: getAddress(c.module),
  marketId: c.market_id as `0x${string}`, projectFeeBps: c.project_fee_bps, protocolFeeBps: 0, launchBlock: c.launched_block,
  launchpadId: c.launchpad_id ?? undefined,
});

// ---------------------------------------------------------------------------
// Coin price: the pool's live price × ETH/USD
// ---------------------------------------------------------------------------

export async function coinPriceUsd(c: CoinRow, prices: Map<string, number>): Promise<number> {
  const live = await padOf(c.launchpad).priceEth(launchOf(c)).catch(() => null);
  const eth = live ?? (await one<{ price: number }>("SELECT price FROM trades WHERE coin = ? ORDER BY ts DESC, log_index DESC LIMIT 1", c.address))?.price ?? 0;
  return eth * ethUsdOf(prices);
}

// ---------------------------------------------------------------------------
// Fees: Krakt pays the coin's project fee to its fee wallet as people trade
// (PayoutPaid); Hookit keeps it in its FeeEscrow until the fee wallet claims it
// (Claimed). The indexer and claims both credit them here, once each.
// ---------------------------------------------------------------------------

/** Add fee payouts to the coin's pot, each (tx, log) once, keeping a little ETH in the fee wallet for gas. */
export async function creditPayouts(c: CoinRow, payouts: Payout[], prices?: Map<string, number>) {
  if (!payouts.length) return;
  const fresh: Payout[] = [];
  for (const p of payouts) if (!(await one("SELECT 1 FROM collections WHERE tx = ? AND log_index = ?", p.hash.toLowerCase(), p.logIndex))) fresh.push(p);
  if (!fresh.length) return;
  const total = fresh.reduce((s, p) => s + p.amount, 0n);
  let keep = await gasToKeep(c, total, prices).catch(() => 0n);
  let added = 0n;
  await tx(async () => {
    for (const p of fresh) {
      const k = keep < p.amount ? keep : p.amount;
      keep -= k;
      const ins = await run("INSERT INTO collections (coin, tx, log_index, amount, kept, ts) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING",
        c.address, p.hash.toLowerCase(), p.logIndex, p.amount, k, now());
      if (ins.changes) added += p.amount - k;
    }
    if (added > 0n) {
      const cur = (await one<{ pot: string }>("SELECT pot FROM coins WHERE address = ?", c.address))!;
      await run("UPDATE coins SET pot = ? WHERE address = ?", (BigInt(cur.pot) + added).toString(), c.address);
    }
  });
  if (total > 0n) await logEvent("info", `${c.symbol}: ${formatEther(total)} ETH of fees arrived, ${formatEther(added)} to the pot`);
}

/**
 * Part of fresh fees to leave in the fee wallet as gas money, so its spare ETH reaches the admin's
 * "keep for gas" amount. Skipped while a round or burn is open (some ETH is owed to it then).
 */
async function gasToKeep(c: CoinRow, arrived: bigint, prices?: Map<string, number>): Promise<bigint> {
  const targetUsd = rules().feeWalletReserveUsd;
  const ethUsd = prices ? ethUsdOf(prices) : (await one<{ usd: number }>("SELECT usd FROM prices WHERE token = ?", NATIVE))?.usd ?? 0;
  if (targetUsd <= 0 || ethUsd <= 0) return 0n;
  if (await one("SELECT 1 FROM rounds WHERE coin = ? AND status NOT IN ('done', 'failed')", c.address)) return 0n;
  if (await one("SELECT 1 FROM burns WHERE coin = ? AND status NOT IN ('done', 'failed')", c.address)) return 0n;
  const pot = BigInt((await one<{ pot: string }>("SELECT pot FROM coins WHERE address = ?", c.address))!.pot);
  const balance = await publicClient.getBalance({ address: getAddress(c.fee_wallet) }); // already includes what arrived
  const spare = balance - pot - arrived;
  const target = BigInt(Math.floor((targetUsd / ethUsd) * 1e18));
  return keepForGas(arrived, spare > 0n ? spare : 0n, target);
}

/** Claim fees the launchpad still holds for the coin, once they're worth the gas (always, with `force`). */
export async function collect(c: CoinRow, prices: Map<string, number>, force = false) {
  const wallet = accountAt(c.fee_wallet_idx);
  const launch = launchOf(c);
  const pad = padOf(c.launchpad);
  const owed = await pad.unclaimedFees(launch, wallet.address);
  if (owed === 0n) return;
  if (weiUsd(prices, owed) < (force ? RULES.minSendUsd : rules().collectMinUsd)) return;
  await ensureGas(wallet.address, BigInt(c.pot));
  const hash = await send(wallet, pad.claimCall(launch, wallet.address));
  const receipt = await publicClient.getTransactionReceipt({ hash });
  await creditPayouts(c, pad.paidIn(receipt, launch.token, wallet.address), prices);
}

// ---------------------------------------------------------------------------
// Snapshot: per coin, on its own random 5–10 min clock
// ---------------------------------------------------------------------------

async function exclusions(c: CoinRow): Promise<Set<string>> {
  const ours = (await all<{ address: string }>("SELECT address FROM wallets")).map((w) => w.address);
  const allow = new Set((await all<{ value: string }>("SELECT value FROM config WHERE key LIKE 'allow:%'")).map((r) => r.value.toLowerCase()));
  const set = new Set([
    c.address, ...ours, ...padOf(c.launchpad).protocolOwners(launchOf(c)),
    systemAccount("Ops").address, systemAccount("Buyback").address, systemAccount("Gas tank").address, systemAccount("Deployer").address, systemAccount("Protocol").address,
  ].map((a) => a.toLowerCase()));
  for (const a of allow) set.delete(a);
  return set;
}

/** The coin's rewards in the order to try them: the one on air, then the rest in turn. */
function rewardOrder(c: CoinRow, t: number): string[] {
  const basket: string[] = JSON.parse(c.basket);
  const { index } = liveTurn(basket, c.launched_at, t);
  return basket.map((_, i) => basket[(index + i) % basket.length]);
}

export async function snapshot(c: CoinRow, prices: Map<string, number>) {
  const t = now();
  // Collect once more so the pot is current, then schedule the next snapshot regardless of outcome.
  await collect(c, prices, true).catch((e) => logEvent("warn", `${c.symbol}: claim before snapshot failed: ${short(e)}`));
  const R = rules();
  await run("UPDATE coins SET next_snapshot_at = ? WHERE address = ?", nextSnapshotAt(t, Math.random, R), c.address);
  const fresh = (await one<CoinRow>("SELECT * FROM coins WHERE address = ?", c.address))!;
  const pot = BigInt(fresh.pot);
  const potUsd = weiUsd(prices, pot);
  if (potUsd < R.payoutThresholdUsd) return;

  const price = await coinPriceUsd(c, prices);
  const holders = (await all<{ holder: string; balance: string }>("SELECT holder, balance FROM holders WHERE coin = ?", c.address)).map((h) => [h.holder, BigInt(h.balance)] as [string, bigint]);
  const excluded = await exclusions(c);
  const people: [string, bigint][] = [];
  for (const e of eligible(holders, price, R.minHolderUsd, excluded)) if (!(await isContract(e[0]))) people.push(e);
  if (!people.length) { await logEvent("info", `${c.symbol}: pot $${potUsd.toFixed(2)} but no eligible holders; rolling over`); return; }

  const split = splitPot(pot, R.splitBps);
  // xStock sellers come and go with market hours: pay the reward on air, or the next one that can be bought.
  let stock: TokenInfo | undefined;
  try {
    stock = (await firstBuyable(rewardOrder(c, t), split.holders, getAddress(c.fee_wallet)))?.token;
  } catch (e) {
    if (!(e instanceof RateLimited)) throw e;
    await logEvent("warn", `${c.symbol}: pot $${potUsd.toFixed(2)} rolls over: ${e.message}`);
    return;
  }
  if (!stock) { await logEvent("warn", `${c.symbol}: pot $${potUsd.toFixed(2)}, but none of its rewards can be bought on Ink at a fair price right now; rolling over`); return; }
  const onAir = liveTurn(JSON.parse(c.basket), c.launched_at, t).symbol;

  // What eligible holders held at the snapshot: the base for "paid per $100 held".
  const heldUsd = people.reduce((s, [, bal]) => s + usdValue(bal, price), 0);
  const block = await publicClient.getBlockNumber();
  await tx(async () => {
    const r = (await one<{ id: number }>(
      `INSERT INTO rounds (coin, status, snapshot_block, snapshot_ts, stock, pot, holder_amount, buyback, gas, ops, eligible, held_usd, created_at, updated_at)
       VALUES (?, 'split', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`,
      c.address, Number(block), t, stock.symbol, pot, split.holders, split.buyback, split.gas, split.ops, people.length, heldUsd, t, t,
    ))!;
    for (const [h, bal] of people) await run("INSERT INTO round_payouts (round_id, holder, token, snapshot_balance, amount, status) VALUES (?, ?, ?, ?, '0', 'pending')", r.id, h, stock.symbol, bal);
    await run("UPDATE coins SET pot = '0' WHERE address = ?", c.address);
  });
  await logEvent("info", `${c.symbol}: snapshot, pot $${potUsd.toFixed(2)}, ${people.length} eligible, paying ${stock.symbol}` +
    (stock.symbol !== onAir ? ` (${onAir} was on air but can't be bought on Ink right now)` : ""));
}

// ---------------------------------------------------------------------------
// Execute a round: split → buy (LI.FI) → allocate (+ carried shares) → re-check → send (Disperse)
// ---------------------------------------------------------------------------

export type RoundRow = {
  id: number; coin: string; status: string; stock: string; holder_amount: string; buyback: string; gas: string; ops: string;
  stock_pre: string | null; stock_amount: string | null; snapshot_ts: number;
};

const balanceOf = (token: TokenInfo, who: Address) =>
  token.address === NATIVE
    ? publicClient.getBalance({ address: who })
    : publicClient.readContract({ address: token.address, abi: ERC20_ABI, functionName: "balanceOf", args: [who] });

/** When a round whose buy failed may try again, instead of every 5-second tick. */
const RETRY_MS = 60_000;
const NO_SELLER_MS = 10 * 60_000;
const nextTry = new Map<number, number>();

/** Nothing has been bought yet, so a round can still pay a different stock. */
async function switchStock(r: RoundRow, to: TokenInfo) {
  await tx(async () => {
    await run("UPDATE round_payouts SET token = ? WHERE round_id = ? AND token = ?", to.symbol, r.id, r.stock);
    await run("UPDATE rounds SET stock = ?, stock_pre = NULL, updated_at = ? WHERE id = ?", to.symbol, now(), r.id);
  });
  r.stock = to.symbol;
  r.stock_pre = null;
}

export async function executeRound(r: RoundRow, prices: Map<string, number>) {
  const c = (await one<CoinRow>("SELECT * FROM coins WHERE address = ?", r.coin))!;
  const w = accountAt(c.fee_wallet_idx);
  let stock = tokenBySymbol(r.stock)!;
  const setStatus = (s: string, extra = "", ...params: unknown[]) => run(`UPDATE rounds SET status = ?, updated_at = ?${extra} WHERE id = ?`, s, now(), ...params, r.id);

  if (r.status === "split") {
    const holderAmt = BigInt(r.holder_amount);
    await ensureGas(w.address, BigInt(r.buyback) + BigInt(r.gas) + BigInt(r.ops) + holderAmt + BigInt(c.pot));
    await step(r.id, "buyback", w, async () => (BigInt(r.buyback) > 0n ? { to: systemAccount("Buyback").address, value: BigInt(r.buyback) } : null));
    // The "gas" share is the protocol fee (the creator's launch charge covers gas).
    await step(r.id, "gas", w, async () => (BigInt(r.gas) > 0n ? { to: systemAccount("Protocol").address, value: BigInt(r.gas) } : null));
    await step(r.id, "ops", w, async () => (BigInt(r.ops) > 0n ? { to: systemAccount("Ops").address, value: BigInt(r.ops) } : null));
    await setStatus("swap");
    r.status = "swap";
  }

  if (r.status === "swap") {
    if (Date.now() < (nextTry.get(r.id) ?? 0)) return;
    nextTry.set(r.id, Date.now() + RETRY_MS);
    const amountIn = BigInt(r.holder_amount);
    // Only while no buy is done or in flight (settle throws if one is) may the stock still change.
    let quote: Awaited<ReturnType<typeof buyQuote>> = null;
    if (!(await settle(r.id, "swap")).done) {
      const waiting = async (why: string, until: number) => {
        nextTry.set(r.id, until);
        await run("UPDATE rounds SET error = ? WHERE id = ?", why, r.id);
        await logEvent("warn", `${c.symbol}: round #${r.id} waits: ${why}`);
      };
      let pick;
      try {
        pick = await firstBuyable([...new Set([r.stock, ...rewardOrder(c, now())])], amountIn, w.address);
      } catch (e) {
        if (!(e instanceof RateLimited)) throw e;
        return waiting(e.message, e.resetAt + 1_000);
      }
      if (!pick) return waiting("none of its rewards can be bought on Ink at a fair price right now", Date.now() + NO_SELLER_MS);
      if (pick.token.symbol !== r.stock) {
        await logEvent("info", `${c.symbol}: round #${r.id} pays ${pick.token.symbol} instead of ${r.stock}, which can't be bought right now`);
        await switchStock(r, pick.token);
        stock = pick.token;
      }
      quote = pick.quote;
    }
    if (r.stock_pre === null) {
      const pre = await balanceOf(stock, w.address);
      await run("UPDATE rounds SET stock_pre = ? WHERE id = ?", pre, r.id);
      r.stock_pre = pre.toString();
    }
    await ensureGas(w.address, amountIn + BigInt(c.pot));
    await step(r.id, "swap", w, async () => {
      // ensureGas may have waited on a top-up, but quotes hold their minimum on-chain: a stale one reverts, it can't overpay.
      if (!quote || !fairPrice(quote, rules().maxBuyLossBps)) throw new Error(`no fair quote for ${stock.symbol}; will retry`);
      return { to: quote.to, data: quote.data, value: quote.value };
    });
    const got = (await balanceOf(stock, w.address)) - BigInt(r.stock_pre!);
    if (got <= 0n) throw new Error(`bought ${stock.symbol} but none arrived`);
    await setStatus("allocate", ", error = NULL, stock_amount = ?", got);
    r.stock_amount = got.toString();
    r.status = "allocate";
    nextTry.delete(r.id);
  }

  if (r.status === "allocate") {
    await tx(async () => {
      const rows = await all<{ holder: string; snapshot_balance: string }>("SELECT holder, snapshot_balance FROM round_payouts WHERE round_id = ? AND token = ?", r.id, stock.symbol);
      const weights = rows.map((p) => [p.holder, BigInt(p.snapshot_balance)] as [string, bigint]);
      // xStocks can move a wei less than asked (share rounding): leave one wei per holder unspent.
      const spend = BigInt(r.stock_amount!) - BigInt(weights.length);
      const { shares, dust } = allocate(spend > 0n ? spend : 0n, weights);
      for (const [h, s] of shares) await run("UPDATE round_payouts SET amount = ? WHERE round_id = ? AND holder = ? AND token = ?", s, r.id, h, stock.symbol);
      await addCarry(c.address, stock.address, dust);
      // Shares withheld in earlier rounds go to this round's holders as a bonus.
      for (const k of await all<{ token: string; amount: string }>("SELECT token, amount FROM carry WHERE coin = ? AND amount != '0'", c.address)) {
        const t = tokenByAddress(k.token);
        if (!t || t.symbol === stock.symbol) continue;
        const res = allocate(BigInt(k.amount), weights);
        for (const [h, s] of res.shares) {
          await run("INSERT INTO round_payouts (round_id, holder, token, snapshot_balance, amount, status) VALUES (?, ?, ?, ?, ?, 'pending') ON CONFLICT DO NOTHING",
            r.id, h, t.symbol, weights.find((x) => x[0] === h)![1], s);
        }
        await run("UPDATE carry SET amount = ? WHERE coin = ? AND token = ?", res.dust, c.address, k.token);
      }
      // Same-token carry merges into this round's shares.
      const sameCarry = await one<{ amount: string }>("SELECT amount FROM carry WHERE coin = ? AND token = ?", c.address, stock.address.toLowerCase());
      if (sameCarry && BigInt(sameCarry.amount) > 0n) {
        const res = allocate(BigInt(sameCarry.amount), weights);
        for (const [h, s] of res.shares) {
          // Add as bigint in JS: 18-decimal amounts overflow 64-bit database integers.
          const cur = (await one<{ amount: string }>("SELECT amount FROM round_payouts WHERE round_id = ? AND holder = ? AND token = ?", r.id, h, stock.symbol))!;
          await run("UPDATE round_payouts SET amount = ? WHERE round_id = ? AND holder = ? AND token = ?", BigInt(cur.amount) + s, r.id, h, stock.symbol);
        }
        await run("UPDATE carry SET amount = ? WHERE coin = ? AND token = ?", res.dust, c.address, stock.address.toLowerCase());
      }
      await run("UPDATE rounds SET status = 'send', updated_at = ? WHERE id = ?", now(), r.id);
    });
    r.status = "send";
  }

  if (r.status === "send") {
    await sendAll(r, c, prices);
    const counts = (await one<{ paid: number; withheld: number }>(
      "SELECT COUNT(DISTINCT CASE WHEN status = 'sent' THEN holder END) AS paid, COUNT(DISTINCT CASE WHEN status = 'withheld' THEN holder END) AS withheld FROM round_payouts WHERE round_id = ?", r.id))!;
    // Never claim more was paid out than the ETH that bought it: listed prices of thin stocks can be far off.
    const spent = weiUsd(prices, BigInt(r.holder_amount)), worth = usdOf(prices, stock.address, BigInt(r.stock_amount!));
    const usd = worth > 0 ? Math.min(spent, worth) : spent;
    // One transaction, so a replay after a crash can't add the same round to paid_usd twice.
    await tx(async () => {
      const cur = await one<{ status: string }>("SELECT status FROM rounds WHERE id = ?", r.id);
      if (cur?.status === "done") return;
      await run("UPDATE rounds SET status = 'done', paid = ?, withheld = ?, usd = ?, updated_at = ? WHERE id = ?", counts.paid, counts.withheld, usd, now(), r.id);
      await run("UPDATE coins SET paid_usd = paid_usd + ? WHERE address = ?", usd, c.address);
    });
    await logEvent("info", `${c.symbol}: round #${r.id} paid ${formatUnits(BigInt(r.stock_amount!), stock.decimals)} ${stock.symbol} to ${counts.paid} holders (${counts.withheld} under $${rules().minHolderUsd} at send)`);
  }
}

async function addCarry(coin: string, token: string, amount: bigint) {
  if (amount <= 0n) return;
  const cur = await one<{ amount: string }>("SELECT amount FROM carry WHERE coin = ? AND token = ?", coin, token.toLowerCase());
  const next = (cur ? BigInt(cur.amount) : 0n) + amount;
  await run("INSERT INTO carry (coin, token, amount) VALUES (?, ?, ?) ON CONFLICT(coin, token) DO UPDATE SET amount = excluded.amount", coin, token.toLowerCase(), next);
}

async function sendAll(r: RoundRow, c: CoinRow, prices: Map<string, number>) {
  const w = accountAt(c.fee_wallet_idx);
  const disperse = disperseAddress();
  // Finish batches that were in flight before a restart.
  for (const s of await all<{ step: string }>("SELECT step FROM round_steps WHERE round_id = ? AND step LIKE 'send:%'", r.id)) {
    const hash = await step(r.id, s.step, w, async () => null);
    await run("UPDATE round_payouts SET status = 'sent', tx = ? WHERE round_id = ? AND status = 'sending' AND tx = ?", hash, r.id, s.step);
  }
  await run("UPDATE round_payouts SET status = 'pending', tx = NULL WHERE round_id = ? AND status = 'sending'", r.id);

  const price = await coinPriceUsd(c, prices);
  const tokens = (await all<{ token: string }>("SELECT DISTINCT token FROM round_payouts WHERE round_id = ? AND status = 'pending'", r.id)).map((x) => tokenBySymbol(x.token)!);
  for (const token of tokens) {
    const pending = await all<{ holder: string; amount: string }>("SELECT holder, amount FROM round_payouts WHERE round_id = ? AND token = ? AND status = 'pending'", r.id, token.symbol);
    // Re-check: must still hold the minimum right now.
    const current = await publicClient.multicall({ contracts: pending.map((p) => ({ address: c.address as Address, abi: ERC20_ABI, functionName: "balanceOf", args: [p.holder as Address] })) });
    const minAmount = BigInt(Math.ceil(RULES.minSendUsd / Math.max(prices.get(token.address.toLowerCase()) ?? 0, 1e-12) * 10 ** token.decimals));
    const ok: { holder: string; amount: bigint }[] = [];
    await tx(async () => {
      for (const [i, p] of pending.entries()) {
        const bal = current[i].status === "success" ? (current[i].result as bigint) : 0n;
        const amount = BigInt(p.amount);
        if (usdValue(bal, price) < rules().minHolderUsd || amount < minAmount) {
          await run("UPDATE round_payouts SET status = 'withheld' WHERE round_id = ? AND holder = ? AND token = ?", r.id, p.holder, token.symbol);
          await addCarry(c.address, token.address, amount);
        } else ok.push({ holder: p.holder, amount });
      }
    });
    if (!ok.length) continue;

    const total = ok.reduce((s, x) => s + x.amount, 0n);
    await ensureGas(w.address, BigInt(c.pot));
    await step(r.id, `approve:${token.symbol}`, w, async () => {
      const allowance = await publicClient.readContract({ address: token.address, abi: ERC20_ABI, functionName: "allowance", args: [w.address, disperse] });
      return allowance >= total ? null : { to: token.address, data: encodeFunctionData({ abi: ERC20_ABI, functionName: "approve", args: [disperse, MAX_UINT] }) };
    });

    const batches = chunk(ok, RULES.batchSize);
    for (let b = 0; b < batches.length; b++) {
      let batch = batches[b];
      // A token's transfer rules may block a recipient: drop it (share withheld) and check the rest again.
      while (batch.length) {
        const blocked = await blockedRecipient(w.address, token.address, batch);
        if (!blocked) break;
        await tx(async () => {
          await run("UPDATE round_payouts SET status = 'withheld' WHERE round_id = ? AND holder = ? AND token = ?", r.id, blocked, token.symbol);
          await addCarry(c.address, token.address, batch.find((x) => x.holder === blocked)!.amount);
        });
        batch = batch.filter((x) => x.holder !== blocked);
      }
      if (!batch.length) continue;
      const name = `send:${token.symbol}:${b}`;
      await tx(async () => { for (const x of batch) await run("UPDATE round_payouts SET status = 'sending', tx = ? WHERE round_id = ? AND holder = ? AND token = ?", name, r.id, x.holder, token.symbol); });
      const hash = await step(r.id, name, w, async () => ({
        to: disperse,
        data: encodeFunctionData({ abi: DISPERSE_ABI, functionName: "disperseToken", args: [token.address, batch.map((x) => x.holder as Address), batch.map((x) => x.amount)] }),
      }));
      await run("UPDATE round_payouts SET status = 'sent', tx = ? WHERE round_id = ? AND status = 'sending' AND tx = ?", hash, r.id, name);
    }
  }
}

type Share = { holder: string; amount: bigint };
/** The revert that would stop this batch, or null if it goes through. Network errors are thrown. */
async function batchRevert(from: Address, token: Address, batch: Share[]): Promise<ContractFunctionRevertedError | null> {
  try {
    await publicClient.simulateContract({
      account: from, address: disperseAddress(), abi: DISPERSE_ABI, functionName: "disperseToken",
      args: [token, batch.map((x) => x.holder as Address), batch.map((x) => x.amount)],
    });
    return null;
  } catch (e) {
    const rev = e instanceof BaseError ? (e.walk((x) => x instanceof ContractFunctionRevertedError) as ContractFunctionRevertedError | null) : null;
    if (rev) return rev;
    throw e;
  }
}

/** One recipient the token refuses (xStocks revert for sanctioned wallets), or null when the whole batch goes through. */
async function blockedRecipient(from: Address, token: Address, batch: Share[]): Promise<string | null> {
  const rev = await batchRevert(from, token, batch);
  if (!rev) return null;
  if (rev.data?.errorName === "TransferFailed") return (rev.data.args?.[0] as string).toLowerCase();
  const bad = await findBlocked(batch, async (xs) => !(await batchRevert(from, token, xs)));
  if (!bad) throw new Error(`${tokenByAddress(token)?.symbol ?? token} refuses transfers right now (${rev.shortMessage}); will retry`);
  return bad.holder;
}

export function openRounds(): Promise<RoundRow[]> {
  return all<RoundRow>("SELECT * FROM rounds WHERE status NOT IN ('done', 'failed') ORDER BY id");
}

export const short = (e: unknown) => (e instanceof BaseError ? e.shortMessage : e instanceof Error ? e.message : String(e)).slice(0, 300);
