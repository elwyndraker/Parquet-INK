import { createPublicClient, http, type Address } from "viem";
import { ink, RPC_URL } from "./config";

/**
 * One read client for the site and the worker. Reads made together go out as one Multicall3 call:
 * Ink's public RPC rate-limits per request.
 */
export const publicClient = createPublicClient({
  chain: ink,
  transport: http(RPC_URL, { timeout: 30_000, retryCount: 3, retryDelay: 500 }),
  batch: { multicall: { wait: 16 } },
});

/** Kept for code shared with the old LoonPad modules. */
export const getClient = () => publicClient;

const codeCache = new Map<string, boolean>();
/** True for smart contracts. EIP-7702 delegated wallets (0xef0100…) still count as people. */
export async function isContract(addr: string): Promise<boolean> {
  const key = addr.toLowerCase();
  if (codeCache.has(key)) return codeCache.get(key)!;
  const code = await publicClient.getCode({ address: addr as Address });
  const r = !!code && code !== "0x" && !code.startsWith("0xef0100");
  codeCache.set(key, r);
  return r;
}
