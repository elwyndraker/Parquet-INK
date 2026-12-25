import { parseAbi } from "viem";

/** Krakt's router and quoter on Ink (same as lib/krakt.ts), for trading from the browser. */
export const ROUTER = "0xb68a4ba9c58656e7d442309eb24ae471cb4607f7" as const;
export const QUOTER = "0x1d94b1d3d92885aa643f1f9100b69ccecd845d84" as const;

const QUOTE = "(uint256 amountOut, uint256 amountInUsed, uint256 platformFee, uint256 projectFee, uint160 sqrtPriceBefore, uint160 sqrtPriceAfter, uint256 priceMoveBps, bool complete)";
export const quoterAbi = parseAbi([
  `function quoteBuy(address token, uint256 amountIn) view returns (${QUOTE} result)`,
  `function quoteSell(address token, uint256 amountIn) view returns (${QUOTE} result)`,
]);
export const routerAbi = parseAbi([
  "function buyExactInput(address token, uint256 amountIn, uint256 minTokensOut, address recipient, uint256 deadline, address referrer) payable returns (uint256, uint256)",
  "function sellExactInput(address token, uint256 amountIn, uint256 minQuoteOut, address recipient, uint256 deadline) returns (uint256, uint256)",
]);
export const erc20Abi = parseAbi([
  "function balanceOf(address) view returns (uint256)",
  "function allowance(address, address) view returns (uint256)",
  "function approve(address, uint256) returns (bool)",
]);
