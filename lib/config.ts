import { zeroAddress } from "viem";
import { ink as viemInk } from "viem/chains";

/**
 * Ink mainnet (Kraken's OP Stack L2, chain id 57073, gas in ETH). Every PARQUET coin launches on
 * Krakt (krakt.fun) or Hookit (hookit.fun), launchpads on Ink, paired with native ETH, and trades in its own Uniswap v4 pool
 * from its first block.
 */
export const CHAIN_ID = 57073;
export const RPC_URL = process.env.INK_RPC_URL || process.env.RPC_URL || "https://rpc-gel.inkonchain.com";
export const ink = { ...viemInk, rpcUrls: { default: { http: [RPC_URL] } } } as const;
if (ink.id !== CHAIN_ID) throw new Error("viem's Ink chain id changed");

export const EXPLORER = "https://explorer.inkonchain.com";
export const NATIVE = zeroAddress;

/** Product rules. The admin panel overrides most of them (lib/settings.ts); env overrides for testing. */
export const RULES = {
  turnSeconds: 300,
  snapshotGapMinSec: Number(process.env.SNAPSHOT_GAP_MIN_SEC ?? 300),
  snapshotGapMaxSec: Number(process.env.SNAPSHOT_GAP_MAX_SEC ?? 600),
  payoutThresholdUsd: Number(process.env.PAYOUT_THRESHOLD_USD ?? 50),
  flywheelMinUsd: Number(process.env.FLYWHEEL_MIN_USD ?? 5),
  minHolderUsd: Number(process.env.MIN_HOLDER_USD ?? 20),
  collectMinUsd: Number(process.env.COLLECT_MIN_USD ?? 5),
  minSendUsd: 0.01,
  splitBps: { holders: 7000, buyback: 1000, gas: 500, ops: 1500 },
  maxBasket: 10,
  /** The coin's Krakt project fee: every trade pays it, 100% to the coin's fee wallet. */
  projectFeeOptions: [100, 200, 300] as readonly number[],
  defaultProjectFeeBps: 200,
  /** Starting market cap a creator may pick, in USD (Krakt's own limits). */
  minStartCapUsd: 2_000,
  maxStartCapUsd: 50_000,
  defaultStartCapUsd: 3_000,
  slippageBps: 150,
  maxBuyLossBps: 500,
  batchSize: 150,
  /** Coins have 1 billion tokens, 18 decimals. */
  supply: 1_000_000_000,
} as const;

/** Public address of the site. Falls back to Railway's generated domain, then localhost. */
export const SITE_URL = (
  process.env.SITE_URL ||
  process.env.NEXT_PUBLIC_SITE_URL ||
  (process.env.RAILWAY_PUBLIC_DOMAIN ? `https://${process.env.RAILWAY_PUBLIC_DOMAIN}` : "http://localhost:3000")
).replace(/\/$/, "");

/** The project's X profile (X_URL: a link, or just the handle). Null hides the X button. */
export function xUrl(raw = process.env.X_URL): string | null {
  const m = /^(?:(?:https?:\/\/)?(?:www\.)?(?:x|twitter)\.com\/|@)?(\w{1,15})\/?(?:\?.*)?$/i.exec(raw?.trim() ?? "");
  return m ? `https://x.com/${m[1]}` : null;
}
