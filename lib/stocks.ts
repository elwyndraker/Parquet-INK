import type { Address } from "viem";
import { publicClient } from "./chain";
import { all, now, run, setConfig } from "./db";
import { getEthUsd } from "./ethprice";
import { ERC20_ABI, UNISWAP } from "./krakt";
import { buyQuote, checkQuote, fairPrice, hasLifiKey, lifiQuota, RateLimited, spareQuote, type BuyQuote } from "./lifi";
import { priceMap } from "./prices";
import { rules } from "./settings";
import { allTokens, buyableMap, hasLp, isOffered, tokenBySymbol, type TokenInfo } from "./tokens";

/**
 * Which reward tokens can really be bought on Ink. xStocks exist on Ink by the thousand, but only
 * some have a seller, and which ones changes with market hours. A token counts as buyable when a
 * live quote sells it for ETH at a fair price (the "worst price" setting).
 */

/** A check this recent is trusted, not repeated. */
const FRESH_SEC = 15 * 60;

async function record(t: TokenInfo, q: BuyQuote | null, ok: boolean) {
  const at = now();
  await run(
    `INSERT INTO buyable (address, ok, checked_at, last_ok, loss) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(address) DO UPDATE SET ok = excluded.ok, checked_at = excluded.checked_at, last_ok = COALESCE(excluded.last_ok, buyable.last_ok), loss = excluded.loss`,
    t.address.toLowerCase(), ok, at, ok ? at : null, q?.loss ?? null,
  );
}

/** USD in the pools from a raw balance. Null when there is some but its price is unknown. Pure. */
export const lpUsd = (balance: bigint, decimals: number, price: number | undefined): number | null =>
  balance === 0n ? 0 : price ? (Number(balance) / 10 ** decimals) * price : null;

let lpAt = 0;
/**
 * Read from the chain how much of every token Uniswap v4 holds on Ink. Two or three RPC calls cover
 * the whole list and use none of LI.FI's quota, so it says "No LP" long before a quote could.
 */
export async function scanLp(): Promise<number> {
  if (Date.now() - lpAt < FRESH_SEC * 1000) return 0;
  const tokens = allTokens().filter((t) => t.type !== "native");
  const prices = await priceMap();
  const res = await publicClient.multicall({
    contracts: tokens.map((t) => ({ address: t.address, abi: ERC20_ABI, functionName: "balanceOf" as const, args: [UNISWAP.poolManager] as const })), batchSize: 60_000,
  });
  const rows = tokens.flatMap((t, i) => {
    const r = res[i];
    const key = t.address.toLowerCase();
    return r.status === "success" ? [[key, lpUsd(r.result as bigint, t.decimals, prices.get(key)), now()] as const] : [];
  });
  if (!rows.length) return 0;
  await run(`INSERT INTO lp (address, usd, checked_at) VALUES ${rows.map(() => "(?, ?, ?)").join(", ")} ON CONFLICT(address) DO UPDATE SET usd = excluded.usd, checked_at = excluded.checked_at`, ...rows.flat());
  lpAt = Date.now();
  return rows.length;
}

/** How often a token is re-checked: coins' own rewards and anything with LP or a recent seller often, the long tail four times a day. */
const everySec = (t: { used: boolean; sold: boolean; catalog: boolean }) => (t.used || t.sold ? FRESH_SEC : t.catalog ? 6 * 3600 : 3600);

export type ToCheck = { address: string; used: boolean; sold: boolean; catalog: boolean };
/** Tokens due for a check, most overdue (relative to how often it is due) first. */
export function checkOrder(tokens: ToCheck[], checkedAt: Map<string, number>, at: number): string[] {
  const due = (t: ToCheck) => (at - (checkedAt.get(t.address) ?? 0)) / everySec(t);
  return tokens.filter((t) => due(t) >= 1).sort((a, b) => due(b) - due(a)).map((t) => t.address);
}

