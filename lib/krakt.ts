import {
  type Address,
  type Hex,
  type StateOverride,
  type TransactionReceipt,
  encodeAbiParameters,
  encodeFunctionData,
  getAddress,
  parseAbi,
  parseAbiParameters,
  parseEventLogs,
  zeroAddress,
} from "viem";
import { getClient } from "./chain";

const WEI = 1e18;
const TOKEN_UNIT = 1e18;

// Everything that talks to Krakt (https://krakt.fun), the Ink launchpad every
// PARQUET coin launches on.
//
// A Krakt launch puts the coin's whole supply (1 billion) into one permanent
// Uniswap v4 position, paired with native ETH, and trading opens straight
// away: there is no bonding curve and nothing to graduate. Every trade pays
// Krakt's platform fee (1% at writing) and the coin's project fee (1, 2 or 3%,
// fixed at launch). The project fee goes to the coin's own fee module, which
// pays it to the payout wallets the launch named.
//
// The wallet that sends a launch becomes the coin's creator and its fee
// "manager", who may change the payout wallets 24 hours after launch. So a
// PARQUET coin is launched by its own fee wallet, named as the only
// payout wallet at 100%: nobody else can ever redirect its fees.
//
// The fee module pays a payout wallet by itself while people trade, once what
// it is owed passes a small minimum, and the wallet can claim the rest at any
// time. Both show up as PayoutPaid events, which is how the worker counts
// every wei of fee income.
//
// Addresses and ABIs: https://krakt.fun/api/v1/contracts/ink (sources verified
// on Sourcify); every address is checked on-chain by scripts/smoke.ts.

export const KRAKT = {
  factory: getAddress("0x257de621cfd0cd49abe03005200a61e788e314f5"),
  registry: getAddress("0xb88700a8b6e4daf4a062eeb78ae222fb03187b2f"),
  market: getAddress("0xe2bcde55174c5029b88a226743b396ca7cf92f4d"),
  hook: getAddress("0xdbb6eae350374ab9c6b5fc65f00b8f3532cd60cc"),
  router: getAddress("0xb68a4ba9c58656e7d442309eb24ae471cb4607f7"),
  liquidity: getAddress("0xca5d923beaa5396e8802a37e9607b3fa6de54b0a"),
  feeVault: getAddress("0x95f8227c06157cc136b573f3827e6b340ee1dd77"),
  quoter: getAddress("0x1d94b1d3d92885aa643f1f9100b69ccecd845d84"),
  curves: getAddress("0x4c60bf95e2badfc1dab9edd8ef7d2438c5aa193b"),
  lock: getAddress("0x50e8de4ebaac1b86faf3318f123b59087c904944"),
  rewards: getAddress("0x7d9e2673adffac7553c9ff5c0fb164c50e610d79"),
} as const;

/** Uniswap v4 on Ink, where every Krakt coin trades. */
export const UNISWAP = {
  poolManager: getAddress("0x360e68faccca8ca495c1b759fd9eee466db9fb32"),
  stateView: getAddress("0x76fd297e2d437cd7f76d50f01afe6160f86e9990"),
} as const;

/** Krakt's standard token type and its Uniswap v4 adapter, as krakt.fun launches with them. */
export const TYPE_ID: Hex = "0x72da6bfc1a83faef7cccde0ed449e023dc7b25f0ed855505a6a331fa6870fc67";
export const ADAPTER_ID: Hex = "0xbaaa2211f990beb3d9f8c3f30d4a90fd64c8e4f27573ac384e734186365ee973";

/** Native ETH, as Krakt and v4 write it. Every PARQUET coin pairs with it. */
export const ETH = zeroAddress;
const DEAD = getAddress("0x000000000000000000000000000000000000dEaD");

/** Project fees a launcher may pick, in basis points of every trade. 0 is left out: it would leave nothing to pay holders. */
export const PROJECT_FEE_OPTIONS = [100, 200, 300] as const;
export const isProjectFee = (bps: number): bps is (typeof PROJECT_FEE_OPTIONS)[number] => (PROJECT_FEE_OPTIONS as readonly number[]).includes(bps);

