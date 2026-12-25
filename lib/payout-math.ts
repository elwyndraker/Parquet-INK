/** Pure money maths for a round. No I/O, so it is unit-tested directly. */

export type Split = { holders: bigint; buyback: bigint; gas: bigint; ops: bigint };

/** Split the pot by basis points; rounding dust goes to holders. */
export function splitPot(pot: bigint, bps: { buyback: number; gas: number; ops: number }): Split {
  const buyback = (pot * BigInt(bps.buyback)) / 10_000n;
  const gas = (pot * BigInt(bps.gas)) / 10_000n;
  const ops = (pot * BigInt(bps.ops)) / 10_000n;
  return { holders: pot - buyback - gas - ops, buyback, gas, ops };
}

/**
 * Wallets holding at least `minUsd` worth. `priceUsdPerToken` is the coin's USD price per
 * whole token (18 decimals).
 */
export function eligible(balances: [string, bigint][], priceUsdPerToken: number, minUsd: number, excluded: Set<string>): [string, bigint][] {
  return balances.filter(([holder, bal]) => !excluded.has(holder) && usdValue(bal, priceUsdPerToken) >= minUsd);
}

export const usdValue = (bal: bigint, priceUsdPerToken: number) => (Number(bal) / 1e18) * priceUsdPerToken;

/** Pro-rata by balance, floored; leftover dust is returned separately so nothing is lost. */
export function allocate(amount: bigint, weights: [string, bigint][]): { shares: [string, bigint][]; dust: bigint } {
  const total = weights.reduce((s, [, w]) => s + w, 0n);
  if (total === 0n || amount === 0n) return { shares: [], dust: amount };
  let given = 0n;
  const shares = weights.map(([h, w]) => {
    const s = (amount * w) / total;
    given += s;
    return [h, s] as [string, bigint];
  });
  return { shares, dust: amount - given };
}

export function chunk<T>(xs: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < xs.length; i += size) out.push(xs.slice(i, i + size));
  return out;
}

/**
 * How much of a fresh ETH claim the fee wallet keeps for its own gas, so its spare ETH
 * (balance minus everything owed to holders) reaches `target`. The rest goes to the pot.
 */
export function keepForGas(claimed: bigint, spare: bigint, target: bigint): bigint {
  if (spare >= target) return 0n;
  const need = target - spare;
  return need < claimed ? need : claimed;
}

export type YieldRound = { ts: number; usd: number; heldUsd: number };
export type Yield = { paidUsd: number; per100: number; yearlyPct: number | null; days: number };

/**
 * What someone holding through every round of the window earned per $100 held: each round
 * adds its payout ÷ the value eligible holders held at its snapshot. `yearlyPct` repeats that
 * pace for a year, only once there is at least a day of history.
 */
export function holderYield(rounds: YieldRound[], since: number, launchedAt: number, now: number): Yield {
  let paidUsd = 0, per100 = 0;
  for (const r of rounds) {
    if (r.ts < since || r.usd <= 0) continue;
    paidUsd += r.usd;
    if (r.heldUsd > 0) per100 += (r.usd / r.heldUsd) * 100;
  }
  const days = (now - Math.max(since, launchedAt)) / 86_400;
  return { paidUsd, per100, yearlyPct: days >= 1 ? per100 * (365 / days) : null, days };
}

/**
 * Flywheel split: the platform keeps the same Operations and Protocol-fee shares as a reward
 * round; everything else (the holders' share and the buyback share) buys the coin and burns it.
 */
export function flywheelSplit(pot: bigint, bps: { buyback: number; gas: number; ops: number }): { burn: bigint; ops: bigint; protocol: bigint } {
  const s = splitPot(pot, bps);
  return { burn: s.holders + s.buyback, ops: s.ops, protocol: s.gas };
}

/**
 * The recipient that makes a batch fail, found by halving (a 150-wallet batch takes about 8 tries).
 * `passes` says whether a set of transfers would go through. Null when no single recipient is to
 * blame: the batch fails for another reason, or the token refuses everyone (e.g. it is paused).
 */
export async function findBlocked<T>(batch: T[], passes: (xs: T[]) => Promise<boolean>): Promise<T | null> {
  let xs = batch;
  while (xs.length > 1) {
    const half = xs.slice(0, xs.length >> 1);
    xs = (await passes(half)) ? xs.slice(half.length) : half;
  }
  if (!xs.length || (await passes(xs))) return null;
  const others = batch.filter((x) => x !== xs[0]).slice(-3);
  for (const o of others) if (await passes([o])) return xs[0];
  return others.length ? null : xs[0];
}

/** Minimum out after slippage, in basis points. */
export const withSlippage = (out: bigint, slippageBps: number) => (out * BigInt(10_000 - slippageBps)) / 10_000n;
