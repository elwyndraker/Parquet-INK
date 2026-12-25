/**
 * Checks which reward tokens can really be bought on Ink right now and saves the answer, like the
 * worker does all the time: how much LP every token has, then a $25 quote for as many as LI.FI's limit allows. Reads only; no wallet is needed and nothing is bought.
 *
 *   npm run stocks:check
 */
import { closeDb, migrate } from "../lib/db.ts";
import { lifiQuota } from "../lib/lifi.ts";
import { refreshPrices } from "../lib/prices.ts";
import { ready } from "../lib/ready.ts";
import { checkStocks, scanLp } from "../lib/stocks.ts";

import { buyableMap, hasLp, tokenByAddress } from "../lib/tokens.ts";

await migrate();
await ready();
await refreshPrices();
const lp = await scanLp();
const found = [...(await buyableMap())].filter(([, b]) => hasLp(b)).map(([a, b]) => ({ s: tokenByAddress(a)?.symbol ?? a, usd: b.lpUsd! })).sort((a, b) => b.usd - a.usd);
console.log(`LP read for ${lp} tokens; ${found.length} have some: ${found.map((x) => `${x.s} $${Math.round(x.usd).toLocaleString("en-US")}`).join(", ")}`);
const n = await checkStocks({
  maxMs: 10 * 60_000,
  onCheck: (t, ok, q) => console.log(`${ok ? "✓" : "✗"} ${t.symbol.padEnd(10)} ${q ? `${((q.loss ?? 0) * 100).toFixed(1)}% below its price` : "nobody sells it right now"}`),
});
const q = lifiQuota();
console.log(`Checked ${n}.${q ? ` LI.FI quotes left: ${q.remaining} of ${q.limit}, full again at ${new Date(q.resetAt).toISOString()}.` : ""}`);
await closeDb();