/** Starting market cap a launcher may pick, in USD. Krakt's own limits. */
export const MIN_START_CAP_USD = 2_000;
export const MAX_START_CAP_USD = 50_000;
export const DEFAULT_START_CAP_USD = 3_000;

const TOKEN_CONFIG = "(string name, string symbol, string metadataURI)";
const LAUNCH_CONFIG =
  "(address quote, uint16 projectFeeBps, bytes32 typeId, bytes32 adapterId, uint256 startingMarketCapUsd, bytes targetPin, bytes moduleConfig, uint32 lockDuration, uint32 vestDuration, bytes quotePrice, bytes32 salt)";
const MARKET =
  "(address token, uint64 launchTimestamp, uint16 protocolFeeBps, address quote, uint16 projectFeeBps, uint64 launchBlock, address adapter, uint96 startingMarketCapUsd, address creator, address module, bytes32 marketId, bytes32 typeId, uint256 startCap)";
const QUOTE =
  "(uint256 amountOut, uint256 amountInUsed, uint256 platformFee, uint256 projectFee, uint160 sqrtPriceBefore, uint160 sqrtPriceAfter, uint256 priceMoveBps, bool complete)";

export const FACTORY_ABI = parseAbi([
  `function launch(${TOKEN_CONFIG} tokenConfig, ${LAUNCH_CONFIG} config) returns (address token, bytes32 marketId)`,
  "function launchesPaused() view returns (bool)",
  "function platformFeeBps() view returns (uint16)",
  "event Launch(address indexed token, address indexed creator, bytes32 indexed marketId, string name, string symbol, string metadataURI, address quote, address adapter, address module, bytes32 typeId, uint16 protocolFeeBps, uint16 projectFeeBps, uint256 startingMarketCapUsd, uint256 startCap, uint160 initialSqrtPriceX96)",
]);

const ROUTER_ABI = parseAbi([
  `function launchAndBuy(${TOKEN_CONFIG} tokenConfig, ${LAUNCH_CONFIG} config, uint256 amountIn, uint256 minTokensOut, uint256 deadline, address referrer) payable returns (address token, uint256 quoteSpent, uint256 tokensOut)`,
  "function buyExactInput(address token, uint256 amountIn, uint256 minTokensOut, address recipient, uint256 deadline, address referrer) payable returns (uint256 quoteSpent, uint256 tokensOut)",
  "event LaunchAndBuy(address indexed token, address indexed creator, uint256 quoteSpent, uint256 tokensOut)",
]);

const REGISTRY_ABI = parseAbi([
  "function tokenTypes(bytes32 typeId) view returns (address moduleImplementation, uint16 protocolFeeBps, uint8 projectFeeMask, uint8 tokenKind, bool ownerOnly, bool enabled, address tokenDeployer)",
  "function adapters(bytes32 adapterId) view returns (address)",
  "function quoteAllowed(address quote) view returns (bool)",
]);

const CURVES_ABI = parseAbi(["function startCapForLaunch(uint256 startingMarketCapUsd, address quote) view returns (uint256 startCap, uint256 usd)"]);

export const MARKET_ABI = parseAbi([
  `function market(address token) view returns (${MARKET})`,
  "event PayoutPaid(address indexed token, address indexed recipient, address indexed to, uint256 amount)",
]);

const MODULE_ABI = parseAbi([
  "function claimAll(address to) returns (uint256 quotePaid)",
  "function payoutOwed(address account) view returns (uint256)",
  "function payoutShare(address account) view returns (uint16)",
  "function laneConfig() view returns (uint16 payoutBps, uint16 rewardBps, bool hasRewardToken, uint8 creatorTarget)",
  "function manager() view returns (address)",
  "function recipientCount() view returns (uint256)",
  "function recipientAt(uint256 index) view returns (address)",
  "function social() view returns (bytes32 identityHash, uint64 claimDeadline, uint48 retryAfter, address payoutAccount, uint256 verificationNonce)",
]);

