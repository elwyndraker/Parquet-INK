import { formatEther, parseEther } from "viem";
import { RULES } from "./config";
import { all, detached, getConfig, run, setConfig } from "./db";

/**
 * Rules the admin panel can change. Stored in the config table as `setting:<key>` (in the stored
 * unit); anything unset falls back to the default from lib/config.ts / .env. The website and the
 * worker both read through rules(), so a change applies to both within CACHE_MS, with no restart.
 * rules() is synchronous over a cache that loadSettings() fills; pages, API routes and worker ticks
 * await it (or lib/ready.ts) first, and rules() throws if it never was, so money is never moved on
 * defaults by mistake.
 */
export type SettingDef = {
  key: string; group: string; label: string; help: string;
  unit: "$" | "min" | "%" | "ETH" | "";
  scale: number; // stored value = shown value × scale (minutes → seconds, % → bps)
  min: number; max: number; def: number; int?: boolean;
};

const ethEnv = (name: string, fallbackWei: string) => Number(formatEther(BigInt(process.env[name] ?? fallbackWei)));

export const SETTINGS: SettingDef[] = [
  { group: "Payout rounds", key: "payoutThresholdUsd", label: "Minimum pot to run a round", unit: "$", scale: 1, min: 0, max: 1_000_000, def: RULES.payoutThresholdUsd,
    help: "At a snapshot, a round only runs if the coin's pot is worth at least this. Otherwise the pot keeps growing." },
  { group: "Payout rounds", key: "minHolderUsd", label: "Minimum holding to get rewards", unit: "$", scale: 1, min: 0, max: 1_000_000, def: RULES.minHolderUsd,
    help: "A wallet must hold at least this much of the coin at the snapshot, and still hold it when rewards are sent." },
  { group: "Payout rounds", key: "collectMinUsd", label: "Minimum fees before claiming", unit: "$", scale: 1, min: 0, max: 100_000, def: RULES.collectMinUsd,
    help: "Krakt pays most fees to the fee wallet by itself as people trade. The rest, and all of a Hookit coin's fees, is claimed once this much has built up. Claiming costs gas, so not too low." },
  { group: "Payout rounds", key: "snapshotGapMinSec", label: "Shortest time between snapshots", unit: "min", scale: 60, min: 60, max: 7 * 86_400, def: RULES.snapshotGapMinSec, int: true,
    help: "Snapshots happen at a random time between the shortest and longest gap." },
  { group: "Payout rounds", key: "snapshotGapMaxSec", label: "Longest time between snapshots", unit: "min", scale: 60, min: 60, max: 7 * 86_400, def: RULES.snapshotGapMaxSec, int: true,
    help: "Applies from each coin's next snapshot onward." },

  { group: "Flywheel protocol", key: "flywheelMinUsd", label: "Minimum pot to buy back and burn", unit: "$", scale: 1, min: 0, max: 1_000_000, def: RULES.flywheelMinUsd,
    help: "Flywheel coins: at each snapshot, if the pot is worth at least this, it buys the coin and burns it. The Operations and Protocol-fee shares below still apply; the rest is burned." },

  { group: "Split of every round", key: "splitOpsBps", label: "Operations", unit: "%", scale: 100, min: 0, max: 9_900, def: RULES.splitBps.ops, int: true,
    help: "Sent to the Ops wallet." },
  { group: "Split of every round", key: "splitBuybackBps", label: "Buyback", unit: "%", scale: 100, min: 0, max: 9_900, def: RULES.splitBps.buyback, int: true,
    help: "Sent to the Buyback wallet." },
  // Stored as "gas" (rounds.gas, splitBps.gas) for history; since the launch deposit pays for gas, this share is the protocol fee.
  { group: "Split of every round", key: "splitGasBps", label: "Protocol fee", unit: "%", scale: 100, min: 0, max: 9_900, def: RULES.splitBps.gas, int: true,
    help: "Sent to the Protocol wallet, for running and improving the website. Holders get whatever is left." },

  { group: "New launches", key: "defaultProjectFeeBps", label: "Default coin fee", unit: "%", scale: 100, min: 100, max: 300, def: RULES.defaultProjectFeeBps, int: true,
    help: "Which fee (1%, 2% or 3%, Krakt's choices) is picked first on the launch page. Hookit coins have their own tax choices." },
  { group: "New launches", key: "launchGasEth", label: "Launch charge", unit: "ETH", scale: 1, min: 0.0002, max: 0.1, def: 0.001,
    help: "The creator sends this to their coin's own fee wallet with the launch. It pays the gas to launch the coin, claim its fees and pay its holders. Hookit's own launch fee (0.0005 ETH) is added on top for Hookit coins." },
  { group: "New launches", key: "maxBasket", label: "Most reward tokens per coin", unit: "", scale: 1, min: 1, max: 30, def: RULES.maxBasket, int: true,
    help: "How many reward tokens a creator can pick." },

  { group: "Gas", key: "feeWalletReserveUsd", label: "ETH each fee wallet keeps for gas", unit: "$", scale: 1, min: 0, max: 1_000, def: 3,
    help: "Before fees go into the pot, the fee wallet keeps enough to hold this much spare ETH. That pays for claiming fees, buying stocks and sending rewards. 0 turns it off." },
  { group: "Gas", key: "gasFloorEth", label: "Top up a fee wallet below", unit: "ETH", scale: 1, min: 0.00001, max: 1, def: ethEnv("FEE_WALLET_GAS_FLOOR_WEI", "200000000000000"),
    help: "Emergency backup: if a fee wallet still has less spare ETH than this, the Gas tank sends it more." },
  { group: "Gas", key: "gasTopupEth", label: "Top-up amount", unit: "ETH", scale: 1, min: 0.00001, max: 1, def: ethEnv("FEE_WALLET_GAS_TOPUP_WEI", "500000000000000"),
    help: "How much ETH the Gas tank sends a fee wallet each time." },
  { group: "Gas", key: "gasTankLowEth", label: "Warn when the Gas tank is below", unit: "ETH", scale: 1, min: 0, max: 100, def: 0.003,
    help: "Shows a warning on the admin overview." },

  { group: "Swaps", key: "slippageBps", label: "Max slippage when buying stocks", unit: "%", scale: 100, min: 10, max: 1_000, def: RULES.slippageBps, int: true,
    help: "A buy fails instead of filling worse than this. Too low and buys fail on thin markets." },
  { group: "Swaps", key: "maxBuyLossBps", label: "Worst price when buying stocks", unit: "%", scale: 100, min: 50, max: 3_000, def: RULES.maxBuyLossBps, int: true,
    help: "A stock is skipped while buying it would lose more than this against its price. The round pays the next stock in the coin's list instead." },
];

