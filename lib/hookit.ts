import {
  type Address, BaseError, ContractFunctionRevertedError, type Hex, type StateOverride, type TransactionReceipt,
  encodeAbiParameters, encodeFunctionData, formatEther, getAddress, parseAbi, parseAbiParameters, parseEventLogs, zeroAddress,
} from "viem";
import { publicClient } from "./chain";
import { type Call, type Launch, type Launched, type Payout, priceFromSqrt, UNISWAP } from "./krakt";
import { HOOKIT_BASE_BPS, HOOKIT_CREATOR_BPS, type HookitTerms } from "./launchpads";

// Everything that talks to Hookit (https://www.hookit.fun), the second launchpad on Ink.
//
// A Hookit launch puts the whole supply (1 billion) in one locked Uniswap v4 position paired with
// ETH, and a hook charges every trade: 1% base, plus an optional "hook tax". The wallet that sends
// the launch is the coin's creator for good: 0.6 of the 1% and, as we set it up, the whole hook tax
// are credited to it in Hookit's FeeEscrow, in ETH, inside each trade. Only that wallet can claim
// them, and no one can point them elsewhere. So, as on Krakt, the coin's fee wallet launches it.
//
// Addresses, ABIs and the config layout: https://www.hookit.fun/docs (contract sources verified on
// Sourcify). The launch is built here, without Hookit's API, so a launch only depends on the chain.
// test/hookit.test.ts checks it is byte for byte what Hookit's own API builds.

export const HOOKIT = {
  factory: getAddress("0x8098eD381d8145682618Eb2de779dB0d06d4050a"),
  hook: getAddress("0xCc3481b6Dbae518fb710447F8b0c6E67302F3ffF"),
  router: getAddress("0x163e77A0Ac77dC88c918527038feac6E8AEB80E8"),
  feeEscrow: getAddress("0xC099bD7D9Cb55A41A04bfD232394895694318fc0"),
  hktDrops: getAddress("0xFCF83B87817DCe133279F7b04738786891Cf6d87"),
} as const;
/** The registered id of HOOKIT.hook. If Hookit moves to another hook, launches stop until this file is checked against it. */
const HOOK_ID = 8;
/** Hookit's Anti-MEV module, plugged in by id as its own site does. It takes nothing from the fees. */
const ANTI_MEV_MODULE = 47;
const SNIPE_TAX_BPS = 9_000n;
const SNIPE_SECONDS = 30n;
const SUPPLY = 10n ** 27n;
const DEAD = getAddress("0x000000000000000000000000000000000000dEaD");

export const HOOKIT_FACTORY_ABI = parseAbi([
  "struct Market { address quote; uint16 bps; }",
  "struct LaunchParams { string name; string symbol; string metadataURI; uint256 totalSupply; Market[] markets; int24 tickSpacing; uint32 hookId; bytes hookConfig; uint256 devBuyQuoteIn; uint256 minDevBuyTokensOut; }",
  "struct LaunchInfo { address token; address creator; address hook; uint32 hookId; uint8 marketCount; uint8 preset; int24 tickSpacing; uint24 poolFee; uint64 launchedAt; bytes32 configHash; uint256 bitmask; uint256 vestPacked; }",
  "struct LaunchMarket { address quote; uint16 bps; bytes32 poolId; int24 tickLower; int24 tickUpper; uint128 liquidity; }",
  "function launch(LaunchParams p) payable returns (uint256 launchId, address token, bytes32 poolId)",
  "function launches(uint256 id) view returns (LaunchInfo)",
  "function launchMarkets(uint256 id, uint256 index) view returns (LaunchMarket)",
  "function tokenLaunchId(address token) view returns (uint256)",
  "function launchFee() view returns (uint256)",
  "function launchFdvUsdX18() view returns (uint256)",
  "function maxDevBuyBps() view returns (uint16)",
  "function mcapQuoteFor(address token) view returns (uint256)",
  "function isQuoteAllowed(address token) view returns (bool)",
  "function defaultHookId() view returns (uint32)",
  "event TokenLaunched(uint256 indexed launchId, address indexed token, address indexed creator, bytes32 poolId, address hook, uint32 hookId, uint8 marketCount, bytes32 configHash)",
  "event DevBuyExecuted(uint256 indexed launchId, address indexed buyer, uint256 quoteIn, uint256 tokensOut)",
  "error DevBuyTooLarge()",
]);
export const HOOKIT_ESCROW_ABI = parseAbi([
  "function balanceOf(address account, address currency) view returns (uint256)",
  "function claim(address currency)",
  "event Claimed(address indexed account, address indexed currency, uint256 amount)",
]);
export const HOOKIT_ROUTER_ABI = parseAbi([
  "struct Hop { address factory; uint256 id; uint8 market; uint160 sqrtPriceLimitX96; }",
  "function quoteExactIn(address currencyIn, address currencyOut, uint256 amountIn, Hop[] hops, address hint, uint256 deadline) returns (uint256 amountOut)",
  "function swapExactIn(address currencyIn, address currencyOut, uint256 amountIn, uint256 minOut, Hop[] hops, address recipient, address hint, uint256 deadline) payable returns (uint256 amountOut)",
]);
const STATE_VIEW_ABI = parseAbi(["function getSlot0(bytes32 poolId) view returns (uint160 sqrtPriceX96, int24 tick, uint24 protocolFee, uint24 lpFee)"]);

