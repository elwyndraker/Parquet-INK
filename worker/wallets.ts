import { readFileSync } from "node:fs";
import { formatEther, keccak256, TransactionNotFoundError, TransactionReceiptNotFoundError, WaitForTransactionReceiptTimeoutError, type Address, type Hex, type HDAccount } from "viem";
import { mnemonicToAccount } from "viem/accounts";
import { CHAIN_ID } from "../lib/config";
import { publicClient } from "../lib/chain";
import { FEE_WALLET_COUNT, FEE_WALLET_START, systemIndex, type SystemWalletName } from "../lib/wallet-layout";
import { all, one, run } from "../lib/db";
import { rules } from "../lib/settings";

/** Only the worker reads the phrase. The web server never does. */
function phrase(): string {
  if (process.env.WORKER_MNEMONIC) return process.env.WORKER_MNEMONIC.trim();
  const file = process.env.WORKER_MNEMONIC_FILE || ".secrets/worker.mnemonic";
  try {
    return readFileSync(file, "utf8").trim();
  } catch {
    throw new Error(`No worker phrase: set WORKER_MNEMONIC (on Railway: a service variable) or put it in ${file}.`);
  }
}

const accounts = new Map<number, HDAccount>();
export function accountAt(index: number): HDAccount {
  let a = accounts.get(index);
  if (!a) {
    a = mnemonicToAccount(phrase(), { addressIndex: index });
    accounts.set(index, a);
  }
  return a;
}
export const systemAccount = (name: SystemWalletName) => accountAt(systemIndex(name));

/** Make sure every fee wallet exists in the wallets table (addresses only). */
export async function syncFeeWallets() {
  for (let i = 0; i < FEE_WALLET_COUNT; i++) {
    const idx = FEE_WALLET_START + i;
    await run("INSERT INTO wallets (idx, address) VALUES (?, ?) ON CONFLICT (idx) DO NOTHING", idx, accountAt(idx).address.toLowerCase());
  }
}

/** Next nonce per wallet, trusted briefly: the RPC can lag behind a transaction we just sent. */
const nonces = new Map<string, { next: number; at: number }>();
const NONCE_MS = 60_000;
const queues = new Map<string, Promise<unknown>>();

/** One queue per wallet so nonces never collide. */
function serialize<T>(addr: string, fn: () => Promise<T>): Promise<T> {
  const prev = queues.get(addr) ?? Promise.resolve();
  const next = prev.catch(() => {}).then(fn);
  queues.set(addr, next);
  return next;
}

export type TxRequest = { to: Address; data?: Hex; value?: bigint };

/**
 * Sign and broadcast on Ink; returns the hash once the tx is mined successfully. Throws on revert.
 * onSigned gets the hash BEFORE the transaction is broadcast, so there is no moment where it could
 * be on the network without being on record.
 */
export async function send(account: HDAccount, req: TxRequest, opts: { nonce?: number; onSigned?: (hash: Hex, nonce: number) => void | Promise<void> } = {}): Promise<Hex> {
  const addr = account.address.toLowerCase();
  const hash = await serialize(addr, async () => {
    let nonce = opts.nonce;
    if (nonce === undefined) {
      const chainNonce = await publicClient.getTransactionCount({ address: account.address, blockTag: "pending" });
      const mine = nonces.get(addr);
      nonce = mine && Date.now() - mine.at < NONCE_MS ? Math.max(chainNonce, mine.next) : chainNonce;
    }
    const gas = await publicClient.estimateGas({ account: account.address, to: req.to, data: req.data, value: req.value ?? 0n });
    const fees = await publicClient.estimateFeesPerGas();
    const raw = await account.signTransaction({
      chainId: CHAIN_ID, type: "eip1559", to: req.to, data: req.data, value: req.value ?? 0n, nonce,
      gas: (gas * 125n) / 100n, maxFeePerGas: (fees.maxFeePerGas * 150n) / 100n, maxPriorityFeePerGas: fees.maxPriorityFeePerGas,
    });
    const h = keccak256(raw);
    await opts.onSigned?.(h, nonce);
    await publicClient.sendRawTransaction({ serializedTransaction: raw });
    nonces.set(addr, { next: nonce + 1, at: Date.now() });
    return h;
  });
  const receipt = await publicClient.waitForTransactionReceipt({ hash, timeout: 120_000 });
  if (receipt.status !== "success") throw new Error(`tx reverted: ${hash}`);
  return hash;
}

/** What to do about a recorded transaction that has no receipt. Pure, so it is unit-tested directly. */
export function unminedVerdict(p: { known: boolean; walletNonce: number; nonce: number }): "wait" | "reuse-nonce" | "resend" {
  if (p.known) return "wait"; // still pending: it can land any moment
  // Never landed and its nonce is still free: only the same nonce is safe, because at most one of the two can land.
  if (p.walletNonce <= p.nonce) return "reuse-nonce";
  return "resend"; // another transaction used its nonce, so it can never land
}