const FEE_VAULT_ABI = parseAbi(["function projectOwed(address token) view returns (uint256)"]);
const QUOTER_ABI = parseAbi([`function quoteBuy(address token, uint256 amountIn) view returns (${QUOTE} result)`]);

export const HOOK_ABI = parseAbi([
  "event Buy(address indexed token, address indexed trader, address indexed referrer, bytes32 marketId, uint256 quoteIn, uint256 tokensOut, uint256 platformFee, uint256 projectFee, uint160 sqrtPriceX96)",
  "event Sell(address indexed token, address indexed trader, address indexed referrer, bytes32 marketId, uint256 tokensIn, uint256 quoteOut, uint256 platformFee, uint256 projectFee, uint160 sqrtPriceX96)",
]);

const STATE_VIEW_ABI = parseAbi(["function getSlot0(bytes32 poolId) view returns (uint160 sqrtPriceX96, int24 tick, uint24 protocolFee, uint24 lpFee)"]);

export const ERC20_ABI = parseAbi([
  "function balanceOf(address) view returns (uint256)",
  "function allowance(address owner, address spender) view returns (uint256)",
  "function approve(address spender, uint256 amount) returns (bool)",
  "function transfer(address to, uint256 amount) returns (bool)",
  "event Transfer(address indexed from, address indexed to, uint256 value)",
]);

const DISPERSE_ABI = parseAbi(["function disperseToken(address token, address[] to, uint256[] amounts)"]);

/** A contract call to sign: target, calldata and ETH attached. */
export type Call = { to: Address; data: Hex; value?: bigint };

const BPS = 10_000n;
const DEADLINE_SECONDS = 300n;
const deadline = () => BigInt(Math.floor(Date.now() / 1000)) + DEADLINE_SECONDS;
const minOut = (quoted: bigint, slippagePct: number) => (quoted * BigInt(Math.floor((100 - slippagePct) * 100))) / BPS;

// ---------------------------------------------------------------- launching

/** Krakt's own fee on every trade, in basis points (on top of the coin's project fee). */
export function platformFeeBps(): Promise<number> {
  return getClient().readContract({ address: KRAKT.factory, abi: FACTORY_ABI, functionName: "platformFeeBps" });
}

/** Why Krakt would refuse a PARQUET launch with `projectFeeBps` right now, or null when it is open. */
export async function launchBlocker(projectFeeBps?: number): Promise<string | null> {
  const client = getClient();
  const [paused, type, adapter, ethAllowed] = await Promise.all([
    client.readContract({ address: KRAKT.factory, abi: FACTORY_ABI, functionName: "launchesPaused" }),
    client.readContract({ address: KRAKT.registry, abi: REGISTRY_ABI, functionName: "tokenTypes", args: [TYPE_ID] }),
    client.readContract({ address: KRAKT.registry, abi: REGISTRY_ABI, functionName: "adapters", args: [ADAPTER_ID] }),
    client.readContract({ address: KRAKT.registry, abi: REGISTRY_ABI, functionName: "quoteAllowed", args: [ETH] }),
  ]);
  const [moduleImplementation, , projectFeeMask, , ownerOnly, enabled] = type;
  if (paused) return "Krakt has paused launches";
  if (!enabled || ownerOnly || moduleImplementation === zeroAddress) return "Krakt has closed its standard launch type";
  if (getAddress(adapter) !== KRAKT.liquidity) return "Krakt moved its Uniswap v4 adapter; PARQUET needs an update";
  if (!ethAllowed) return "Krakt no longer accepts ETH launches";
  const fees = projectFeeBps === undefined ? PROJECT_FEE_OPTIONS : [projectFeeBps];
  for (const fee of fees) {
    if ((projectFeeMask & (1 << (fee / 100))) === 0) return `Krakt no longer allows a ${fee / 100}% project fee`;
  }
  return null;
}

