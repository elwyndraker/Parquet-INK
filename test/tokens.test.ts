import { test } from "node:test";
import assert from "node:assert/strict";
import * as T from "../lib/tokens.ts";

// In memory only: useRows() stands in for the `tokens` table, so no database is touched.
const NEW = "0x1111111111111111111111111111111111111111" as const;
const rows = new Map<string, Record<string, unknown>>();
T.useRows(rows);

test("built-in list: SPCXx is pre-IPO, SGOVx is yield, ETH is never a reward", () => {
  assert.equal(T.categoryOf("SPCXx"), "pre-ipo");
  assert.equal(T.categoryOf("SGOVx"), "yield");
  assert.ok(!T.rewardTokens().some((t) => t.symbol === "ETH"));
  assert.ok(T.rewardTokens().length >= 80);
});

test("every built-in token has an Ink address, 18 or fewer decimals and a unique symbol", () => {
  const all = T.allTokens();
  assert.equal(new Set(all.map((t) => t.symbol)).size, all.length);
  assert.equal(new Set(all.map((t) => t.address.toLowerCase())).size, all.length);
  for (const t of all) {
    assert.match(t.address, /^0x[0-9a-fA-F]{40}$/);
    assert.ok(t.decimals >= 0 && t.decimals <= 18, t.symbol);
  }
});

test("added token: a reward everywhere, removable", () => {
  rows.set(NEW, { symbol: "OPAIx", name: "Test pre-IPO", type: "stock", address: NEW, decimals: 18, reward: true, limited: false, category: "pre-ipo" });
  T.useRows(rows);
  const t = T.tokenBySymbol("OPAIx")!;
  assert.equal(t.added, true);
  assert.equal(T.tokenByAddress(NEW.toUpperCase().replace("0X", "0x"))?.symbol, "OPAIx");
  assert.ok(T.rewardTokens().includes(t));
  assert.ok(T.presets().find((p) => p.id === "pre-ipo")!.symbols.includes("OPAIx"));
  rows.delete(NEW);
  T.useRows(rows);
  assert.equal(T.tokenBySymbol("OPAIx"), undefined);
});

test("editing a built-in token stores only the edit and can be undone", () => {
  const sgov = T.tokenBySymbol("SGOVx")!;
  const key = sgov.address.toLowerCase();
  const stored = T.editedData(sgov, undefined, { reward: false, category: null });
  assert.deepEqual(stored, { reward: false, category: null });
  rows.set(key, stored);
  T.useRows(rows);
  const off = T.tokenBySymbol("SGOVx")!;
  assert.equal(off.reward, false);
  assert.equal(off.category, undefined);
  assert.equal(off.name, sgov.name);
  assert.ok(!T.rewardTokens().some((x) => x.symbol === "SGOVx"));
  assert.ok(T.tokenBySymbol("SGOVx")); // still resolvable for coins that already have it
  rows.set(key, T.editedData(off, stored, { reward: true, category: "yield" }));
  T.useRows(rows);
  assert.equal(T.tokenBySymbol("SGOVx")!.category, "yield");
  assert.equal(T.tokenBySymbol("SGOVx")!.reward, true);
});