export type Settled = { done: true; hash: Hex | null } | { done: false; nonce?: number };
/** Where a step stands on-chain. Throws while its transaction could still land. */
export async function settle(roundId: number, name: string): Promise<Settled> {
  const prior = await one<{ hash: Hex | null; status: string; nonce: number | null; wallet: Address | null }>("SELECT hash, status, nonce, wallet FROM round_steps WHERE round_id = ? AND step = ?", roundId, name);
  if (!prior) return { done: false };
  if (prior.status === "done") return { done: true, hash: prior.hash };
  if (!prior.hash) return { done: false };
  const hash = prior.hash;
  // Only "not there" may count as missing. A network error must stop here, not lead to a second send.
  const receipt = await publicClient.waitForTransactionReceipt({ hash, timeout: 60_000, checkReplacement: false }).catch((e) => {
    if (e instanceof WaitForTransactionReceiptTimeoutError) return null;
    throw e;
  });
  const finish = async (status: "success" | "reverted"): Promise<Settled> => {
    if (status !== "success") return { done: false };
    await run("UPDATE round_steps SET status = 'done' WHERE round_id = ? AND step = ?", roundId, name);
    return { done: true, hash };
  };
  if (receipt) return finish(receipt.status);

  const known = await publicClient.getTransaction({ hash }).then(() => true, (e) => { if (e instanceof TransactionNotFoundError) return false; throw e; });
  const walletNonce = await publicClient.getTransactionCount({ address: prior.wallet!, blockTag: "latest" });
  const verdict = unminedVerdict({ known, walletNonce, nonce: prior.nonce! });
  if (verdict === "wait") throw new Error(`step ${name} of #${roundId} is still waiting on ${hash}`);
  if (verdict === "reuse-nonce") return { done: false, nonce: prior.nonce! };
  // Its nonce is used. One last look, in case it was this very transaction landing just now.
  const late = await publicClient.getTransactionReceipt({ hash }).catch((e) => { if (e instanceof TransactionReceiptNotFoundError) return null; throw e; });
  return late ? finish(late.status) : { done: false };
}

/**
 * An on-chain step that runs at most once. The hash is saved before broadcasting, so after a crash
 * the worker settles that same tx instead of sending a second one. Ids: rounds use their id,
 * burns -id, launches launchStepId(id).
 */
export async function step(roundId: number, name: string, account: HDAccount, build: () => Promise<TxRequest | null>): Promise<Hex | null> {
  const prior = await settle(roundId, name);
  if (prior.done) return prior.hash;
  const req = await build();
  if (!req) {
    await run("INSERT INTO round_steps (round_id, step, status) VALUES (?, ?, 'done') ON CONFLICT(round_id, step) DO UPDATE SET status = 'done'", roundId, name);
    return null;
  }
  const hash = await send(account, req, {
    nonce: prior.nonce,
    // Nothing is on the network yet: if this fails, the step simply runs again later.
    onSigned: async (h, n) => {
      await run(
        "INSERT INTO round_steps (round_id, step, hash, nonce, wallet, status) VALUES (?, ?, ?, ?, ?, 'sent') ON CONFLICT(round_id, step) DO UPDATE SET hash = excluded.hash, nonce = excluded.nonce, wallet = excluded.wallet, status = 'sent'",
        roundId, name, h, n, account.address,
      );
    },
  });
  await run("UPDATE round_steps SET status = 'done' WHERE round_id = ? AND step = ?", roundId, name);
  return hash;
}

export const launchStepId = (launchId: number) => -1_000_000_000 - launchId;

/** Keep `reserved` (pot held as ETH) untouched and at least the gas floor (admin setting) spare for gas. */
export async function ensureGas(wallet: Address, reserved: bigint = 0n) {
  const { gasFloorWei: GAS_FLOOR, gasTopupWei: GAS_TOPUP } = rules();
  const bal = await publicClient.getBalance({ address: wallet });
  if (bal >= reserved + GAS_FLOOR) return;
  const tank = systemAccount("Gas tank");
  const tankBal = await publicClient.getBalance({ address: tank.address });
  const amount = reserved + GAS_TOPUP - bal;
  if (tankBal < amount + GAS_FLOOR) {
    throw new Error(`fee wallet ${wallet} is out of gas: it has ${formatEther(bal > reserved ? bal - reserved : 0n)} ETH spare and needs ${formatEther(GAS_FLOOR)}. ` +
      `Send it a little ETH on Ink (the Gas tank backup is empty too).`);
  }
  await send(tank, { to: wallet, value: amount });
}

export function usedFeeWallets(): Promise<{ idx: number; address: string; coin: string }[]> {
  return all("SELECT idx, address, coin FROM wallets WHERE coin IS NOT NULL");
}