const factory = { address: HOOKIT.factory, abi: HOOKIT_FACTORY_ABI } as const;

// ---------------------------------------------------------------- launching

/** Hookit's packed settings (docs, "Bitmask layout"): anti-snipe, the hook tax, and all of that tax to the launching wallet. */
export function hookitBitmask(taxBps: number, antiSnipe: boolean): bigint {
  let b = 0n;
  if (antiSnipe) b |= 1n | (SNIPE_SECONDS << 23n) | (SNIPE_TAX_BPS << 95n);
  if (taxBps > 0) b |= (1n << 4n) | (BigInt(taxBps) << 7n) | (10_000n << 55n);
  return b;
}

export function hookitConfig(p: { taxBps: number; antiSnipe: boolean; antiMev: boolean }): Hex {
  return encodeAbiParameters(parseAbiParameters("(uint8 version, uint256 bitmask, uint256 vestPacked, (uint32 moduleId, uint16 potBps, bytes initData)[] hooks)"), [{
    version: 1, bitmask: hookitBitmask(p.taxBps, p.antiSnipe), vestPacked: 0n,
    hooks: p.antiMev ? [{ moduleId: ANTI_MEV_MODULE, potBps: 0, initData: "0x" }] : [],
  }]);
}

/** Why a launch on Hookit can't go ahead right now, or null when it can. */
export async function launchBlocker(): Promise<string | null> {
  const [hookId, eth] = await Promise.all([
    publicClient.readContract({ ...factory, functionName: "defaultHookId" }),
    publicClient.readContract({ ...factory, functionName: "isQuoteAllowed", args: [zeroAddress] }),
  ]);
  if (hookId !== HOOK_ID) return "Hookit changed its launch hook; PARQUET needs an update";
  return eth ? null : "Hookit no longer accepts ETH launches";
}

export const launchFeeWei = () => publicClient.readContract({ ...factory, functionName: "launchFee" });

export async function hookitTerms(): Promise<HookitTerms> {
  const [fee, fdv, devBps, mcapWei] = await Promise.all([
    launchFeeWei(),
    publicClient.readContract({ ...factory, functionName: "launchFdvUsdX18" }),
    publicClient.readContract({ ...factory, functionName: "maxDevBuyBps" }),
    publicClient.readContract({ ...factory, functionName: "mcapQuoteFor", args: [zeroAddress] }),
  ]);
  return {
    launchFeeEth: formatEther(fee), startCapUsd: Math.round(Number(fdv) / 1e18),
    maxFirstBuyPct: devBps / 100, maxFirstBuyEth: Math.floor((Number(mcapWei) / 1e18) * (devBps / 10_000) * 1000) / 1000,
  };
}

export type HookitLaunchParams = {
  name: string; symbol: string; uri: string; feeWallet: Address;
  /** What reaches the pot: the creator's 0.6% plus the hook tax. */
  projectFeeBps: number;
  antiSnipe?: boolean; antiMev?: boolean;
  /** Optional first buy in wei, in the launch transaction. Its tokens go to the fee wallet. */
  firstBuyWei: bigint;
  /** For read-only checks: a balance to pretend the fee wallet has. */
  stateOverride?: StateOverride;
};

const isRevert = (e: unknown) => (e instanceof BaseError ? (e.walk((x) => x instanceof ContractFunctionRevertedError) as ContractFunctionRevertedError | null) : null);

