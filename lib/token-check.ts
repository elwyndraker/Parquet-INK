import { isAddress, parseAbi, type Address } from "viem";
import { publicClient } from "./chain";
import { getEthUsd } from "./ethprice";
import { buyQuote, lifiToken, RateLimited } from "./lifi";
import { allTokens, type Category, type TokenInfo } from "./tokens";

/**
 * Checks a token before it can be a reward. Needs: a contract with decimals on Ink, LI.FI knowing
 * it (that is how rounds buy it), and a real ETH quote for ~$50 that loses under 5% against
 * LI.FI's own price (over 1% on $500 → marked thin).
 */
const MAX_LOSS_SMALL = 0.05;
const LIMITED_LOSS_BIG = 0.01;
const erc20 = parseAbi(["function name() view returns (string)", "function symbol() view returns (string)", "function decimals() view returns (uint8)"]);
const PLACEHOLDER = "0x000000000000000000000000000000000000dEaD" as Address;

export type CheckInput = { address: string; type?: string; symbol?: string; category?: string };
export type CheckResult = { token: TokenInfo; priceUsd: number | null; loss50: number; loss500: number | null; tool: string };

export class TokenCheckError extends Error {}
const fail = (m: string): never => { throw new TokenCheckError(m); };

export async function checkToken(input: CheckInput): Promise<CheckResult> {
  const address = String(input.address ?? "").trim().toLowerCase() as Address;
  if (!isAddress(address)) fail("That isn't a contract address (0x… with 40 hex characters).");
  const type = (input.type || "crypto") as TokenInfo["type"];
  if (!["stock", "etf", "crypto"].includes(type)) fail("Type must be stock, etf or crypto.");
  const category = input.category || undefined;
  if (category && category !== "pre-ipo" && category !== "yield") fail("Shelf must be pre-ipo, yield or none.");
  const known = allTokens();
  if (known.some((t) => t.address.toLowerCase() === address)) fail("That token is already in the list.");

  const code = await publicClient.getCode({ address });
  if (!code || code === "0x") fail("No contract at that address on Ink.");
  const read = <T>(functionName: "name" | "symbol" | "decimals") =>
    publicClient.readContract({ address, abi: erc20, functionName }).catch(() => null) as Promise<T | null>;
  const [name, chainSymbol, decimals] = await Promise.all([read<string>("name"), read<string>("symbol"), read<number>("decimals")]);
  if (decimals === null) fail("It doesn't answer decimals(), so it isn't a normal ERC-20.");
  const symbol = (input.symbol?.trim() || chainSymbol || "").trim();
  if (!/^[A-Za-z0-9.$_-]{1,12}$/.test(symbol)) fail(`Symbol "${symbol}" won't work in baskets. Give it a short symbol (letters and numbers).`);
  if (known.some((t) => t.symbol === symbol)) fail(`Symbol ${symbol} is taken by another token. Give it a different one.`);

  const listed = await lifiToken(address);
  if (!listed) fail("LI.FI doesn't know this token on Ink, so rounds couldn't buy it.");
  const priceUsd = Number(listed!.priceUSD) || null;
  if (!priceUsd) fail("LI.FI has no price for it, so its value can't be checked.");

  const token: TokenInfo = { symbol, name: (name ?? symbol).replace(/\s*xStock$/, ""), type, address, decimals: decimals!, reward: true, limited: false };
  if (listed!.logoURI) token.icon = listed!.logoURI;
  if (category) token.category = category as Category;

  const ethUsd = await getEthUsd();
  const loss = async (usd: number) => {
    const wei = BigInt(Math.floor((usd / ethUsd) * 1e18));
    const q = await buyQuote({ token: address, wei, wallet: PLACEHOLDER, slippagePct: 3 });
    if (!q) return null;
    const gotUsd = (Number(q.expected) / 10 ** decimals!) * priceUsd!;
    return { loss: Math.max(0, 1 - gotUsd / usd), tool: q.tool };
  };
  const small = await loss(50).catch((e) => { if (e instanceof RateLimited) fail(`${e.message}. Try again then.`); throw e; });
  if (!small) fail("Nobody on Ink will sell $50 of it for ETH right now (no LI.FI quote). xStocks only quote while their market makers are open: try again during US market hours.");
  if (small!.loss > MAX_LOSS_SMALL) fail(`Too thin: a $50 buy would lose ${(small!.loss * 100).toFixed(1)}% against its price.`);
  const big = await loss(500).catch(() => null);
  token.limited = !big || big.loss > LIMITED_LOSS_BIG;
  return { token, priceUsd, loss50: small!.loss, loss500: big?.loss ?? null, tool: small!.tool };
}

export const describeCheck = (r: CheckResult) =>
  `${r.token.symbol} (${r.token.name}): ${r.priceUsd ? `$${r.priceUsd.toPrecision(5)}` : "no price"}, bought through ${r.tool}, ` +
  `${(r.loss50 * 100).toFixed(2)}% under its price on $50${r.loss500 === null ? ", no quote for $500" : ` and ${(r.loss500 * 100).toFixed(2)}% on $500`}${r.token.limited ? " (marked thin)" : ""}.`;
