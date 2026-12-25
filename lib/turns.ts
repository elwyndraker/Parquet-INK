import { RULES } from "./config";

/**
 * The turn clock. Pure, shared by the browser countdown and the worker, so the
 * "on air" stock on screen is always the one the worker pays.
 */
export function liveTurn(basket: string[], launchedAt: number, nowSec: number) {
  // Protocol coins (e.g. Flywheel) have no reward basket, so nothing is ever on air.
  if (!basket.length) return { index: -1, symbol: "", next: "", endsAt: 0, secondsLeft: 0 };
  const elapsed = Math.max(0, nowSec - launchedAt);
  const turn = Math.floor(elapsed / RULES.turnSeconds);
  const index = turn % basket.length;
  const endsAt = launchedAt + (turn + 1) * RULES.turnSeconds;
  return { index, symbol: basket[index], next: basket[(index + 1) % basket.length], endsAt, secondsLeft: endsAt - nowSec };
}

/** Next snapshot moment: a random gap (default 5–10 min) after `fromSec` (launch, or the previous snapshot). */
export function nextSnapshotAt(fromSec: number, rand: () => number = Math.random, gap: { snapshotGapMinSec: number; snapshotGapMaxSec: number } = RULES) {
  const span = gap.snapshotGapMaxSec - gap.snapshotGapMinSec;
  return fromSec + gap.snapshotGapMinSec + Math.floor(rand() * (span + 1));
}
