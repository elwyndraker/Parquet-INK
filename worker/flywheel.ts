import { formatEther, formatUnits, getAddress } from "viem";
import { all, logEvent, now, one, run, tx, type CoinRow } from "../lib/db";
import { burnCall, tokenBalance } from "../lib/krakt";
import { padOf } from "../lib/pads";
import { flywheelSplit } from "../lib/payout-math";
import { weiUsd } from "../lib/prices";
import { rules } from "../lib/settings";
import { nextSnapshotAt } from "../lib/turns";
import { collect, launchOf, short } from "./payouts";
import { accountAt, ensureGas, step, systemAccount } from "./wallets";

/**
 * The Flywheel protocol. A Flywheel coin's fees reach its fee wallet in ETH like any coin. On the
 * coin's random snapshot clock, if the pot is big enough, a burn starts:
 *
 *   split → Operations + Protocol-fee shares go out, the rest is the burn budget
 *   buy   → the budget buys the coin in its own pool (Uniswap v4 on Ink)
 *   burn  → exactly the tokens just bought are burned with the token's own burn()
 *
 * Each on-chain step runs at most once (round_steps, keyed by -burn.id so burns never collide
 * with reward rounds), so a crash or restart resumes where it stopped instead of double-spending.
 */

export type BurnRow = {
  id: number; coin: string; status: string; pot: string; eth_in: string; ops: string; protocol_fee: string;
  tokens_pre: string | null; tokens: string | null; usd: number | null; error: string | null; created_at: number;
};

const stepId = (b: BurnRow) => -b.id;
const stepDone = async (b: BurnRow, name: string) => (await one<{ status: string }>("SELECT status FROM round_steps WHERE round_id = ? AND step = ?", stepId(b), name))?.status === "done";
const unlessDone = async (b: BurnRow, name: string, amount: bigint) => ((await stepDone(b, name)) ? 0n : amount);

export function openBurns(): Promise<BurnRow[]> {
  return all<BurnRow>("SELECT * FROM burns WHERE status NOT IN ('done', 'failed') ORDER BY id");
}

/** Called at the coin's snapshot time instead of a reward snapshot. */
export async function flywheelSnapshot(c: CoinRow, prices: Map<string, number>) {
  const t = now();
  await collect(c, prices, true).catch((e) => logEvent("warn", `${c.symbol}: claim before buyback failed: ${short(e)}`));
  const R = rules();
  await run("UPDATE coins SET next_snapshot_at = ? WHERE address = ?", nextSnapshotAt(t, Math.random, R), c.address);
  const pot = BigInt((await one<{ pot: string }>("SELECT pot FROM coins WHERE address = ?", c.address))!.pot);
  const potUsd = weiUsd(prices, pot);
  if (pot === 0n || potUsd < R.flywheelMinUsd) return;

  const s = flywheelSplit(pot, R.splitBps);
  await tx(async () => {
    await run(`INSERT INTO burns (coin, status, pot, eth_in, ops, protocol_fee, created_at, updated_at) VALUES (?, 'split', ?, ?, ?, ?, ?, ?)`,
      c.address, pot, s.burn, s.ops, s.protocol, t, t);
    await run("UPDATE coins SET pot = '0' WHERE address = ?", c.address);
  });
  await logEvent("info", `${c.symbol}: flywheel, pot $${potUsd.toFixed(2)}, buying back with ${formatEther(s.burn)} ETH`);
}

export async function executeBurn(b: BurnRow, prices: Map<string, number>) {
  const c = (await one<CoinRow>("SELECT * FROM coins WHERE address = ?", b.coin))!;
  const w = accountAt(c.fee_wallet_idx);
  const token = getAddress(c.address);
  const ethIn = BigInt(b.eth_in);
  const set = (status: string, extra = "", ...params: unknown[]) => run(`UPDATE burns SET status = ?, updated_at = ?${extra} WHERE id = ?`, status, now(), ...params, b.id);
  const balance = () => tokenBalance(token, w.address);

  if (b.status === "split") {
    // Everything this burn still owes, plus the pot that has built up since, stays untouched by top-ups.
    await ensureGas(w.address, (await unlessDone(b, "buy", ethIn)) + (await unlessDone(b, "ops", BigInt(b.ops))) + (await unlessDone(b, "protocol", BigInt(b.protocol_fee))) + BigInt(c.pot));
    await step(stepId(b), "ops", w, async () => (BigInt(b.ops) > 0n ? { to: systemAccount("Ops").address, value: BigInt(b.ops) } : null));
    await step(stepId(b), "protocol", w, async () => (BigInt(b.protocol_fee) > 0n ? { to: systemAccount("Protocol").address, value: BigInt(b.protocol_fee) } : null));
    await set("buy");
    b.status = "buy";
  }

  // Already bought (a replay after a restart): go straight to burning what was recorded.
  if (b.status === "buy" && b.tokens !== null) b.status = "burn";

  if (b.status === "buy") {
    if (b.tokens_pre === null) {
      // Measure before buying: only what this burn buys gets burned, never other tokens in the wallet.
      b.tokens_pre = (await balance()).toString();
      await run("UPDATE burns SET tokens_pre = ? WHERE id = ?", b.tokens_pre, b.id);
    }
    await ensureGas(w.address, (await unlessDone(b, "buy", ethIn)) + BigInt(c.pot));
    await step(stepId(b), "buy", w, async () => {
      const call = await padOf(c.launchpad).buyCall({ launch: launchOf(c), recipient: w.address, wei: ethIn, slippagePct: rules().slippageBps / 100 });
      if (!call) throw new Error("the pool can't fill this buyback right now");
      return { to: call.to, data: call.data, value: call.value };
    });
    const got = (await balance()) - BigInt(b.tokens_pre);
    if (got <= 0n) throw new Error("buyback went through but no tokens arrived");
    await set("burn", ", tokens = ?", got);
    b.tokens = got.toString();
    b.status = "burn";
  }

  if (b.status === "burn") {
    const tokens = BigInt(b.tokens!);
    await ensureGas(w.address, BigInt(c.pot));
    await step(stepId(b), "burn", w, async () => burnCall(token, tokens));
    const usd = weiUsd(prices, ethIn);
    await tx(async () => {
      // Count each burn once, even if this stage is replayed. `usd` is only ever written here.
      if ((await one<{ usd: number | null }>("SELECT usd FROM burns WHERE id = ?", b.id))!.usd !== null) { await set("done"); return; }
      const cur = (await one<{ burned: string; burn_eth: string }>("SELECT burned, burn_eth FROM coins WHERE address = ?", c.address))!;
      await run("UPDATE coins SET burned = ?, burn_eth = ? WHERE address = ?", BigInt(cur.burned) + tokens, BigInt(cur.burn_eth) + ethIn, c.address);
      await set("done", ", usd = ?", usd);
      await logEvent("info", `${c.symbol}: burned ${formatUnits(tokens, 18)} ${c.symbol} (bought with ${formatEther(ethIn)} ETH, $${usd.toFixed(2)})`);
    });
  }
}
