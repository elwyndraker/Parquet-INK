import { all, becomeOnlyWorker, closeDb, logEvent, migrate, now, setConfig, type CoinRow } from "../lib/db";
import { priceMap, refreshPrices } from "../lib/prices";
import { ready } from "../lib/ready";
import { heldCoins, isPaused as paused } from "../lib/settings";
import { checkStocks, scanLp } from "../lib/stocks";
import { SYSTEM_WALLETS } from "../lib/wallet-layout";
import { executeBurn, flywheelSnapshot, openBurns } from "./flywheel";
import { indexCoinEvents, logIndexerLag } from "./indexer";
import { processLaunches } from "./launches";
import { collect, executeRound, openRounds, short, snapshot } from "./payouts";
import { syncFeeWallets, systemAccount } from "./wallets";

const once = process.argv.includes("--once");

async function minuteTick() {
  await ready();
  await refreshPrices();
  await logIndexerLag();
  if (await paused()) return;
  const prices = await priceMap();
  const held = await heldCoins();
  for (const c of await all<CoinRow>("SELECT * FROM coins WHERE status = 'active'")) {
    if (held.has(c.address)) continue;
    await collect(c, prices).catch((e) => logEvent("warn", `${c.symbol}: claim failed: ${short(e)}`));
  }
}

/** Keep the list of buyable stocks fresh, on the half of LI.FI's quota that payouts don't need. */
async function buyableTick() {
  await ready();
  await scanLp();
  await checkStocks({ maxMs: 10 * 60_000 });
}

async function fastTick() {
  await ready();
  await setConfig("worker_seen", String(now())); // heartbeat for the admin panel
  await indexCoinEvents();
  if (await paused()) return;
  await processLaunches();
  const prices = await priceMap();
  const held = await heldCoins();
  for (const r of await openRounds()) {
    if (held.has(r.coin)) continue;
    await executeRound(r, prices).catch((e) => logEvent("error", `round #${r.id} (${r.coin}) stalled, will retry: ${short(e)}`));
  }
  for (const b of await openBurns()) {
    if (held.has(b.coin)) continue;
    await executeBurn(b, prices).catch((e) => logEvent("error", `burn #${b.id} (${b.coin}) stalled, will retry: ${short(e)}`));
  }
  const busy = new Set([...(await openRounds()).map((r) => r.coin), ...(await openBurns()).map((b) => b.coin)]);
  for (const c of await all<CoinRow>("SELECT * FROM coins WHERE status = 'active' AND next_snapshot_at <= ?", now())) {
    if (busy.has(c.address) || held.has(c.address)) continue; // finish the previous round first
    const handler = c.protocol === "flywheel" ? flywheelSnapshot : snapshot;
    await handler(c, prices).catch((e) => logEvent("error", `${c.symbol}: snapshot failed: ${short(e)}`));
  }
}

function loop(name: string, fn: () => Promise<void>, everyMs: number) {
  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try { await fn(); } catch (e) { await logEvent("error", `${name}: ${short(e)}`); }
    finally { running = false; }
  };
  void tick();
  return setInterval(tick, everyMs);
}

async function main() {
  await becomeOnlyWorker(() => console.log("Another worker is running; standing by until it stops."));
  await migrate();
  await ready();
  await syncFeeWallets();
  // Addresses only, so the admin panel can show balances without the phrase.
  for (const w of SYSTEM_WALLETS) await setConfig(`system:${w.name}`, systemAccount(w.name).address);
  await logEvent("info", `Worker started on Ink mainnet${(await paused()) ? " (PAUSED: indexing only)" : ""}`);
  if (once) {
    await minuteTick();
    await fastTick();
    await closeDb();
    return;
  }
  loop("minute", minuteTick, 60_000);
  loop("fast", fastTick, 5_000);
  loop("buyable", buyableTick, 60_000);
}

process.on("unhandledRejection", (e) => void logEvent("error", `unhandled: ${short(e)}`));
main().catch((e) => { console.error(e); process.exit(1); });