export type LaunchParams = {
  name: string;
  symbol: string;
  /** The coin's metadata JSON on IPFS (name, symbol, description, image, socials). */
  uri: string;
  /** The coin's fee wallet: it sends the launch and is the only payout wallet. */
  feeWallet: Address;
  /** The coin's project fee, from PROJECT_FEE_OPTIONS. */
  projectFeeBps: number;
  /** Starting market cap in USD, MIN_START_CAP_USD to MAX_START_CAP_USD. */
  startCapUsd: number;
  /** Optional first buy, in wei, made in the launch transaction itself. Its tokens go to the fee wallet. */
  firstBuyWei: bigint;
  salt: Hex;
  /** For read-only checks (scripts/smoke.ts): balances to pretend the fee wallet has while the first buy is simulated. */
  stateOverride?: StateOverride;
};

/** The fee module's settings: 100% of the project fee to the fee wallet alone, nothing to Krakt's holder rewards. */
function moduleConfig(feeWallet: Address): Hex {
  return encodeAbiParameters(
    parseAbiParameters("(uint16 payoutBps, uint16 rewardBps, bytes32 identityHash, address[] recipients, uint16[] shares)"),
    [{ payoutBps: 10_000, rewardBps: 0, identityHash: `0x${"0".repeat(64)}`, recipients: [feeWallet], shares: [10_000] }],
  );
}

/**
 * The launch the coin's fee wallet sends. The opening price is the starting
 * market cap converted to ETH by Krakt's own valuation, passed as a fixed
 * amount (as krakt.fun does), so it cannot move between signing and landing.
 * With a first buy it goes through Krakt's router, which buys in the same
 * transaction for the sender; the buy is simulated first and accepts at most
 * 1% fewer tokens than that.
 */
export async function launchCall(p: LaunchParams): Promise<Call> {
  const client = getClient();
  const usd = BigInt(p.startCapUsd) * 10n ** 18n;
  const [startCap] = await client.readContract({ address: KRAKT.curves, abi: CURVES_ABI, functionName: "startCapForLaunch", args: [usd, ETH] });
  const tokenConfig = { name: p.name, symbol: p.symbol, metadataURI: p.uri };
  const config = {
    quote: ETH,
    projectFeeBps: p.projectFeeBps,
    typeId: TYPE_ID,
    adapterId: ADAPTER_ID,
    startingMarketCapUsd: usd,
    targetPin: "0x" as Hex,
    moduleConfig: moduleConfig(p.feeWallet),
    lockDuration: 0,
    vestDuration: 0,
    quotePrice: encodeAbiParameters(parseAbiParameters("uint256"), [startCap]),
    salt: p.salt,
  };
  if (p.firstBuyWei === 0n) {
    return { to: KRAKT.factory, data: encodeFunctionData({ abi: FACTORY_ABI, functionName: "launch", args: [tokenConfig, config] }) };
  }
  const { result } = await client.simulateContract({
    account: p.feeWallet,
    address: KRAKT.router,
    abi: ROUTER_ABI,
    functionName: "launchAndBuy",
    args: [tokenConfig, config, p.firstBuyWei, 0n, deadline(), zeroAddress],
    value: p.firstBuyWei,
    stateOverride: p.stateOverride,
  });
  const tokensOut = result[2];
  if (tokensOut === 0n) throw new Error("the first buy would get no tokens");
  return {
    to: KRAKT.router,
    value: p.firstBuyWei,
    data: encodeFunctionData({
      abi: ROUTER_ABI,
      functionName: "launchAndBuy",
      args: [tokenConfig, config, p.firstBuyWei, (tokensOut * 99n) / 100n, deadline(), zeroAddress],
    }),
  };
}

export type Launched = {
  token: Address;
  creator: Address;
  marketId: Hex;
  module: Address;
  projectFeeBps: number;
  /** Tokens the launch's first buy sent the creator (0 without one). */
  tokensBought: bigint;
};

