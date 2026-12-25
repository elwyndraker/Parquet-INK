import { formatEther, getAddress, keccak256, toHex, type Hex } from "viem";
import { publicClient } from "../lib/chain";
import { registerCoin, PAY_WINDOW_SEC, type LaunchData } from "../lib/coins";
import { all, logEvent, now, one, run, tx, type LaunchRow } from "../lib/db";
import { tokenBalance, transferCall } from "../lib/krakt";
import { LAUNCHPADS, launchpadOf } from "../lib/launchpads";
import { padOf } from "../lib/pads";
import { short } from "./payouts";
import { accountAt, step, launchStepId } from "./wallets";

/**
 * Paid launches. The creator paid the coin's own fee wallet (the launch charge, plus their first
 * buy if they asked for one). Here that fee wallet sends the launch (Krakt or Hookit), so it is the coin's
 * creator and its only fee receiver for good, then forwards the first-buy tokens to the creator.
 *
 *   paid → launch (one tx: launch + first buy) → register → forward tokens → done
 *
 * Every transaction is a step (sent at most once). After MAX_ATTEMPTS failures before the coin
 * exists, the payment goes back to the creator, minus the gas the attempts used.
 */
const MAX_ATTEMPTS = 5;
const RETRY_MS = 30_000;
const lastTry = new Map<number, number>();

export async function processLaunches() {
  // Unpaid launches past their window free their fee wallet.
  await tx(async () => {
    const stale = await all<{ id: number; wallet_idx: number }>("SELECT id, wallet_idx FROM launches WHERE status = 'awaiting_payment' AND created_at < ?", now() - PAY_WINDOW_SEC);
    for (const s of stale) {
      await run("UPDATE launches SET status = 'expired', updated_at = ? WHERE id = ?", now(), s.id);
      await run("UPDATE wallets SET reserved_until = NULL, launch_id = NULL WHERE idx = ? AND coin IS NULL AND launch_id = ?", s.wallet_idx, s.id);
    }
  });
  for (const l of await all<LaunchRow>("SELECT * FROM launches WHERE status IN ('paid', 'launched', 'refunding') ORDER BY id")) {
    if (Date.now() - (lastTry.get(l.id) ?? 0) < RETRY_MS) continue;
    lastTry.set(l.id, Date.now());
    await runLaunch(l).catch(async (e) => {
      const attempts = l.attempts + 1;
      await run("UPDATE launches SET attempts = ?, error = ?, updated_at = ? WHERE id = ?", attempts, short(e), now(), l.id);
      await logEvent("error", `launch #${l.id} (${JSON.parse(l.data).symbol}) failed (try ${attempts}): ${short(e)}`);
      if (l.status === "paid" && attempts >= MAX_ATTEMPTS && !(await one("SELECT 1 FROM round_steps WHERE round_id = ? AND step = 'launch' AND hash IS NOT NULL", launchStepId(l.id)))) {
        await run("UPDATE launches SET status = 'refunding', updated_at = ? WHERE id = ?", now(), l.id);
      }
    });
  }
}

async function runLaunch(l: LaunchRow) {
  const w = accountAt(l.wallet_idx);
  if (getAddress(w.address) !== getAddress(l.fee_wallet)) throw new Error("fee wallet does not match the worker phrase");
  const d: LaunchData = JSON.parse(l.data);
  const id = launchStepId(l.id);
  const pad = padOf(d.launchpad);

  if (l.status === "refunding") {
    // Send back what is left of the payment (the attempts' gas stays spent).
    await step(id, "refund", w, async () => {
      const bal = await publicClient.getBalance({ address: w.address });
      const fees = await publicClient.estimateFeesPerGas();
      const gas = 21_000n * fees.maxFeePerGas * 2n;
      const back = bal - gas;
      const paid = BigInt(l.required_wei);
      const amount = back < paid ? back : paid;
      if (amount <= 0n) return null;
      return { to: getAddress(l.creator), value: amount };
    });
    await tx(async () => {
      await run("UPDATE launches SET status = 'refunded', updated_at = ? WHERE id = ?", now(), l.id);
      await run("UPDATE wallets SET reserved_until = NULL, launch_id = NULL WHERE idx = ? AND coin IS NULL", l.wallet_idx);
    });
    await logEvent("warn", `launch #${l.id} (${d.symbol}) refunded to ${l.creator}`);
    return;
  }

  if (l.status === "paid") {
    const hash = await step(id, "launch", w, async () => {
      const blocker = await pad.launchBlocker(d.projectFeeBps);
      if (blocker) throw new Error(blocker);
      const call = await pad.launchCall({
        name: d.name, symbol: d.symbol, uri: d.metadataUri, feeWallet: w.address, projectFeeBps: d.projectFeeBps, startCapUsd: d.startCapUsd,
        firstBuyWei: BigInt(l.first_buy_wei), salt: keccak256(toHex(`parquet-ink:${l.id}:${l.pay_tx}`)),
        antiSnipe: d.antiSnipe, antiMev: d.antiMev,
      });
      return { to: call.to, data: call.data, value: call.value };
    });
    const receipt = await publicClient.getTransactionReceipt({ hash: hash as Hex });
    const launched = pad.launchedIn(receipt);
    if (!launched) throw new Error(`launch tx ${hash} created no coin`);
    const coin = await registerCoin(launched.token, hash as Hex, l, Number(receipt.blockNumber));
    if (!coin) throw new Error(`launched ${launched.token} but could not list it`);
    await run("UPDATE launches SET status = 'launched', coin = ?, error = NULL, updated_at = ? WHERE id = ?", coin.address, now(), l.id);
    await logEvent("info", `Launched ${coin.symbol} ${coin.address} on ${LAUNCHPADS[launchpadOf(d.launchpad)].name} from fee wallet ${w.address}`);
    l.status = "launched";
    l.coin = coin.address;
  }

  if (l.status === "launched") {
    const token = getAddress(l.coin!);
    // The first buy's tokens landed in the fee wallet (it sent the launch): pass them to the creator.
    if (BigInt(l.first_buy_wei) > 0n) {
      await step(id, "forward", w, async () => {
        const bal = await tokenBalance(token, w.address);
        return bal > 0n ? transferCall(token, getAddress(l.creator), bal) : null;
      });
    }
    await run("UPDATE launches SET status = 'done', updated_at = ? WHERE id = ?", now(), l.id);
    if (BigInt(l.first_buy_wei) > 0n) await logEvent("info", `${d.symbol}: first buy (${formatEther(BigInt(l.first_buy_wei))} ETH) sent to ${l.creator}`);
  }
}
