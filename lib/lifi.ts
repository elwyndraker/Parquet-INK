import { type Address, type Hex, getAddress, isAddress, zeroAddress } from "viem";
import { CHAIN_ID } from "./config";
import type { Call } from "./krakt";

// LI.FI (li.quest): finds where ETH can buy a token on Ink, across DEXes and
// market makers, and returns one transaction that does it. This is how a fee
// wallet buys xStocks: they have no Uniswap pools on Ink, but market makers
// quote them through LI.FI at close to the stock's price.
//
// A quote is a transaction LI.FI built. Before it is signed, buyQuote checks
// that it goes to LI.FI's own contract on Ink, spends exactly the ETH asked,
// buys the token asked for the fee wallet itself, and sets a minimum amount out
// within the slippage allowed. Anything else is refused.

const API = "https://li.quest/v1";
/** LI.FI's contract on Ink (its "diamond"). Every quote's transaction must go here. */
export const LIFI_DIAMOND: Address = getAddress("0x864b314D4C5a0399368609581d3E8933a63b9232");
/** Gas a LI.FI buy uses at most (its quotes ask for about 1.4M), for cost planning. */
export const LIFI_BUY_GAS = 1_500_000n;
/** ETH a route check prices, in USD: about the smallest buy a payout makes. */
const CHECK_USD = 25;

function headers(): HeadersInit {
  const key = process.env.LIFI_API_KEY?.trim();
  return key ? { "x-lifi-api-key": key } : {};
}

/**
 * LI.FI limits quotes per IP: 75 every 2 hours without an API key, far more with one. Every quote
 * answer says what is left, so nothing here assumes a number. Payouts must never run out because of
 * routine stock checks, so checks stop at half (see spareQuote) and payouts may use the rest.
 */
export type Quota = { limit: number; remaining: number; resetAt: number };
let quota: Quota | undefined;
export const lifiQuota = () => quota;
export const hasLifiKey = () => !!process.env.LIFI_API_KEY?.trim();

/** The quote limit is used up. This says nothing about whether a token can be bought. */
export class RateLimited extends Error {
  constructor(public resetAt: number) {
    super(`LI.FI's quote limit is used up until ${new Date(resetAt).toISOString().slice(11, 16)} UTC${hasLifiKey() ? "" : " (set LIFI_API_KEY to raise it)"}`);
  }
}

/** Read the limit headers of an answer. Pure, so it is unit-tested directly. */
export function quotaFrom(h: { get(name: string): string | null }, status: number, at: number): Quota | undefined {
  const num = (n: string) => { const v = h.get(n); return v !== null && v.trim() !== "" && Number.isFinite(Number(v)) ? Number(v) : undefined; };
  const limit = num("ratelimit-limit"), left = num("ratelimit-remaining"), reset = num("ratelimit-reset") ?? num("retry-after");
  if (status === 429) return { limit: limit ?? 0, remaining: 0, resetAt: at + (reset ?? 60) * 1000 };
  return limit === undefined || left === undefined ? undefined : { limit, remaining: left, resetAt: at + (reset ?? 60) * 1000 };
}

/** Whether a routine check may use a quote now: only while more than half the limit is left. */
export const spareQuote = (q: Quota | undefined = quota, at = Date.now()) => !q || at >= q.resetAt || q.remaining > q.limit / 2;

async function get<T>(path: string, params: Record<string, string>): Promise<T> {
  // Only /quote has the tight limit; the token list has its own.
  const counted = path === "/quote";
  if (counted && quota && quota.remaining <= 0 && Date.now() < quota.resetAt) throw new RateLimited(quota.resetAt);
  const integrator = process.env.LIFI_INTEGRATOR?.trim();
  const q = new URLSearchParams(integrator ? { ...params, integrator } : params);
  const res = await fetch(`${API}${path}?${q}`, { headers: headers(), cache: "no-store", signal: AbortSignal.timeout(20_000) });
  if (counted) quota = quotaFrom(res.headers, res.status, Date.now()) ?? quota;
  if (counted && res.status === 429) throw new RateLimited(quota!.resetAt);
  const body = (await res.json().catch(() => null)) as (T & { message?: string }) | null;
  if (!res.ok || !body) throw new Error(`LI.FI ${path}: ${body?.message ?? res.status}`);
  return body;
}

export type LifiToken = { address: string; symbol: string; name: string; decimals: number; priceUSD?: string; logoURI?: string };

/** One token as LI.FI knows it on Ink (price included), or null if it does not. */
export async function lifiToken(token: Address): Promise<LifiToken | null> {
  try {
    return await get<LifiToken>("/token", { chain: String(CHAIN_ID), token });
  } catch {
    return null;
  }
}

