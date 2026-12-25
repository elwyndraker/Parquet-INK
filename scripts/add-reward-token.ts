/**
 * Adds a reward-only token by contract address, same as Tokens → Add in the admin panel.
 * Checks it (lib/token-check.ts) and saves it in the database; the site and worker pick it up
 * within seconds, no rebuild.
 *
 *   npm run rewards:add -- 0xTOKEN [--type stock|etf|crypto] [--pre-ipo | --yield] [--symbol XYZ] [--dry]
 */
import { closeDb } from "../lib/db.ts";
import { ready } from "../lib/ready.ts";
import { checkToken, describeCheck } from "../lib/token-check.ts";
import { saveAddedToken } from "../lib/tokens.ts";

const args = process.argv.slice(2);
const flag = (name: string) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };

try {
  await ready();
  const r = await checkToken({
    address: args.find((a) => a.startsWith("0x")) ?? "",
    type: flag("--type"),
    symbol: flag("--symbol"),
    category: args.includes("--pre-ipo") ? "pre-ipo" : args.includes("--yield") ? "yield" : undefined,
  });
  console.log(`✓ ${describeCheck(r)}`);
  if (args.includes("--dry")) { console.log("--dry: nothing saved."); await closeDb(); process.exit(0); }
  await saveAddedToken(r.token);
  console.log(`✓ Saved. It's live on the site and in the worker within a few seconds.`);
  console.log("  Watch its first round in the admin logs to be sure it transfers normally (no transfer tax or block).");
  await closeDb();
} catch (e) {
  console.error(`✗ ${(e as Error).message}`);
  process.exit(1);
}