const CACHE_MS = 5_000;
let cache: { at: number; values: Map<string, number> } | undefined;
let loading: Promise<void> | undefined;

/** Make sure the settings are loaded and fresh. `force` reloads now (after a change). */
export async function loadSettings(force = false): Promise<void> {
  if (!force && cache && Date.now() - cache.at < CACHE_MS) return;
  if (!force && loading) return loading;
  const p = detached(() => all<{ key: string; value: string }>("SELECT key, value FROM config WHERE key LIKE 'setting:%'")).then((rows) => {
    const values = new Map<string, number>();
    for (const r of rows) {
      const n = Number(r.value);
      if (Number.isFinite(n)) values.set(r.key.slice("setting:".length), n);
    }
    cache = { at: Date.now(), values };
  });
  loading = p.finally(() => { if (loading === p) loading = undefined; });
  return p;
}

function stored(): Map<string, number> {
  if (!cache) throw new Error("Settings not loaded yet: await loadSettings() (or ready()) first.");
  if (Date.now() - cache.at >= CACHE_MS && !loading) loadSettings().catch((e) => console.error(`settings refresh failed: ${(e as Error).message}`));
  return cache.values;
}

/** Current value of every setting, in stored units. */
export function settingValues(): Record<string, number> {
  const s = stored();
  return Object.fromEntries(SETTINGS.map((d) => [d.key, s.get(d.key) ?? d.def]));
}

const toWei = (eth: number) => parseEther(eth.toFixed(18));

/** RULES with the admin's changes applied. Use this instead of RULES for anything in SETTINGS. */
export function rules() {
  const v = settingValues();
  return {
    ...RULES,
    payoutThresholdUsd: v.payoutThresholdUsd,
    flywheelMinUsd: v.flywheelMinUsd,
    minHolderUsd: v.minHolderUsd,
    collectMinUsd: v.collectMinUsd,
    snapshotGapMinSec: v.snapshotGapMinSec,
    snapshotGapMaxSec: v.snapshotGapMaxSec,
    splitBps: { ops: v.splitOpsBps, buyback: v.splitBuybackBps, gas: v.splitGasBps, holders: 10_000 - v.splitOpsBps - v.splitBuybackBps - v.splitGasBps },
    defaultProjectFeeBps: RULES.projectFeeOptions.includes(v.defaultProjectFeeBps) ? v.defaultProjectFeeBps : RULES.defaultProjectFeeBps,
    maxBasket: v.maxBasket,
    slippageBps: v.slippageBps,
    maxBuyLossBps: v.maxBuyLossBps,
    gasFloorWei: toWei(v.gasFloorEth),
    gasTopupWei: toWei(v.gasTopupEth),
    gasTankLowWei: toWei(v.gasTankLowEth),
    launchGasWei: toWei(v.launchGasEth),
    feeWalletReserveUsd: v.feeWalletReserveUsd,
  };
}

