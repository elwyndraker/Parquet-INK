import { formatUnits } from "viem";
import { all, now, one, type CoinRow } from "./db";
import { holderYield, type Yield } from "./payout-math";
import { ethUsdOf, priceMap, weiUsd } from "./prices";
import { coinImageUrl } from "./ipfs";
import { liveTurn } from "./turns";
import { categoryOf, tokenBySymbol, type Category } from "./tokens";
import { RULES } from "./config";
import { isTagLine } from "./protocols";
import { launchpadOf, type LaunchpadId } from "./launchpads";

const SUPPLY = RULES.supply;
const YIELD_WINDOW = 7 * 86_400;

export type CoinView = {
  address: string; marketId: string; name: string; symbol: string; logo: string | null; description: string;
  feeBps: number; startCapUsd: number; basket: string[]; launchedAt: number;
  priceUsd: number; priceEth: number; mcUsd: number; change24h: number | null; vol24hUsd: number;
  potUsd: number; paidUsd: number; holders: number; live: string; liveEndsAt: number; feeWallet: string;
  socials: Record<string, string>; launchTx: string | null;
  /** Shelf of each basket entry that has one (pre-IPO, yield). */
  categories: Record<string, Category>;
  /** Logo of each basket entry (xStocks' own icons). */
  icons: Record<string, string>;
  /** Last 7 days, for someone who held through every round. */
  yield7d: Yield;
  /** Where it launched; launchpadId is its launch number on Hookit. */
  launchpad: LaunchpadId; launchpadId: string | null;
  /** "rewards" or a protocol id (lib/protocols.ts). */
  protocol: string;
  /** Flywheel: tokens burned (whole tokens), share of the 1B supply, and USD spent buying them. */
  burned: number; burnedPct: number; burnUsd: number;
};

type YieldRow = { id: number; coin: string; ts: number; usd: number; held_usd: number | null; stock: string };

function yieldRows(since: number, coin?: string): Promise<YieldRow[]> {
  return all<YieldRow>(
    `SELECT id, coin, snapshot_ts AS ts, usd, held_usd, stock FROM rounds WHERE status = 'done' AND snapshot_ts >= ?${coin ? " AND coin = ?" : ""}`,
    ...(coin ? [since, coin] : [since]),
  );
}

/** Rounds from before held_usd was recorded: rebuild it from snapshot balances × the last trade before the snapshot. */
async function heldUsdOf(r: YieldRow, c: CoinRow, ethUsd: number): Promise<number> {
  if (r.held_usd !== null) return r.held_usd;
  const [p, bals] = await Promise.all([
    one<{ price: number }>("SELECT price FROM trades WHERE coin = ? AND ts <= ? ORDER BY ts DESC, log_index DESC LIMIT 1", c.address, r.ts),
    all<{ b: string }>("SELECT snapshot_balance AS b FROM round_payouts WHERE round_id = ? AND token = ?", r.id, r.stock),
  ]);
  const total = bals.reduce((s, x) => s + BigInt(x.b), 0n);
  return (Number(total) / 1e18) * (p?.price ?? 0) * ethUsd;
}


function stripBasket(desc: string | null) {
  return (desc ?? "").split("\n").filter((l) => !isTagLine(l)).join("\n").trim();
}

