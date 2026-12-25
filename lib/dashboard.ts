import { formatUnits } from "viem";
import { all, now, one, type CoinRow } from "./db";
import { ethUsdOf, priceMap, usdOf, weiUsd } from "./prices";
import { tokenBySymbol } from "./tokens";

/** Everything the Transparency dashboard shows, valued in USD at current prices. */
export async function dashboard() {
  const [prices, coins, doneRounds, allRounds, collections, tradeTotals, carry, payoutsRow, sent] = await Promise.all([
    priceMap(),
    all<CoinRow>("SELECT * FROM coins"),
    all<{ id: number; coin: string; stock: string; usd: number | null; snapshot_ts: number; pot: string; buyback: string; gas: string; ops: string; holder_amount: string }>(
      "SELECT id, coin, stock, usd, snapshot_ts, pot, buyback, gas, ops, holder_amount FROM rounds WHERE status = 'done'",
    ),
    all<{ coin: string; buyback: string; gas: string; ops: string; holder_amount: string }>("SELECT coin, buyback, gas, ops, holder_amount FROM rounds"),
    all<{ coin: string; amount: string }>("SELECT coin, amount FROM collections"),
    all<{ coin: string; n: number; v: number; n24: number; v24: number }>(
      `SELECT coin, COUNT(*) AS n, COALESCE(SUM(CAST(quote_amount AS DOUBLE PRECISION)), 0) AS v,
              COUNT(*) FILTER (WHERE ts > ?) AS n24,
              COALESCE(SUM(CAST(quote_amount AS DOUBLE PRECISION)) FILTER (WHERE ts > ?), 0) AS v24
       FROM trades GROUP BY coin`, now() - 86400, now() - 86400),
    all<{ token: string; amount: string }>("SELECT token, amount FROM carry"),
    one<{ sent: number; withheld: number; holders: number }>(
      "SELECT COUNT(*) FILTER (WHERE status = 'sent') AS sent, COUNT(*) FILTER (WHERE status = 'withheld') AS withheld, COUNT(DISTINCT CASE WHEN status = 'sent' THEN holder END) AS holders FROM round_payouts",
    ),
    all<{ token: string; amount: string }>("SELECT token, amount FROM round_payouts WHERE status = 'sent'"),
  ]);
  const byAddr = new Map(coins.map((c) => [c.address, c]));
  const pairUsd = (_c: CoinRow, raw: bigint) => weiUsd(prices, raw);

  const rewardsUsd = doneRounds.reduce((s, r) => s + (r.usd ?? 0), 0);

  const split = { holders: 0, buyback: 0, gas: 0, ops: 0 };
  for (const r of allRounds) {
    const c = byAddr.get(r.coin);
    if (!c) continue;
    split.holders += pairUsd(c, BigInt(r.holder_amount));
    split.buyback += pairUsd(c, BigInt(r.buyback));
    split.gas += pairUsd(c, BigInt(r.gas));
    split.ops += pairUsd(c, BigInt(r.ops));
  }

  let feesUsd = 0;
  for (const k of collections) {
    const c = byAddr.get(k.coin);
    if (c) feesUsd += pairUsd(c, BigInt(k.amount));
  }

  let volumeUsd = 0, volume24hUsd = 0, trades = 0, trades24h = 0;
  const totalsByCoin = new Map(tradeTotals.map((t) => [t.coin, t]));
  for (const c of coins) {
    const t = totalsByCoin.get(c.address) ?? { n: 0, v: 0, n24: 0, v24: 0 };
    const p = ethUsdOf(prices);
    volumeUsd += (t.v / 1e18) * p;
    volume24hUsd += (t.v24 / 1e18) * p;
    trades += t.n; trades24h += t.n24 ?? 0;
  }

  const pendingPotsUsd = coins.reduce((s, c) => s + pairUsd(c, BigInt(c.pot)), 0);
  let carriedUsd = 0;
  for (const k of carry) carriedUsd += usdOf(prices, k.token, BigInt(k.amount));

  const payouts = payoutsRow!;

  // Rewards per stock (USD) and the amount of each stock sent.
  const perStock = new Map<string, { usd: number; amount: bigint; rounds: number }>();
  for (const r of doneRounds) {
    const e = perStock.get(r.stock) ?? { usd: 0, amount: 0n, rounds: 0 };
    e.usd += r.usd ?? 0; e.rounds += 1;
    perStock.set(r.stock, e);
  }
  for (const p of sent) {
    const e = perStock.get(p.token) ?? { usd: 0, amount: 0n, rounds: 0 };
    e.amount += BigInt(p.amount);
    perStock.set(p.token, e);
  }
  const byStock = [...perStock].map(([symbol, e]) => ({
    symbol, usd: e.usd, rounds: e.rounds,
    amount: Number(formatUnits(e.amount, tokenBySymbol(symbol)?.decimals ?? 18)),
  })).sort((a, b) => b.usd - a.usd);

  // Rewards per day, last 14 days (zero-filled so the axis is continuous).
  const day = 86400, today = Math.floor(now() / day) * day;
  const daily = Array.from({ length: 14 }, (_, i) => ({ day: today - (13 - i) * day, usd: 0, rounds: 0 }));
  for (const r of doneRounds) {
    const d = daily.find((x) => r.snapshot_ts >= x.day && r.snapshot_ts < x.day + day);
    if (d) { d.usd += r.usd ?? 0; d.rounds += 1; }
  }

  const topCoins = coins
    .map((c) => ({ address: c.address, symbol: c.symbol, paidUsd: c.paid_usd, rounds: doneRounds.filter((r) => r.coin === c.address).length }))
    .sort((a, b) => b.paidUsd - a.paidUsd).slice(0, 10);

  return {
    rewardsUsd, roundsDone: doneRounds.length, payoutsSent: payouts.sent ?? 0, holdersPaid: payouts.holders ?? 0,
    rolledOver: payouts.withheld ?? 0, carriedUsd, feesUsd, volumeUsd, volume24hUsd, trades, trades24h,
    coins: coins.length, pendingPotsUsd,
    split, byStock, daily, topCoins,
  };
}