/** Validates shown values (as typed in the form) and saves them. Returns the changes made, or throws with a message for the admin. */
export async function saveSettings(shown: Record<string, string>): Promise<string[]> {
  await loadSettings(true);
  const next = settingValues();
  for (const d of SETTINGS) {
    const raw = shown[d.key]?.trim();
    if (raw === undefined || raw === "") continue;
    const n = Number(raw);
    if (!Number.isFinite(n)) throw new Error(`${d.label}: "${raw}" is not a number`);
    const value = d.int ? Math.round(n * d.scale) : n * d.scale;
    if (value < d.min || value > d.max) throw new Error(`${d.label} must be between ${fmt(d, d.min)} and ${fmt(d, d.max)}`);
    next[d.key] = value;
  }
  if (next.snapshotGapMinSec > next.snapshotGapMaxSec) throw new Error("The shortest snapshot gap can't be longer than the longest one");
  if (next.splitOpsBps + next.splitBuybackBps + next.splitGasBps > 9_900) throw new Error("Operations + buyback + protocol fee can be at most 99%, so holders always get something");
  if (!RULES.projectFeeOptions.includes(next.defaultProjectFeeBps)) throw new Error("The default coin fee must be 1%, 2% or 3%");

  const before = settingValues();
  const changes: string[] = [];
  for (const d of SETTINGS) {
    if (next[d.key] === before[d.key]) continue;
    await setConfig(`setting:${d.key}`, String(next[d.key]));
    changes.push(`${d.label}: ${fmt(d, before[d.key])} → ${fmt(d, next[d.key])}`);
  }
  await loadSettings(true);
  return changes;
}

/** Back to the default. Returns the setting, or undefined for an unknown key. */
export async function resetSetting(key: string): Promise<SettingDef | undefined> {
  const d = SETTINGS.find((s) => s.key === key);
  if (!d) return undefined;
  await run("DELETE FROM config WHERE key = ?", `setting:${d.key}`);
  await loadSettings(true);
  return d;
}

/** A stored value as the admin sees it, e.g. 300 (min) → "5 min", 150 (%) → "1.5%". */
export function fmt(d: SettingDef, value: number): string {
  const n = +(value / d.scale).toFixed(6);
  return d.unit === "$" ? `$${n}` : d.unit === "%" ? `${n}%` : d.unit ? `${n} ${d.unit}` : String(n);
}

export const shownValue = (d: SettingDef, value: number) => String(+(value / d.scale).toFixed(6));

/** Global pause (indexing keeps running; no claiming, launching or payouts). Read fresh every time, never cached. */
export const isPaused = async () => (await getConfig("paused", process.env.PAUSED ?? "false")) === "true";
/** Coins the admin has put on hold individually. Read fresh every time. */
export const heldCoins = async () => new Set((await all<{ key: string }>("SELECT key FROM config WHERE key LIKE 'hold:%'")).map((r) => r.key.slice("hold:".length)));

/** The numbers the public pages show, as a plain object that can be passed to client components. */
export type PublicRules = {
  flywheelUsd: number; payoutUsd: number; minHolderUsd: number; snapshotText: string; maxBasket: number; launchGasEth: string;
  feeOptions: number[]; defaultFeeBps: number; minStartCapUsd: number; maxStartCapUsd: number; defaultStartCapUsd: number; turnSeconds: number;
};
export function publicRules(): PublicRules {
  const r = rules();
  const lo = +(r.snapshotGapMinSec / 60).toFixed(1), hi = +(r.snapshotGapMaxSec / 60).toFixed(1);
  return {
    flywheelUsd: r.flywheelMinUsd, payoutUsd: r.payoutThresholdUsd, minHolderUsd: r.minHolderUsd, snapshotText: lo === hi ? `${lo} min` : `${lo}–${hi} min`,
    maxBasket: r.maxBasket, launchGasEth: formatEther(r.launchGasWei),
    feeOptions: [...r.projectFeeOptions], defaultFeeBps: r.defaultProjectFeeBps,
    minStartCapUsd: r.minStartCapUsd, maxStartCapUsd: r.maxStartCapUsd, defaultStartCapUsd: r.defaultStartCapUsd, turnSeconds: r.turnSeconds,
  };
}
