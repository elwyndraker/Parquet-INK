import { formatEther, getAddress, type Address, type Hex } from "viem";
import { publicClient } from "./chain";
import { all, now, one, run, tx, type CoinRow, type LaunchRow } from "./db";
import { launchpadOf, type LaunchpadId } from "./launchpads";
import { padOf } from "./pads";
import { parseProtocol, type ProtocolId } from "./protocols";
import { ready } from "./ready";
import { rules } from "./settings";
import { tokenBySymbol } from "./tokens";
import { nextSnapshotAt } from "./turns";

/** What the launch form sent, stored with the launch until the coin exists. */
export type LaunchData = {
  name: string;
  symbol: string;
  description: string;
  /** Full on-chain description: the creator's text plus the Rewards: / Protocol: line. */
  onchainDescription: string;
  metadataUri: string;
  image: string | null;
  socials: Record<string, string>;
  basket: string[];
  protocol: ProtocolId;
  projectFeeBps: number;
  startCapUsd: number;
  /** Missing on launches from before Hookit was added: those are Krakt's. */
  launchpad?: LaunchpadId;
  /** Hookit only. */
  antiSnipe?: boolean;
  antiMev?: boolean;
};

export const BASKET_TAG = "Rewards:";

/** The basket is written into the coin's metadata description so anyone can verify it. */
export function basketLine(basket: string[]) {
  return `${BASKET_TAG} ${basket.join(" → ")}`;
}
export function parseBasket(description: string): string[] | null {
  const line = description.split("\n").find((l) => l.trim().startsWith(BASKET_TAG));
  if (!line) return null;
  const list = line.replace(BASKET_TAG, "").split("→").map((s) => s.trim()).filter(Boolean);
  return list.length && list.every((s) => tokenBySymbol(s)) ? list : null;
}

/** How long an unpaid launch keeps its fee wallet. */
export const PAY_WINDOW_SEC = 2 * 3600;

/**
 * Reserve a free fee wallet and record the launch, waiting for the creator's payment.
 * Returns null when every fee wallet is taken.
 */
export function createLaunch(p: { creator: Address; data: LaunchData; requiredWei: bigint; firstBuyWei: bigint }): Promise<LaunchRow | null> {
  return tx(async () => {
    const w = await one<{ idx: number; address: string }>(
      "SELECT idx, address FROM wallets WHERE coin IS NULL AND (reserved_until IS NULL OR reserved_until < ?) ORDER BY idx LIMIT 1",
      now(),
    );
    if (!w) return null;
    const row = await one<LaunchRow>(
      `INSERT INTO launches (status, creator, wallet_idx, fee_wallet, data, required_wei, first_buy_wei, created_at, updated_at)
       VALUES ('awaiting_payment', ?, ?, ?, ?, ?, ?, ?, ?) RETURNING *`,
      p.creator.toLowerCase(), w.idx, w.address, JSON.stringify(p.data), p.requiredWei, p.firstBuyWei, now(), now(),
    );
    await run("UPDATE wallets SET reserved_until = ?, launch_id = ? WHERE idx = ?", now() + PAY_WINDOW_SEC, row!.id, w.idx);
    return row!;
  });
}

export class PaymentError extends Error {}

/**
 * The creator says they paid. Checks the transaction on Ink: from the creator, to this launch's
 * fee wallet, at least the amount asked, landed, and not used for any other launch. Then the
 * worker takes it from there.
 */
export async function confirmPayment(id: number, hash: Hex): Promise<LaunchRow> {
  const l = await one<LaunchRow>("SELECT * FROM launches WHERE id = ?", id);
  if (!l) throw new PaymentError("unknown launch");
  if (l.status !== "awaiting_payment") return l;
  const [t, receipt] = await Promise.all([
    publicClient.getTransaction({ hash }),
    publicClient.waitForTransactionReceipt({ hash, timeout: 90_000 }),
  ]);
  if (receipt.status !== "success") throw new PaymentError("that payment failed on-chain");
  if (!t.to || getAddress(t.to) !== getAddress(l.fee_wallet)) throw new PaymentError("that payment went to a different address");
  if (getAddress(t.from) !== getAddress(l.creator)) throw new PaymentError("that payment came from a different wallet than the launch");
  if (t.value < BigInt(l.required_wei)) throw new PaymentError(`that payment is ${formatEther(t.value)} ETH, but the launch needs ${formatEther(BigInt(l.required_wei))} ETH`);
  return tx(async () => {
    const used = await one<{ id: number }>("SELECT id FROM launches WHERE pay_tx = ?", hash.toLowerCase());
    if (used && used.id !== id) throw new PaymentError("that payment was already used for another launch");
    await run("UPDATE launches SET status = 'paid', pay_tx = ?, updated_at = ? WHERE id = ? AND status = 'awaiting_payment'", hash.toLowerCase(), now(), id);
    // Keep the wallet for this launch until the worker is done with it.
    await run("UPDATE wallets SET reserved_until = ? WHERE idx = ? AND coin IS NULL", now() + 30 * 86_400, l.wallet_idx);
    return (await one<LaunchRow>("SELECT * FROM launches WHERE id = ?", id))!;
  });
}

