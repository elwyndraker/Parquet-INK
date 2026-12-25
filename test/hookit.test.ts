import { test } from "node:test";
import assert from "node:assert/strict";
import { decodeFunctionData, encodeAbiParameters, encodeEventTopics, getAddress, parseAbi, zeroAddress, type Hex, type TransactionReceipt } from "viem";
import { configProblem, HOOKIT, HOOKIT_ESCROW_ABI, HOOKIT_FACTORY_ABI, claimCall, hookitBitmask, hookitConfig, launchedIn, paidIn, swapTrade } from "../lib/hookit.ts";
import { launchpadOf } from "../lib/launchpads.ts";
import { padOf } from "../lib/pads.ts";
import { UNISWAP } from "../lib/krakt.ts";

// Built by Hookit's own API (prepare-launch) on 2026-12-25: ETH pair, 2% hook tax all to the creator, anti-snipe 90% over 30 s, anti-MEV.
const FROM_HOOKIT: Hex = "0x599f8f2600000000000000000000000000000000000000000000000000000000000000200000000000000000000000000000000000000000000000000000000000000140000000000000000000000000000000000000000000000000000000000000018000000000000000000000000000000000000000000000000000000000000001c00000000000000000000000000000000000000000033b2e3c9fd0803ce80000000000000000000000000000000000000000000000000000000000000000000220000000000000000000000000000000000000000000000000000000000000003c0000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000028000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000653616d706c6500000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000004534d504c000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000035697066733a2f2f516d51553259556e3157334c695351456a5752487068555a6a725a54797255516446726634433475416b6b52535a0000000000000000000000000000000000000000000000000000000000000000000000000000000000000100000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000002710000000000000000000000000000000000000000000000000000000000000016000000000000000000000000000000000000000000000000000000000000000200000000000000000000000000000000000000000000000000000000000000001000000000000000000000000000000000000119400000013880000000f0064110000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000008000000000000000000000000000000000000000000000000000000000000000010000000000000000000000000000000000000000000000000000000000000020000000000000000000000000000000000000000000000000000000000000002f000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000600000000000000000000000000000000000000000000000000000000000000000";
const WALLET = getAddress("0xa6c8ec33f33f72c5d46a3ce190bb758b0d5cc1c2");
const OTHER = getAddress("0x2dc40e99a6685e9857929b172918fad029336939");
const TOKEN = getAddress("0x9393418869db98810bb1ac0dc74c5531f72ac848");
const TX = `0x${"11".repeat(32)}` as Hex;

test("hookit: our launch settings are byte for byte what Hookit's API builds", () => {
  const call = decodeFunctionData({ abi: HOOKIT_FACTORY_ABI, data: FROM_HOOKIT });
  assert.equal(call.functionName, "launch");
  const p = (call.args as unknown as [{ hookConfig: Hex; tickSpacing: number; totalSupply: bigint; markets: { quote: string; bps: number }[] }])[0];
  assert.equal(p.hookConfig, hookitConfig({ taxBps: 200, antiSnipe: true, antiMev: true }));
  assert.equal(p.tickSpacing, 60);
  assert.equal(p.totalSupply, 10n ** 27n);
  assert.deepEqual(p.markets, [{ quote: zeroAddress, bps: 10_000 }]);
});

test("hookit: a coin is only accepted when all its fees go to its fee wallet", () => {
  const good = { creator: WALLET, quote: zeroAddress, module: HOOKIT.hook, markets: 1, bitmask: hookitBitmask(200, true), vestPacked: 0n } as const;
  assert.equal(configProblem(good, WALLET), null);
  assert.equal(configProblem({ ...good, bitmask: hookitBitmask(0, false) }, WALLET), null);
  assert.match(configProblem(good, OTHER)!, /launched by/);
  assert.match(configProblem({ ...good, quote: OTHER }, WALLET)!, /ETH/);
  assert.match(configProblem({ ...good, markets: 2 }, WALLET)!, /ETH/);
  assert.match(configProblem({ ...good, module: OTHER }, WALLET)!, /unknown hook/);
  assert.match(configProblem({ ...good, vestPacked: 1n }, WALLET)!, /other Hookit modules/);
  for (const bit of [1n, 6n, 111n, 112n, 145n, 162n]) assert.match(configProblem({ ...good, bitmask: good.bitmask | (1n << bit) }, WALLET)!, /other Hookit modules/, `bit ${bit}`);
  // A tax that is not 100% for the creator.
  assert.match(configProblem({ ...good, bitmask: (200n << 7n) | (1n << 4n) | (5_000n << 55n) }, WALLET)!, /other Hookit modules/);
});

