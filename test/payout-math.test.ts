import { test } from "node:test";
import assert from "node:assert/strict";
import { allocate, chunk, eligible, holderYield, keepForGas, splitPot } from "../lib/payout-math.ts";
import { liveTurn, nextSnapshotAt } from "../lib/turns.ts";

test("split is 70/10/5/15 and never loses a wei", () => {
  const s = splitPot(1_000_003n, { buyback: 1000, gas: 500, ops: 1500 });
  assert.equal(s.buyback, 100_000n);
  assert.equal(s.gas, 50_000n);
  assert.equal(s.ops, 150_000n);
  assert.equal(s.holders + s.buyback + s.gas + s.ops, 1_000_003n);
});

test("eligibility: $20 minimum, no maximum, exclusions respected", () => {
  const e18 = 10n ** 18n;
  // price $0.001 per token → $20 needs 20,000 tokens
  const bals: [string, bigint][] = [["a", 19_999n * e18], ["b", 20_000n * e18], ["c", 5_000_000n * e18], ["pool", 9_000_000n * e18]];
  const r = eligible(bals, 0.001, 20, new Set(["pool"]));
  assert.deepEqual(r.map(([h]) => h), ["b", "c"]);
});

test("allocation is pro-rata and dust is returned", () => {
  const { shares, dust } = allocate(100n, [["a", 1n], ["b", 1n], ["c", 1n]]);
  assert.deepEqual(shares, [["a", 33n], ["b", 33n], ["c", 33n]]);
  assert.equal(dust, 1n);
  const big = allocate(10n ** 18n, [["a", 3n], ["b", 1n]]);
  assert.equal(big.shares[0][1], 75n * 10n ** 16n);
});

test("allocation with no weight returns everything as dust", () => {
  assert.deepEqual(allocate(5n, []), { shares: [], dust: 5n });
});

test("turn clock rotates every 5 minutes in basket order", () => {
  const b = ["TSLA", "NVDA", "AMD"];
  assert.equal(liveTurn(b, 1000, 1000).symbol, "TSLA");
  assert.equal(liveTurn(b, 1000, 1299).symbol, "TSLA");
  assert.equal(liveTurn(b, 1000, 1300).symbol, "NVDA");
  assert.equal(liveTurn(b, 1000, 1000 + 900).symbol, "TSLA");
  assert.equal(liveTurn(b, 1000, 1299).secondsLeft, 1);
});

test("snapshot gap is 5–10 minutes from the previous moment", () => {
  assert.equal(nextSnapshotAt(0, () => 0), 300);
  assert.equal(nextSnapshotAt(0, () => 0.999999), 600);
  for (let i = 0; i < 200; i++) {
    const t = nextSnapshotAt(1000);
    assert.ok(t >= 1300 && t <= 1600);
  }
});

test("chunk", () => assert.deepEqual(chunk([1, 2, 3, 4, 5], 2), [[1, 2], [3, 4], [5]]));

test("gas reserve: fee wallet keeps only what it needs to reach the target", () => {
  assert.equal(keepForGas(100n, 0n, 30n), 30n); // empty wallet: keep the target
  assert.equal(keepForGas(100n, 20n, 30n), 10n); // tops up the difference
  assert.equal(keepForGas(5n, 0n, 30n), 5n); // never more than was claimed
  assert.equal(keepForGas(100n, 40n, 30n), 0n); // already full: all goes to the pot
  assert.equal(keepForGas(100n, 0n, 0n), 0n); // reserve off
});

test("holder yield: per $100 held, ignores old rounds, no yearly pace under a day", () => {
  const day = 86_400, now = 10 * day;
  const rounds = [
    { ts: now - 8 * day, usd: 999, heldUsd: 1 }, // outside the 7-day window
    { ts: now - 2 * day, usd: 10, heldUsd: 1000 }, // 1% → $1 per $100
    { ts: now - 1 * day, usd: 30, heldUsd: 2000 }, // 1.5% → $1.50 per $100
    { ts: now - 1 * day, usd: 5, heldUsd: 0 }, // counted in paid, not in the rate
  ];
  const y = holderYield(rounds, now - 7 * day, 0, now);
  assert.equal(y.paidUsd, 45);
  assert.equal(y.per100, 2.5);
  assert.equal(y.days, 7);
  assert.ok(Math.abs(y.yearlyPct! - 2.5 * (365 / 7)) < 1e-9);
  // A coin launched 2 hours ago: rate shown, no yearly pace.
  const young = holderYield([{ ts: now - 60, usd: 1, heldUsd: 100 }], now - 7 * day, now - 7200, now);
  assert.equal(young.per100, 1);
  assert.equal(young.yearlyPct, null);
});