/**
 * Verify a coin on-chain, on the launchpad it was launched with, and record it. Only coins launched by one of OUR fee wallets,
 * with that wallet as the only, permanent receiver of the coin's whole project fee, are listed.
 */
export async function registerCoin(token: Address, launchTx: Hex | null, launchRow?: LaunchRow, launchBlock?: number): Promise<CoinRow | null> {
  await ready();
  const existing = await one<CoinRow>("SELECT * FROM coins WHERE address = ?", token.toLowerCase());
  if (existing) return existing;
  const launchpad = launchpadOf(launchRow && (JSON.parse(launchRow.data) as LaunchData).launchpad);
  const pad = padOf(launchpad);
  const launch = await pad.readLaunch(token, launchBlock);
  if (!launch) return null;
  const wallet = await one<{ idx: number; address: string; coin: string | null; launch_id: number | null }>(
    "SELECT idx, address, coin, launch_id FROM wallets WHERE address = ?", launch.creator.toLowerCase(),
  );
  if (!wallet || (wallet.coin && wallet.coin !== token.toLowerCase())) return null;
  const problem = await pad.payoutProblem(launch, getAddress(wallet.address));
  if (problem) throw new Error(`refusing to list ${token}: ${problem}`);

  launchRow ??= wallet.launch_id ? await one<LaunchRow>("SELECT * FROM launches WHERE id = ?", wallet.launch_id) : undefined;
  if (!launchRow) return null;
  const d: LaunchData = JSON.parse(launchRow.data);
  const protocol = parseProtocol(d.onchainDescription) !== "rewards" ? parseProtocol(d.onchainDescription) : d.protocol;
  const basket = protocol === "flywheel" ? [] : parseBasket(d.onchainDescription) ?? d.basket;
  if (protocol === "rewards" && !basket.length) return null;

  const b = await publicClient.getBlock({ blockNumber: BigInt(launch.launchBlock) });
  const launchedAt = Number(b.timestamp);
  await tx(async () => {
    await run(
      `INSERT INTO coins (address, market_id, module, name, symbol, logo, metadata_uri, description, socials, creator, fee_wallet_idx, fee_wallet,
        project_fee_bps, start_cap_usd, basket, launched_at, launched_block, launch_tx, launch_id, next_snapshot_at, created_at, protocol, launchpad, launchpad_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING`,
      token.toLowerCase(), launch.marketId, launch.module.toLowerCase(), d.name, d.symbol, d.image, d.metadataUri, d.onchainDescription,
      JSON.stringify(d.socials), launchRow!.creator, wallet.idx, wallet.address, launch.projectFeeBps, d.startCapUsd, JSON.stringify(basket),
      launchedAt, launch.launchBlock, launchTx?.toLowerCase() ?? null, launchRow!.id, nextSnapshotAt(launchedAt, Math.random, rules()), now(), protocol,
      launchpad, launch.launchpadId ?? null,
    );
    await run("UPDATE wallets SET coin = ?, reserved_until = NULL WHERE idx = ?", token.toLowerCase(), wallet.idx);
    await run("UPDATE launches SET coin = ?, updated_at = ? WHERE id = ?", token.toLowerCase(), now(), launchRow!.id);
    // Make the worker's event indexer (re)scan from this coin's launch block.
    await run("UPDATE cursors SET block = ? WHERE name = 'coins' AND block > ?", launch.launchBlock - 1, launch.launchBlock - 1);
  });
  return (await one<CoinRow>("SELECT * FROM coins WHERE address = ?", token.toLowerCase())) ?? null;
}

export const activeCoins = () => all<CoinRow>("SELECT * FROM coins WHERE status = 'active' ORDER BY created_at");

export type LaunchStatus = { id: number; status: string; coin: string | null; error: string | null; feeWallet: string; requiredEth: string };
export function launchStatus(l: LaunchRow): LaunchStatus {
  return { id: l.id, status: l.status, coin: l.coin, error: l.error, feeWallet: l.fee_wallet, requiredEth: formatEther(BigInt(l.required_wei)) };
}