/** Check overdue tokens until they are all fresh, the time is up, or only the payouts' half of the quota is left. */
export async function checkStocks(opts: { maxMs: number; gapMs?: number; onCheck?: (t: TokenInfo, ok: boolean, q: BuyQuote | null) => void }): Promise<number> {
  const until = Date.now() + opts.maxMs;
  const ethUsd = await getEthUsd();
  const used = new Set((await all<{ basket: string }>("SELECT basket FROM coins WHERE status = 'active'")).flatMap((c) => JSON.parse(c.basket) as string[]));
  const last = await buyableMap();
  // Without an API key there are only enough quotes for the hand-picked list, what coins already use, and stocks that have LP.
  const tokens = allTokens().filter((t) => t.type !== "native" && (used.has(t.symbol) || (t.reward && (!t.catalog || hasLifiKey() || hasLp(last.get(t.address.toLowerCase()))))));
  const byAddress = new Map(tokens.map((t) => [t.address.toLowerCase(), t]));
  const list = tokens.map((t) => { const b = last.get(t.address.toLowerCase()); return { address: t.address.toLowerCase(), used: used.has(t.symbol), sold: hasLp(b) || isOffered(t, b), catalog: !!t.catalog }; });
  let n = 0;
  for (const address of checkOrder(list, new Map([...last].map(([k, b]) => [k, b.checkedAt])), now())) {
    if (Date.now() >= until || !spareQuote()) break;
    const t = byAddress.get(address)!;
    try {
      const q = await checkQuote(t.address, ethUsd);
      const ok = !!q && fairPrice(q, rules().maxBuyLossBps);
      await record(t, q, ok);
      opts.onCheck?.(t, ok, q);
      n++;
    } catch (e) {
      if (e instanceof RateLimited) break;
      console.warn(`stock check ${t.symbol}: ${(e as Error).message}`); // unknown, so the last answer stays
    }
    await new Promise((r) => setTimeout(r, opts.gapMs ?? 1_000));
  }
  await saveQuota();
  return n;
}

/** What the admin overview shows about LI.FI. */
export type SavedQuota = { key: boolean; limit: number | null; remaining: number | null; resetAt: number | null };
export async function saveQuota() {
  const q = lifiQuota();
  await setConfig("lifi_quota", JSON.stringify({ key: hasLifiKey(), limit: q?.limit ?? null, remaining: q?.remaining ?? null, resetAt: q?.resetAt ?? null } satisfies SavedQuota));
}

/** Payout-sized quotes that recently failed, so a closed market doesn't eat the quota. */
const refused = new Map<string, { at: number; wei: bigint }>();

export type Pick = { token: TokenInfo; quote: BuyQuote };
/**
 * The first token in `symbols` that `wei` of ETH can buy right now at a fair price. Null when none
 * can. Throws RateLimited when LI.FI won't answer: that is not the same as "nobody sells it".
 */
export async function firstBuyable(symbols: string[], wei: bigint, wallet: Address): Promise<Pick | null> {
  const rows = new Map((await all<{ address: string; ok: boolean; checked_at: number }>("SELECT address, ok, checked_at FROM buyable")).map((r) => [r.address, r]));
  for (const s of symbols) {
    const token = tokenBySymbol(s);
    if (!token || token.type === "native") continue;
    const key = token.address.toLowerCase();
    const seen = rows.get(key), no = refused.get(key);
    if (seen && !seen.ok && now() - seen.checked_at < FRESH_SEC) continue;
    if (no && now() - no.at < FRESH_SEC && wei >= no.wei) continue;
    let quote: BuyQuote | null;
    try {
      quote = await buyQuote({ token: token.address, wei, wallet, slippagePct: rules().slippageBps / 100 });
    } catch (e) {
      if (e instanceof RateLimited) throw e;
      console.warn(`quote for ${s}: ${(e as Error).message}`);
      continue;
    }
    if (quote && fairPrice(quote, rules().maxBuyLossBps)) {
      refused.delete(key);
      await record(token, quote, true);
      return { token, quote };
    }
    refused.set(key, { at: now(), wei });
  }
  return null;
}