/** The launch the coin's fee wallet sends, simulated from that wallet first. */
export async function launchCall(p: HookitLaunchParams): Promise<Call> {
  const args = [{
    name: p.name, symbol: p.symbol, metadataURI: p.uri, totalSupply: SUPPLY,
    markets: [{ quote: zeroAddress, bps: 10_000 }], tickSpacing: 60, hookId: HOOK_ID,
    hookConfig: hookitConfig({ taxBps: p.projectFeeBps - HOOKIT_CREATOR_BPS, antiSnipe: !!p.antiSnipe, antiMev: !!p.antiMev }),
    // The pool is created in this same transaction, so nobody can trade ahead of the first buy.
    devBuyQuoteIn: p.firstBuyWei, minDevBuyTokensOut: p.firstBuyWei > 0n ? 1n : 0n,
  }] as const;
  const value = (await launchFeeWei()) + p.firstBuyWei;
  try {
    await publicClient.simulateContract({ ...factory, functionName: "launch", args, value, account: p.feeWallet, stateOverride: p.stateOverride });
  } catch (e) {
    if (isRevert(e)?.data?.errorName === "DevBuyTooLarge") {
      const t = await hookitTerms();
      throw new Error(`On Hookit the first buy can be at most ${t.maxFirstBuyPct}% of supply, about ${t.maxFirstBuyEth} ETH`);
    }
    throw e;
  }
  return { to: HOOKIT.factory, value, data: encodeFunctionData({ abi: HOOKIT_FACTORY_ABI, functionName: "launch", args }) };
}

/** The coin a launch transaction created, and what its first buy got. */
export function launchedIn(receipt: TransactionReceipt): Launched | null {
  const [e] = parseEventLogs({ abi: HOOKIT_FACTORY_ABI, eventName: "TokenLaunched", logs: receipt.logs }).filter((x) => getAddress(x.address) === HOOKIT.factory);
  if (!e) return null;
  const buys = parseEventLogs({ abi: HOOKIT_FACTORY_ABI, eventName: "DevBuyExecuted", logs: receipt.logs })
    .filter((x) => getAddress(x.address) === HOOKIT.factory && x.args.launchId === e.args.launchId);
  return {
    token: getAddress(e.args.token), creator: getAddress(e.args.creator), marketId: e.args.poolId, module: getAddress(e.args.hook),
    projectFeeBps: 0, tokensBought: buys.reduce((s, x) => s + x.args.tokensOut, 0n),
  };
}

// ---------------------------------------------------------------- coin state

const taxOf = (bitmask: bigint) => Number((bitmask >> 7n) & 0xffffn);

/** Hookit's record of `token`, or null if its v3 factory did not launch it. */
export async function readLaunch(token: Address, launchBlock = 0): Promise<(Launch & { bitmask: bigint; vestPacked: bigint; markets: number }) | null> {
  const id = await publicClient.readContract({ ...factory, functionName: "tokenLaunchId", args: [token] });
  if (id === 0n) return null;
  const [l, m] = await Promise.all([
    publicClient.readContract({ ...factory, functionName: "launches", args: [id] }),
    publicClient.readContract({ ...factory, functionName: "launchMarkets", args: [id, 0n] }),
  ]);
  if (getAddress(l.token) !== getAddress(token)) return null;
  return {
    token: getAddress(l.token), creator: getAddress(l.creator), quote: getAddress(m.quote), module: getAddress(l.hook), marketId: m.poolId,
    projectFeeBps: HOOKIT_CREATOR_BPS + taxOf(l.bitmask), protocolFeeBps: HOOKIT_BASE_BPS - HOOKIT_CREATOR_BPS, launchBlock,
    launchpadId: id.toString(), bitmask: l.bitmask, vestPacked: l.vestPacked, markets: l.marketCount,
  };
}

/** Why the coin's fees do not all go to `feeWallet` for good, or null when they do. */
export async function payoutProblem(launch: Launch, feeWallet: Address): Promise<string | null> {
  const l = await readLaunch(launch.token);
  return l ? configProblem(l, feeWallet) : "Hookit has no record of it";
}
export function configProblem(l: { creator: Address; quote: Address; module: Address; markets: number; bitmask: bigint; vestPacked: bigint }, feeWallet: Address): string | null {
  if (l.creator !== feeWallet) return `it was launched by ${l.creator}, not its fee wallet ${feeWallet}`;
  if (l.markets !== 1 || l.quote !== zeroAddress) return "it is not paired with ETH alone";
  if (l.module !== HOOKIT.hook) return `it uses an unknown hook ${l.module}`;
  // Any other module (vesting, floor, creator share to hook…) would change this number.
  if (l.vestPacked !== 0n || l.bitmask !== hookitBitmask(taxOf(l.bitmask), (l.bitmask & 1n) === 1n)) return "its fees are shared with other Hookit modules";
  return null;
}

/** ETH per whole token, from the coin's pool. */
export async function priceEth(launch: Launch): Promise<number> {
  const [sqrt] = await publicClient.readContract({ address: UNISWAP.stateView, abi: STATE_VIEW_ABI, functionName: "getSlot0", args: [launch.marketId] });
  return priceFromSqrt(sqrt);
}

// ---------------------------------------------------------------- fees

