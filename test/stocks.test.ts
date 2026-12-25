import { test } from "node:test";
import assert from "node:assert/strict";
import { fairPrice, quotaFrom, quoteLoss, spareQuote } from "../lib/lifi.ts";
import { findBlocked } from "../lib/payout-math.ts";
import { checkOrder, lpUsd } from "../lib/stocks.ts";
import * as T from "../lib/tokens.ts";
import { unminedVerdict } from "../worker/wallets.ts";

const headers = (h: Record<string, string>) => new Headers(h);

test("LI.FI quota: read from the headers, checks stop at half, payouts keep the rest", () => {
  const q = quotaFrom(headers({ "ratelimit-limit": "75", "ratelimit-remaining": "38", "ratelimit-reset": "7200" }), 200, 0)!;
  assert.deepEqual(q, { limit: 75, remaining: 38, resetAt: 7_200_000 });
  assert.equal(spareQuote(q, 1), true);
  assert.equal(spareQuote({ ...q, remaining: 37 }, 1), false);
  assert.equal(spareQuote({ ...q, remaining: 0 }, 7_200_000), true); // the limit has reset
  assert.equal(spareQuote(undefined, 1), true);
  assert.deepEqual(quotaFrom(headers({ "retry-after": "60" }), 429, 0), { limit: 0, remaining: 0, resetAt: 60_000 });
  assert.equal(quotaFrom(headers({}), 200, 0), undefined);
});

test("a buy must be at a known, fair price", () => {
  const loss = quoteLoss("25.21", "23.19")!; // NFLXx on Ink, 25 Dec 2026
  assert.ok(Math.abs(loss - 0.0801) < 0.001);
  assert.equal(fairPrice({ loss }, 500), false);
  assert.equal(fairPrice({ loss: 0.05 }, 500), true);
  assert.equal(fairPrice({ loss: -0.2 }, 500), true); // better than its price
  assert.equal(quoteLoss("25", undefined), null);
  assert.equal(fairPrice({ loss: null }, 500), false);
});

test("stock checks: fresh ones wait, coins' own rewards go first", () => {
  const t = (address: string, used = false, catalog = false) => ({ address, used, sold: false, catalog });
  const at = 100_000;
  const checked = new Map([["fresh", at - 60], ["old", at - 4000], ["used", at - 2000]]);
  assert.deepEqual(checkOrder([t("fresh", true), t("old"), t("used", true), t("never"), t("tail", false, true)], checked, at), ["never", "tail", "used", "old"]);
});

test("launches only offer tokens seen for sale in the last week", () => {
  T.useRows(new Map());
  const nvda = T.tokenBySymbol("NVDAx")!, at = 10_000_000;
  const b = (lastOk: number | null, ok = false) => ({ ok, checkedAt: at, lastOk, loss: null, lpUsd: null });
  assert.equal(T.isOffered(nvda, undefined, at), false);
  assert.equal(T.isOffered(nvda, b(null), at), false);
  assert.equal(T.isOffered(nvda, b(at - 3 * 86_400), at), true); // closed for the weekend
  assert.equal(T.isOffered(nvda, b(at - 8 * 86_400), at), false);
  assert.equal(T.isOffered({ ...nvda, reward: false }, b(at, true), at), false);
  assert.ok(T.presets([nvda]).every((p) => p.symbols.every((s) => s === "NVDAx")));
});

test("every xStock is listed, with the right words when nobody sells it", () => {
  T.useRows(new Map());
  const at = 10_000_000, b = (x: object) => ({ ok: false, checkedAt: at, lastOk: null, loss: null, lpUsd: null as number | null, ...x });
  assert.ok(T.rewardTokens().length > 1500);
  const dell = T.tokenBySymbol("DELLx")!;
  assert.equal(dell.catalog, true);
  assert.equal(T.tokenBySymbol("NVDAx")!.catalog, undefined);
  assert.equal(T.tokenStatus(dell, undefined, at), "unchecked");
  assert.equal(T.tokenStatus(dell, b({}), at), "no-lp");
  // Before any price check, only the pools speak; after one, the price check does.
  assert.equal(T.tokenStatus(dell, b({ checkedAt: 0, lpUsd: 0 }), at), "no-lp");
  assert.equal(T.tokenStatus(dell, b({ checkedAt: 0, lpUsd: 5_000 }), at), "unchecked");
  assert.equal(T.tokenStatus(dell, b({ checkedAt: 0 }), at), "unchecked");
  assert.equal(T.tokenStatus(dell, b({ ok: true, lastOk: at, lpUsd: 0 }), at), "buyable");
  assert.equal(lpUsd(0n, 18, undefined), 0);
  assert.equal(lpUsd(5n * 10n ** 17n, 18, 100), 50);
  assert.equal(lpUsd(1n, 18, undefined), null);
  assert.equal(T.tokenStatus(dell, b({ loss: 0.08 }), at), "price");
  assert.equal(T.tokenStatus(dell, b({ lastOk: at - 86_400 }), at), "closed");
  assert.equal(T.tokenStatus(dell, b({ ok: true, lastOk: at }), at), "buyable");
});

test("one blocked holder is found and doesn't stop the others", async () => {
  const people = Array.from({ length: 150 }, (_, i) => i);
  for (const bad of [0, 1, 74, 75, 149]) {
    let calls = 0;
    const passes = async (xs: number[]) => { calls++; return !xs.includes(bad); };
    assert.equal(await findBlocked(people, passes), bad);
    assert.ok(calls <= 12, `${calls} calls`);
  }
  // Several blocked: each call finds one of them.
  const two = new Set([3, 120]);
  assert.ok(two.has((await findBlocked(people, async (xs) => !xs.some((x) => two.has(x))))!));
  // A paused token refuses everyone: nobody is to blame, so nobody loses their share.
  assert.equal(await findBlocked(people, async () => false), null);
  // Only the whole batch fails (e.g. not enough balance): nobody is to blame either.
  assert.equal(await findBlocked(people, async (xs) => xs.length < 150), null);
  assert.equal(await findBlocked([7], async () => false), 7);
});

test("an unmined transaction is never sent twice while it could still land", () => {
  assert.equal(unminedVerdict({ known: true, walletNonce: 5, nonce: 5 }), "wait");
  assert.equal(unminedVerdict({ known: false, walletNonce: 5, nonce: 5 }), "reuse-nonce");
  assert.equal(unminedVerdict({ known: false, walletNonce: 6, nonce: 5 }), "resend");
});
