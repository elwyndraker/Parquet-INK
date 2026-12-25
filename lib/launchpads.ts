/**
 * The launchpads a coin can launch on. Safe to import in the browser; the chain side is lib/pads.ts.
 * Either way the coin's own fee wallet sends the launch, so the pot, payouts and Flywheel are the same.
 */
export type LaunchpadId = "krakt" | "hookit";

export const LAUNCHPADS: Record<LaunchpadId, { name: string; url: string; text: string }> = {
  krakt: { name: "Krakt", url: "https://krakt.fun", text: "Pick the coin fee (1–3%) and the starting market cap." },
  hookit: { name: "Hookit", url: "https://www.hookit.fun", text: "Locked liquidity, anti-snipe and anti-MEV protection, and a 0–5% extra tax for the pot." },
};
export const isLaunchpad = (s: unknown): s is LaunchpadId => s === "krakt" || s === "hookit";
/** Coins from before Hookit was added have no launchpad stored: they are Krakt's. */
export const launchpadOf = (s: string | null | undefined): LaunchpadId => (s === "hookit" ? "hookit" : "krakt");

/**
 * Hookit takes 1% of every trade and gives the launching wallet 0.6% of it; the rest is Hookit's.
 * An extra "hook tax" can go on top, and ours always goes 100% to the launching wallet: the pot.
 */
export const HOOKIT_BASE_BPS = 100;
export const HOOKIT_CREATOR_BPS = 60;
export const HOOKIT_TAX_OPTIONS: readonly number[] = [0, 100, 200, 300, 500];
export const HOOKIT_DEFAULT_TAX_BPS = 200;
/** What Hookit asks for right now, read from its contract. */
export type HookitTerms = { launchFeeEth: string; startCapUsd: number; maxFirstBuyPct: number; maxFirstBuyEth: number };