/** ETH the escrow holds for the fee wallet. A fee wallet launches one coin only, so all of it is that coin's. */
export function unclaimedFees(_launch: Launch, feeWallet: Address): Promise<bigint> {
  return publicClient.readContract({ address: HOOKIT.feeEscrow, abi: HOOKIT_ESCROW_ABI, functionName: "balanceOf", args: [feeWallet, zeroAddress] });
}
export function claimCall(): Call {
  return { to: HOOKIT.feeEscrow, data: encodeFunctionData({ abi: HOOKIT_ESCROW_ABI, functionName: "claim", args: [zeroAddress] }) };
}
/** ETH the escrow paid `feeWallet` in a landed claim. */
export function paidIn(receipt: TransactionReceipt, _token: Address, feeWallet: Address): Payout[] {
  return parseEventLogs({ abi: HOOKIT_ESCROW_ABI, eventName: "Claimed", logs: receipt.logs })
    .filter((e) => getAddress(e.address) === HOOKIT.feeEscrow && getAddress(e.args.account) === feeWallet && e.args.currency === zeroAddress)
    .map((e) => ({ hash: e.transactionHash, logIndex: e.logIndex, blockNumber: e.blockNumber, amount: e.args.amount }));
}

// ---------------------------------------------------------------- buying back

/** Buys `wei` worth of the coin through Hookit's router. Null when the pool can't fill it. */
export async function buyCall(p: { launch: Launch; recipient: Address; wei: bigint; slippagePct: number }): Promise<(Call & { quoted: bigint }) | null> {
  const hops = [{ factory: HOOKIT.factory, id: BigInt(p.launch.launchpadId!), market: 0, sqrtPriceLimitX96: 0n }];
  const deadline = BigInt(Math.floor(Date.now() / 1000) + 300);
  let quoted: bigint;
  try {
    quoted = (await publicClient.simulateContract({
      address: HOOKIT.router, abi: HOOKIT_ROUTER_ABI, functionName: "quoteExactIn", account: p.recipient,
      args: [zeroAddress, p.launch.token, p.wei, hops, p.recipient, deadline],
    })).result;
  } catch (e) {
    if (isRevert(e)) return null;
    throw e;
  }
  if (quoted === 0n) return null;
  const min = (quoted * BigInt(Math.floor((100 - p.slippagePct) * 100))) / 10_000n;
  return {
    to: HOOKIT.router, value: p.wei, quoted,
    data: encodeFunctionData({ abi: HOOKIT_ROUTER_ABI, functionName: "swapExactIn", args: [zeroAddress, p.launch.token, p.wei, min, hops, p.recipient, p.recipient, deadline] }),
  };
}

// ---------------------------------------------------------------- trades

type SwapLog = { transactionHash: Hex; logIndex: number; args: { sender?: Address; amount0?: bigint; amount1?: bigint; sqrtPriceX96?: bigint } };
type TransferLog = { transactionHash: Hex; args: { from?: Address; to?: Address; value?: bigint } };

/**
 * A pool swap as a trade, or null for the hook's own small buys (Hookit's $HKT holder drops). The
 * pool only sees ETH after the hook's fee, so the fee is added back to give what the trader paid
 * or got. The trader is whoever the coin moved to or from: the swap itself only names a router.
 */
export function swapTrade(log: SwapLog, transfers: TransferLog[], projectFeeBps: number) {
  const { sender, amount0, amount1, sqrtPriceX96 } = log.args;
  if (!sender || amount0 === undefined || amount1 === undefined || !sqrtPriceX96 || getAddress(sender) === HOOKIT.hook) return null;
  const feeBps = BigInt(projectFeeBps + HOOKIT_BASE_BPS - HOOKIT_CREATOR_BPS);
  const buy = amount0 < 0n;
  const tokens = buy ? amount1 : -amount1;
  const pm = UNISWAP.poolManager.toLowerCase();
  const moved = transfers.find((t) => t.transactionHash === log.transactionHash && t.args.value === tokens && (buy ? t.args.from : t.args.to)?.toLowerCase() === pm);
  return {
    side: buy ? ("buy" as const) : ("sell" as const),
    trader: (buy ? moved?.args.to : moved?.args.from) ?? sender,
    quote: buy ? (-amount0 * 10_000n) / (10_000n - feeBps) : (amount0 * (10_000n - feeBps)) / 10_000n,
    amount: tokens, sqrt: sqrtPriceX96,
  };
}

/** Addresses that hold a coin for Hookit, Uniswap or nobody, and never count as holders. */
export const protocolOwners = (launch: Launch | null): Address[] => [...Object.values(HOOKIT), ...Object.values(UNISWAP), DEAD, ...(launch ? [launch.module] : [])];
