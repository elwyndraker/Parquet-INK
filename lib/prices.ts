import { formatUnits } from "viem";
import { NATIVE } from "./config";
import { all, now, run } from "./db";
import { getEthUsd } from "./ethprice";
import { lifiTokens } from "./lifi";
import { allTokens, tokenByAddress } from "./tokens";

/**
 * USD prices of ETH and every reward token. ETH comes from Coinbase and Kraken (they must agree);
 * reward tokens from LI.FI's Ink token list, which prices every xStock it can route. The worker
 * refreshes them every minute; pages read the stored prices.
 */
export async function refreshPrices(): Promise<number> {
  const eth = await getEthUsd(0);
  const found: [string, number][] = [[NATIVE, eth]];
  const listed = new Map((await lifiTokens()).map((t) => [t.address.toLowerCase(), Number(t.priceUSD)]));
  for (const t of allTokens()) {
    if (t.address === NATIVE) continue;
    const p = listed.get(t.address.toLowerCase());
    if (p && Number.isFinite(p) && p > 0) found.push([t.address.toLowerCase(), p]);
  }
  // One statement: there are over 1,500 tokens.
  await run(
    `INSERT INTO prices (token, usd, updated_at) VALUES ${found.map(() => "(?, ?, ?)").join(", ")} ON CONFLICT(token) DO UPDATE SET usd = excluded.usd, updated_at = excluded.updated_at`,
    ...found.flatMap(([token, usd]) => [token, usd, now()]),
  );
  return found.length;
}

export async function priceMap(): Promise<Map<string, number>> {
  return new Map((await all<{ token: string; usd: number }>("SELECT token, usd FROM prices")).map((r) => [r.token, r.usd]));
}

export const ethUsdOf = (prices: Map<string, number>) => prices.get(NATIVE) ?? 0;

export function usdOf(prices: Map<string, number>, tokenAddress: string, amount: bigint): number {
  const t = tokenByAddress(tokenAddress);
  const p = prices.get(tokenAddress.toLowerCase());
  if (!t || p === undefined) return 0;
  return Number(formatUnits(amount, t.decimals)) * p;
}

/** ETH (wei) in USD. */
export const weiUsd = (prices: Map<string, number>, wei: bigint) => (Number(wei) / 1e18) * ethUsdOf(prices);