export async function coinView(c: CoinRow, prices?: Map<string, number>, recent?: YieldRow[]): Promise<CoinView> {
  prices ??= await priceMap();
  const ethUsd = ethUsdOf(prices);
  const t = now(), since = t - YIELD_WINDOW;
  const yr = await Promise.all((recent ?? (await yieldRows(since, c.address))).map(async (r) => ({ ts: r.ts, usd: r.usd ?? 0, heldUsd: await heldUsdOf(r, c, ethUsd) })));
  const [last, dayAgo, first, volRow, holdersRow] = await Promise.all([
    one<{ price: number }>("SELECT price FROM trades WHERE coin = ? ORDER BY ts DESC, log_index DESC LIMIT 1", c.address),
    one<{ price: number }>("SELECT price FROM trades WHERE coin = ? AND ts <= ? ORDER BY ts DESC LIMIT 1", c.address, now() - 86400),
    one<{ price: number }>("SELECT price FROM trades WHERE coin = ? ORDER BY ts ASC LIMIT 1", c.address),
    one<{ v: number }>("SELECT COALESCE(SUM(CAST(quote_amount AS DOUBLE PRECISION)), 0) AS v FROM trades WHERE coin = ? AND ts > ?", c.address, now() - 86400),
    one<{ n: number }>("SELECT COUNT(*) AS n FROM holders WHERE coin = ?", c.address),
  ]);
  const vol = volRow!.v, holders = holdersRow!.n;
  const priceEth = last?.price ?? 0;
  const priceUsd = priceEth * ethUsd;
  const base = dayAgo?.price ?? first?.price;
  const basket: string[] = JSON.parse(c.basket);
  const turn = liveTurn(basket, c.launched_at, now());
  return {
    address: c.address, marketId: c.market_id, name: c.name, symbol: c.symbol, logo: coinImageUrl(c.address, c.logo), description: stripBasket(c.description),
    feeBps: c.project_fee_bps, startCapUsd: c.start_cap_usd, basket, launchedAt: c.launched_at,
    priceUsd, priceEth, mcUsd: priceUsd * SUPPLY,
    change24h: last && base ? ((last.price - base) / base) * 100 : null,
    vol24hUsd: (vol / 1e18) * ethUsd,
    potUsd: weiUsd(prices, BigInt(c.pot)), paidUsd: c.paid_usd, holders,
    live: turn.symbol, liveEndsAt: turn.endsAt, feeWallet: c.fee_wallet,
    socials: c.socials ? JSON.parse(c.socials) : {}, launchTx: c.launch_tx,
    categories: Object.fromEntries(basket.flatMap((s) => { const k = categoryOf(s); return k ? [[s, k]] : []; })),
    icons: Object.fromEntries(basket.flatMap((s) => { const i = tokenBySymbol(s)?.icon; return i ? [[s, i]] : []; })),
    yield7d: holderYield(yr, since, c.launched_at, t),
    launchpad: launchpadOf(c.launchpad), launchpadId: c.launchpad_id ?? null,
    protocol: c.protocol, ...burnStats(c, prices),
  };
}

function burnStats(c: CoinRow, prices: Map<string, number>) {
  const burned = Number(formatUnits(BigInt(c.burned ?? "0"), 18));
  return { burned, burnedPct: (burned / SUPPLY) * 100, burnUsd: weiUsd(prices, BigInt(c.burn_eth ?? "0")) };
}

export type BurnView = { id: number; status: string; eth: string; tokens: string | null; usd: number | null; ts: number; txs: { step: string; hash: string }[] };

/** A Flywheel coin's buybacks, newest first, with every transaction as proof. */
export async function burnsOf(coin: string): Promise<BurnView[]> {
  const rows = await all<{ id: number; status: string; eth_in: string; tokens: string | null; usd: number | null; created_at: number }>(
    "SELECT id, status, eth_in, tokens, usd, created_at FROM burns WHERE coin = ? ORDER BY id DESC LIMIT 100", coin,
  );
  // Burn steps are stored under -id (see worker/flywheel.ts). One query for all of them.
  const steps = await stepsOf(rows.map((b) => -b.id));
  return rows.map((b) => ({
    id: b.id, status: b.status, eth: trimNum(formatUnits(BigInt(b.eth_in), 18)), tokens: b.tokens ? trimNum(formatUnits(BigInt(b.tokens), 18), 0) : null,
    usd: b.usd, ts: b.created_at,
    txs: steps.get(-b.id) ?? [],
  }));
}

/** Mined steps (with a tx hash) of many rounds or burns at once, in the order they happened. */
async function stepsOf(ids: number[]): Promise<Map<number, { step: string; hash: string }[]>> {
  const out = new Map<number, { step: string; hash: string }[]>();
  if (!ids.length) return out;
  const rows = await all<{ round_id: number; step: string; hash: string }>(
    `SELECT round_id, step, hash FROM round_steps WHERE round_id IN (${ids.map(() => "?").join(", ")}) AND hash IS NOT NULL ORDER BY seq`, ...ids,
  );
  for (const r of rows) out.set(r.round_id, [...(out.get(r.round_id) ?? []), { step: r.step, hash: r.hash }]);
  return out;
}

