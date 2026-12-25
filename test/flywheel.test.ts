import { test } from "node:test";
import assert from "node:assert/strict";
import { decodeFunctionData, parseAbi } from "viem";
import { burnCall, priceFromSqrt } from "../lib/krakt.ts";
import { flywheelSplit, withSlippage } from "../lib/payout-math.ts";
import { isTagLine, parseProtocol, protocolLine } from "../lib/protocols.ts";
import { liveTurn } from "../lib/turns.ts";

const TOKEN = "0x00000000000000000000000000000000000000aa" as const;

test("flywheel split: platform keeps ops + protocol fee, the rest is burned, no wei lost", () => {
  const s = flywheelSplit(1_000_003n, { buyback: 1000, gas: 500, ops: 1500 });
  assert.equal(s.ops, 150_000n);
  assert.equal(s.protocol, 50_000n);
  assert.equal(s.burn, 800_003n);
  assert.equal(s.burn + s.ops + s.protocol, 1_000_003n);
});

test("flywheel split with no platform cut burns everything", () => {
  assert.deepEqual(flywheelSplit(5n * 10n ** 18n, { buyback: 0, gas: 0, ops: 0 }), { burn: 5n * 10n ** 18n, ops: 0n, protocol: 0n });
});

test("slippage floor", () => {
  assert.equal(withSlippage(10_000n, 100), 9_900n);
  assert.equal(withSlippage(0n, 100), 0n);
});

test("burn calls the token's own burn(amount)", () => {
  const c = burnCall(TOKEN, 123n);
  assert.equal(c.to, TOKEN);
  const d = decodeFunctionData({ abi: parseAbi(["function burn(uint256)"]), data: c.data });
  assert.equal(d.functionName, "burn");
  assert.deepEqual(d.args, [123n]);
});

test("price from sqrtPriceX96: ETH per coin, with ETH as currency0", () => {
  // 1 ETH buys 1,000,000 coins → sqrtPrice = sqrt(1e6) * 2^96
  const sqrt = 1000n * 2n ** 96n;
  assert.ok(Math.abs(priceFromSqrt(sqrt) - 1e-6) < 1e-12);
  assert.equal(priceFromSqrt(0n), 0);
});

test("protocol tag round-trips through the coin's description", () => {
  const line = protocolLine("flywheel", "MANGO");
  assert.equal(parseProtocol(`A fun coin\n\n${line}`), "flywheel");
  assert.ok(isTagLine(line));
  assert.ok(isTagLine("Rewards: TSLAx → NVDAx"));
  assert.ok(!isTagLine("Just a story"));
});

test("no tag, or an unknown protocol, means plain stock rewards", () => {
  assert.equal(parseProtocol("Rewards: TSLAx → NVDAx"), "rewards");
  assert.equal(parseProtocol("Protocol: Moonshot (made up)"), "rewards");
});

test("a flywheel coin has no basket, so nothing is ever on air", () => {
  assert.equal(liveTurn([], 1_000, 5_000).symbol, "");
});