/** The coin a Krakt launch transaction created, from its Launch event, and what its first buy got. */
export function launchedIn(receipt: TransactionReceipt): Launched | null {
  const [event] = parseEventLogs({ abi: FACTORY_ABI, eventName: "Launch", logs: receipt.logs }).filter((e) => getAddress(e.address) === KRAKT.factory);
  if (!event) return null;
  const token = getAddress(event.args.token);
  const bought = parseEventLogs({ abi: ROUTER_ABI, eventName: "LaunchAndBuy", logs: receipt.logs }).filter(
    (e) => getAddress(e.address) === KRAKT.router && getAddress(e.args.token) === token,
  );
  return {
    token,
    creator: getAddress(event.args.creator),
    marketId: event.args.marketId,
    module: getAddress(event.args.module),
    projectFeeBps: event.args.projectFeeBps,
    tokensBought: bought.reduce((sum, e) => sum + e.args.tokensOut, 0n),
  };
}

// ---------------------------------------------------------------- coin state

export type Launch = {
  token: Address;
  creator: Address;
  quote: Address;
  /** The coin's fee module: pays its project fee to its payout wallets. */
  module: Address;
  /** The coin's Uniswap v4 pool id. */
  marketId: Hex;
  projectFeeBps: number;
  protocolFeeBps: number;
  launchBlock: number;
  /** Hookit only: the coin's launch number, which its router needs. */
  launchpadId?: string;
};

/** Krakt's record of `token`, or null if Krakt did not launch it. */
export async function readLaunch(token: Address): Promise<Launch | null> {
  const m = await getClient().readContract({ address: KRAKT.market, abi: MARKET_ABI, functionName: "market", args: [token] });
  if (m.token === zeroAddress || getAddress(m.token) !== getAddress(token)) return null;
  return {
    token: getAddress(m.token),
    creator: getAddress(m.creator),
    quote: getAddress(m.quote),
    module: getAddress(m.module),
    marketId: m.marketId,
    projectFeeBps: m.projectFeeBps,
    protocolFeeBps: m.protocolFeeBps,
    launchBlock: Number(m.launchBlock),
  };
}

/**
 * Why the coin's project fee does not all go to `feeWallet` for good, or null
 * when it does: launched by `feeWallet` (so it is the manager, if anyone is),
 * paired with ETH, a project fee, and `feeWallet` the only payout wallet with
 * the whole fee.
 */
export async function payoutProblem(launch: Launch, feeWallet: Address): Promise<string | null> {
  if (launch.creator !== feeWallet) return `it was launched by ${launch.creator}, not its fee wallet ${feeWallet}`;
  if (launch.quote !== ETH) return "it is not paired with ETH";
  if (launch.module === zeroAddress || launch.projectFeeBps === 0) return "it has no project fee";
  const client = getClient();
  const [lane, manager, count, social] = await Promise.all([
    client.readContract({ address: launch.module, abi: MODULE_ABI, functionName: "laneConfig" }),
    client.readContract({ address: launch.module, abi: MODULE_ABI, functionName: "manager" }),
    client.readContract({ address: launch.module, abi: MODULE_ABI, functionName: "recipientCount" }),
    client.readContract({ address: launch.module, abi: MODULE_ABI, functionName: "social" }),
  ]);
  const [payoutBps, , , creatorTarget] = lane;
  if (payoutBps !== 10_000 || creatorTarget !== 0) return `only ${payoutBps / 100}% of its project fee goes to payout wallets`;
  if (social[0] !== `0x${"0".repeat(64)}`) return "its fee goes to a social account";
  if (count !== 1n) return `it has ${count} payout wallets`;
  const recipient = getAddress(await client.readContract({ address: launch.module, abi: MODULE_ABI, functionName: "recipientAt", args: [0n] }));
  if (recipient !== feeWallet) return `its fee goes to ${recipient}`;
  if (manager !== zeroAddress && getAddress(manager) !== feeWallet) return `its fee manager is ${manager}`;
  return null;
}

export type CoinState = {
  exists: boolean;
  /** Always true on Krakt: a coin trades in its Uniswap v4 pool from its first block. */
  graduated: boolean;
  launch: Launch | null;
  /** The coin's Uniswap v4 pool id. */
  pool: string | null;
  /** ETH per whole token. */
  priceEth: number;
};