/** Totals for the /protocols page. */
export async function protocolStats(protocol: string) {
  const prices = await priceMap();
  const coins = await all<CoinRow>("SELECT * FROM coins WHERE protocol = ? AND status = 'active'", protocol);
  const burns = (await one<{ n: number }>("SELECT COUNT(*) AS n FROM burns b JOIN coins c ON c.address = b.coin WHERE c.protocol = ? AND b.status = 'done'", protocol))!.n;
  const burnUsd = coins.reduce((s, c) => s + burnStats(c, prices).burnUsd, 0);
  return { coins: coins.length, burns, burnUsd };
}

export async function listCoins(): Promise<CoinView[]> {
  const [prices, recent, coins] = await Promise.all([
    priceMap(), yieldRows(now() - YIELD_WINDOW), all<CoinRow>("SELECT * FROM coins WHERE status = 'active' ORDER BY created_at DESC"),
  ]);
  return Promise.all(coins.map((c) => coinView(c, prices, recent.filter((r) => r.coin === c.address))));
}

export type RoundView = { id: number; coin: string; coinSymbol: string; stock: string; amount: string; usd: number; paid: number; withheld: number; eligible: number; status: string; ts: number; txs: string[] };

export async function rounds(where = "", ...params: unknown[]): Promise<RoundView[]> {
  const rows = await all<{ id: number; coin: string; symbol: string; stock: string; stock_amount: string | null; usd: number | null; paid: number; withheld: number; eligible: number; status: string; snapshot_ts: number }>(
    `SELECT r.*, c.symbol FROM rounds r JOIN coins c ON c.address = r.coin ${where} ORDER BY r.id DESC LIMIT 100`, ...params,
  );
  const steps = await stepsOf(rows.map((r) => r.id));
  return rows.map((r) => ({
    id: r.id, coin: r.coin, coinSymbol: r.symbol, stock: r.stock,
    amount: r.stock_amount ? trimNum(formatUnits(BigInt(r.stock_amount), tokenBySymbol(r.stock)?.decimals ?? 18)) : "…",
    usd: r.usd ?? 0, paid: r.paid, withheld: r.withheld, eligible: r.eligible, status: r.status, ts: r.snapshot_ts,
    txs: (steps.get(r.id) ?? []).map((s) => s.hash),
  }));
}

export async function stats() {
  const s = (await one<{ coins: number; paid: number }>("SELECT COUNT(*) AS coins, COALESCE(SUM(paid_usd), 0) AS paid FROM coins"))!;
  const holders = (await one<{ n: number }>("SELECT COUNT(DISTINCT holder) AS n FROM round_payouts WHERE status = 'sent'"))!.n;
  return { coins: s.coins, paidUsd: s.paid, holdersPaid: holders };
}

export async function candles(coin: string, tfSec: number, ethUsd: number) {
  const dec = 18;
  const pairUsd = ethUsd;
  const rows = await all<{ ts: number; price: number; quote_amount: string }>("SELECT ts, price, quote_amount FROM trades WHERE coin = ? ORDER BY ts, log_index", coin);
  const out: { time: number; open: number; high: number; low: number; close: number; volume: number }[] = [];
  for (const r of rows) {
    const t = Math.floor(r.ts / tfSec) * tfSec;
    const p = r.price * pairUsd;
    const vol = (Number(r.quote_amount) / (10 ** dec)) * (pairUsd > 0 ? pairUsd : 1);
    const last = out[out.length - 1];
    if (last && last.time === t) {
      last.high = Math.max(last.high, p); last.low = Math.min(last.low, p); last.close = p; last.volume += vol;
    } else {
      const open = last ? last.close : p;
      out.push({ time: t, open, high: Math.max(open, p), low: Math.min(open, p), close: p, volume: vol });
    }
  }
  return out;
}

export function trimNum(s: string, dp = 6) {
  const [i, f = ""] = s.split(".");
  const ff = f.slice(0, dp).replace(/0+$/, "");
  return ff ? `${i}.${ff}` : i;
}

