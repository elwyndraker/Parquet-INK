import { parseAbi, type Address } from "viem";

/** Hookit's factory and router on Ink (same as lib/hookit.ts), for trading from the browser. */
const FACTORY = "0x8098eD381d8145682618Eb2de779dB0d06d4050a" as Address;
export const HOOKIT_ROUTER = "0x163e77A0Ac77dC88c918527038feac6E8AEB80E8" as const;

export const hookitRouterAbi = parseAbi([
  "struct Hop { address factory; uint256 id; uint8 market; uint160 sqrtPriceLimitX96; }",
  "function quoteExactIn(address currencyIn, address currencyOut, uint256 amountIn, Hop[] hops, address hint, uint256 deadline) returns (uint256 amountOut)",
  "function swapExactIn(address currencyIn, address currencyOut, uint256 amountIn, uint256 minOut, Hop[] hops, address recipient, address hint, uint256 deadline) payable returns (uint256 amountOut)",
]);
/** The route to a coin's own pool, by its launch number. */
export const hookitHops = (launchId: string) => [{ factory: FACTORY, id: BigInt(launchId), market: 0, sqrtPriceLimitX96: 0n }];