const log = (address: string, topics: unknown, data: Hex) => ({ address, topics, data, transactionHash: TX, logIndex: 3, blockNumber: 9n });
test("hookit: only the escrow's own ETH claims by the fee wallet count as fees", () => {
  const claimed = (address: string, account: string, currency: string) => log(address,
    encodeEventTopics({ abi: HOOKIT_ESCROW_ABI, eventName: "Claimed", args: { account: account as Hex, currency: currency as Hex } }), encodeAbiParameters([{ type: "uint256" }], [5n]));
  const receipt = { logs: [
    claimed(HOOKIT.feeEscrow, WALLET, zeroAddress), claimed(HOOKIT.feeEscrow, OTHER, zeroAddress), claimed(HOOKIT.feeEscrow, WALLET, TOKEN), claimed(OTHER, WALLET, zeroAddress),
  ] } as unknown as TransactionReceipt;
  assert.deepEqual(paidIn(receipt, TOKEN, WALLET), [{ hash: TX, logIndex: 3, blockNumber: 9n, amount: 5n }]);
  assert.equal(claimCall().to, HOOKIT.feeEscrow);
});

test("hookit: the launched coin is read only from Hookit's factory", () => {
  const launched = (address: string) => log(address,
    encodeEventTopics({ abi: HOOKIT_FACTORY_ABI, eventName: "TokenLaunched", args: { launchId: 7n, token: TOKEN, creator: WALLET } }),
    encodeAbiParameters([{ type: "bytes32" }, { type: "address" }, { type: "uint32" }, { type: "uint8" }, { type: "bytes32" }], [TX, HOOKIT.hook, 8, 1, TX]));
  assert.equal(launchedIn({ logs: [launched(OTHER)] } as unknown as TransactionReceipt), null);
  assert.equal(launchedIn({ logs: [launched(HOOKIT.factory)] } as unknown as TransactionReceipt)!.token, TOKEN);
});

// Numbers from a real 0.09 ETH buy with a 2% total fee (tx 0xc5e49c9b…, Ink).
test("hookit: a pool swap becomes the trade the trader made", () => {
  const args = { sender: HOOKIT.router, amount0: -88200000000000000n, amount1: 26794670334065964677961960n, sqrtPriceX96: 1362296809640898474266002517902338n };
  const transfers = [{ transactionHash: TX, args: { from: UNISWAP.poolManager, to: WALLET, value: args.amount1 } }];
  const swap = { transactionHash: TX, logIndex: 1, args };
  assert.deepEqual(swapTrade(swap, transfers, 160), { side: "buy", trader: WALLET, quote: 90000000000000000n, amount: args.amount1, sqrt: args.sqrtPriceX96 });
  assert.equal(swapTrade(swap, [], 160)!.trader, HOOKIT.router);
  const sell = swapTrade({ ...swap, args: { ...args, amount0: 1_000_000n, amount1: -50n } }, [{ transactionHash: TX, args: { from: OTHER, to: UNISWAP.poolManager, value: 50n } }], 160)!;
  assert.deepEqual([sell.side, sell.trader, sell.quote, sell.amount], ["sell", OTHER, 980_000n, 50n]);
  // The hook's own buys (Hookit's $HKT holder drops) are not trades.
  assert.equal(swapTrade({ ...swap, args: { ...args, sender: HOOKIT.hook } }, transfers, 160), null);
});

test("coins with no launchpad stored are Krakt's", () => {
  assert.equal(launchpadOf(undefined), "krakt");
  assert.equal(launchpadOf(null), "krakt");
  assert.notEqual(padOf("hookit"), padOf(null));
  assert.equal(padOf("krakt"), padOf(undefined));
});