/** Every token LI.FI lists on Ink, with its USD price. */
export async function lifiTokens(): Promise<LifiToken[]> {
  const body = await get<{ tokens: Record<string, LifiToken[]> }>("/tokens", { chains: String(CHAIN_ID) });
  return body.tokens[String(CHAIN_ID)] ?? [];
}

type Quote = {
  tool: string;
  action: { fromToken: { address: string }; toToken: { address: string }; fromAmount: string; fromChainId: number; toChainId: number; fromAddress: string; toAddress: string };
  estimate: { toAmount: string; toAmountMin: string; fromAmountUSD?: string; toAmountUSD?: string };
  transactionRequest: { to: string; data: string; value: string; chainId: number; from?: string };
};

export type BuyQuote = Call & {
  /** Tokens the quote expects to deliver. */
  expected: bigint;
  /** The least the transaction accepts; it reverts below this. */
  minOut: bigint;
  tool: string;
  /** Share of the money lost against LI.FI's own prices (0.05 = 5%; negative = better than its price). Null when it has no price. */
  loss: number | null;
};

/** 1 - (value received / value spent). Null when either value is missing. */
export function quoteLoss(fromUsd: string | undefined, toUsd: string | undefined): number | null {
  const a = Number(fromUsd), b = Number(toUsd);
  return a > 0 && b > 0 ? 1 - b / a : null;
}

/** A quote is only used when its price is known and loses no more than `maxLossBps`. */
export const fairPrice = (q: { loss: number | null }, maxLossBps: number) => q.loss !== null && q.loss * 10_000 <= maxLossBps;

/**
 * A checked transaction that spends `wei` ETH from `wallet` on `token`, sent
 * to `wallet`. Null when nobody on Ink will sell that much of it right now.
 * Throws when LI.FI answers with a transaction that does not match the request.
 */
export async function buyQuote(p: { token: Address; wei: bigint; wallet: Address; slippagePct: number }): Promise<BuyQuote | null> {
  let q: Quote;
  try {
    q = await get<Quote>("/quote", {
      fromChain: String(CHAIN_ID),
      toChain: String(CHAIN_ID),
      fromToken: zeroAddress,
      toToken: p.token,
      fromAmount: p.wei.toString(),
      fromAddress: p.wallet,
      toAddress: p.wallet,
      slippage: String(p.slippagePct / 100),
    });
  } catch (err) {
    // "No available quotes" means no route: not an error, just nothing to buy with right now.
    if (/no available quotes|no routes|not found|404/i.test((err as Error).message)) return null;
    throw err;
  }
  const tx = q.transactionRequest;
  const same = (a: string | undefined, b: string) => !!a && isAddress(a) && getAddress(a) === getAddress(b);
  const problems = [
    !same(tx?.to, LIFI_DIAMOND) && `goes to ${tx?.to}, not LI.FI's contract`,
    tx?.chainId !== CHAIN_ID && `is for chain ${tx?.chainId}`,
    q.action.fromChainId !== CHAIN_ID || q.action.toChainId !== CHAIN_ID ? "leaves Ink" : false,
    !same(q.action.fromToken.address, zeroAddress) && "does not spend ETH",
    !same(q.action.toToken.address, p.token) && `buys ${q.action.toToken.address}`,
    !same(q.action.toAddress, p.wallet) && `pays ${q.action.toAddress}`,
    BigInt(q.action.fromAmount) !== p.wei && "spends a different amount",
    BigInt(tx.value) !== p.wei && `sends ${BigInt(tx.value)} wei, not ${p.wei}`,
    !/^0x[0-9a-fA-F]+$/.test(tx.data) && "has no calldata",
  ].filter(Boolean);
  if (problems.length) throw new Error(`refused a LI.FI quote that ${problems.join(", ")}`);

  const expected = BigInt(q.estimate.toAmount);
  const minOut = BigInt(q.estimate.toAmountMin);
  if (expected === 0n || minOut === 0n) return null;
  // The transaction itself enforces minOut. It must not be looser than the slippage allowed.
  const floor = (expected * BigInt(Math.floor((100 - p.slippagePct) * 100))) / 10_000n;
  if (minOut < floor) throw new Error(`refused a LI.FI quote whose minimum (${minOut}) is below ${p.slippagePct}% slippage (${floor})`);
  return { to: LIFI_DIAMOND, data: tx.data as Hex, value: p.wei, expected, minOut, tool: q.tool, loss: quoteLoss(q.estimate.fromAmountUSD, q.estimate.toAmountUSD) };
}

/** A quote for about $25 of ETH, to see if `token` can be bought (the sender is a placeholder; nothing is signed). */
export function checkQuote(token: Address, ethUsd: number): Promise<BuyQuote | null> {
  const wei = BigInt(Math.floor((CHECK_USD / ethUsd) * 1e18));
  return buyQuote({ token, wei, wallet: getAddress("0x000000000000000000000000000000000000dEaD"), slippagePct: 3 });
}