/** ETH per whole token at a v4 sqrt price. ETH (address 0) always sorts first, so the price is coins per ETH. */
export function priceFromSqrt(sqrtPriceX96: bigint): number {
  const coinsPerEth = (Number(sqrtPriceX96) / 2 ** 96) ** 2;
  return coinsPerEth > 0 ? 1 / coinsPerEth : 0;
}

export async function fetchCoinState(token: Address): Promise<CoinState> {
  const launch = await readLaunch(token);
  if (!launch) return { exists: false, graduated: false, launch: null, pool: null, priceEth: 0 };
  const [sqrtPriceX96] = await getClient().readContract({ address: UNISWAP.stateView, abi: STATE_VIEW_ABI, functionName: "getSlot0", args: [launch.marketId] });
  return { exists: true, graduated: true, launch, pool: launch.marketId, priceEth: priceFromSqrt(sqrtPriceX96) };
}

// ---------------------------------------------------------------- project fees

/**
 * Project fees the coin has earned that have not reached `feeWallet` yet:
 * credited to it in the fee module, plus fees Krakt's fee vault still holds
 * for the module (all of it the fee wallet's, at a 100% payout). The module
 * leaves 1 wei credited after each automatic payment; that is not counted.
 */
export async function unclaimedFees(launch: Launch, feeWallet: Address): Promise<bigint> {
  const client = getClient();
  const [owed, vault] = await Promise.all([
    client.readContract({ address: launch.module, abi: MODULE_ABI, functionName: "payoutOwed", args: [feeWallet] }),
    client.readContract({ address: KRAKT.feeVault, abi: FEE_VAULT_ABI, functionName: "projectOwed", args: [launch.token] }),
  ]);
  return (owed > 1n ? owed - 1n : 0n) + vault;
}

/** Pays the calling wallet everything the fee module owes it, as ETH, after collecting what the fee vault holds. */
export function claimCall(launch: Launch, feeWallet: Address): Call {
  return { to: launch.module, data: encodeFunctionData({ abi: MODULE_ABI, functionName: "claimAll", args: [feeWallet] }) };
}

export type Payout = { hash: string; logIndex: number; blockNumber: bigint; amount: bigint };

/** Project fees the coin's module paid `feeWallet` in a landed transaction (its claim, or an automatic payment). */
export function paidIn(receipt: TransactionReceipt, token: Address, feeWallet: Address): Payout[] {
  return parseEventLogs({ abi: MARKET_ABI, eventName: "PayoutPaid", logs: receipt.logs })
    .filter((e) => getAddress(e.address) === KRAKT.market && getAddress(e.args.token) === token && getAddress(e.args.to) === feeWallet)
    .map((e) => ({ hash: e.transactionHash, logIndex: e.logIndex, blockNumber: e.blockNumber, amount: e.args.amount }));
}

/** Every payout of `token`'s project fee to `feeWallet` in blocks `fromBlock` to `toBlock`. */
export async function payoutsBetween(token: Address, feeWallet: Address, fromBlock: bigint, toBlock: bigint): Promise<Payout[]> {
  const logs = await getClient().getContractEvents({
    address: KRAKT.market,
    abi: MARKET_ABI,
    eventName: "PayoutPaid",
    args: { token, to: feeWallet },
    fromBlock,
    toBlock,
    strict: true,
  });
  return logs.map((e) => ({ hash: e.transactionHash, logIndex: e.logIndex, blockNumber: e.blockNumber, amount: e.args.amount }));
}

// ---------------------------------------------------------------- buying back

/**
 * Buys `wei` worth of the coin in its Krakt pool for `recipient`, who also
 * pays. Accepts at most `slippagePct` less than quoted. Null when the pool
 * cannot fill the whole amount.
 */
export async function buyCall(p: { launch: Launch; recipient: Address; wei: bigint; slippagePct: number }): Promise<(Call & { quoted: bigint }) | null> {
  const q = await getClient().readContract({ address: KRAKT.quoter, abi: QUOTER_ABI, functionName: "quoteBuy", args: [p.launch.token, p.wei] });
  if (!q.complete || q.amountOut === 0n || q.amountInUsed !== p.wei) return null;
  return {
    to: KRAKT.router,
    value: p.wei,
    data: encodeFunctionData({
      abi: ROUTER_ABI,
      functionName: "buyExactInput",
      args: [p.launch.token, p.wei, minOut(q.amountOut, p.slippagePct), p.recipient, deadline(), zeroAddress],
    }),
    quoted: q.amountOut,
  };
}

// ---------------------------------------------------------------- tokens and airdrops

export function tokenBalance(token: Address, owner: Address): Promise<bigint> {
  return getClient().readContract({ address: token, abi: ERC20_ABI, functionName: "balanceOf", args: [owner] });
}

export function allowanceOf(token: Address, owner: Address, spender: Address): Promise<bigint> {
  return getClient().readContract({ address: token, abi: ERC20_ABI, functionName: "allowance", args: [owner, spender] });
}

export function approveCall(token: Address, spender: Address, amount: bigint): Call {
  return { to: token, data: encodeFunctionData({ abi: ERC20_ABI, functionName: "approve", args: [spender, amount] }) };
}

export function transferCall(token: Address, to: Address, amount: bigint): Call {
  return { to: token, data: encodeFunctionData({ abi: ERC20_ABI, functionName: "transfer", args: [to, amount] }) };
}

/** The batch sender the airdrops use (contracts/Disperse.sol), from DISPERSE_ADDRESS. */
/**
 * The standard CREATE2 deployer (github.com/Arachnid/deterministic-deployment-proxy),
 * present at this address on Ink and most EVM chains. Disperse is deployed
 * through it with salt 0, so its address depends only on its bytecode and is the
 * same on every chain it is deployed to (scripts/deploy-disperse.ts).
 */
export const CREATE2_DEPLOYER: Address = "0x4e59b44847b379578588920cA78FbF26c0B4956C";
export const DISPERSE_SALT: Hex = "0x0000000000000000000000000000000000000000000000000000000000000000";
/** contracts/build/Disperse.json deployed through CREATE2_DEPLOYER with DISPERSE_SALT. */
export const DISPERSE_DEFAULT: Address = "0x6EffB23e6C2663586bBb1C326974f3D728dCf681";

/** The batch sender: DISPERSE_ADDRESS if set, otherwise the shared CREATE2 address. */
export function disperseAddress(): Address {
  const raw = process.env.DISPERSE_ADDRESS?.trim();
  return raw ? getAddress(raw) : DISPERSE_DEFAULT;
}

/** One transaction that sends the caller's `token` to many wallets. */
export function disperseCall(token: Address, to: Address[], amounts: bigint[]): Call {
  return { to: disperseAddress(), data: encodeFunctionData({ abi: DISPERSE_ABI, functionName: "disperseToken", args: [token, to, amounts] }) };
}

/** Addresses that hold a coin for Krakt, Uniswap or nobody, and never count as holders. */
export function protocolOwners(launch: Launch | null): Address[] {
  const owners: Address[] = [...Object.values(KRAKT), UNISWAP.poolManager, DEAD, zeroAddress];
  if (launch) owners.push(launch.module);
  owners.push(disperseAddress());
  return owners;
}

/** Display helper: wei to ETH as a number. */
export const toEth = (wei: bigint) => Number(wei) / WEI;
/** Display helper: raw token amount to whole tokens. */
export const toTokens = (raw: bigint) => Number(raw) / TOKEN_UNIT;

// ---------------------------------------------------------------- burning (the Flywheel protocol)

const BURN_ABI = parseAbi(["function burn(uint256 value)"]);

/** Krakt tokens have a real burn: it lowers totalSupply. */
export function burnCall(token: Address, amount: bigint): Call {
  return { to: token, data: encodeFunctionData({ abi: BURN_ABI, functionName: "burn", args: [amount] }) };
}
