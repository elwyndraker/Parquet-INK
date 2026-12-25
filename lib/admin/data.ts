import { formatEther, multicall3Abi, type Address } from "viem";
import { publicClient } from "../chain";
import { EXPLORER, SITE_URL, ink } from "../config";
import { dashboard } from "../dashboard";
import { tokenBySymbol } from "../tokens";
import { all, getConfig, hasDb, now, one, type CoinRow, type LaunchRow } from "../db";
import { comingSoonState } from "../comingSoon";
import { disperseAddress } from "../krakt";
import { LAUNCHPADS, launchpadOf } from "../launchpads";
import { priceMap, weiUsd } from "../prices";
import { heldCoins, isPaused, rules } from "../settings";
import { FEE_WALLET_START, SYSTEM_WALLETS } from "../wallet-layout";

/** Everything the admin overview shows. Read straight from the database by the admin pages. */
export type Wallet = { name: string; address: string; eth: number | null; low?: boolean };

export async function overview() {
  const seen = Number(await getConfig("worker_seen", "0"));
  const R = rules();
  const system = await Promise.all(SYSTEM_WALLETS.map(async (w) => ({ name: w.name, address: await getConfig(`system:${w.name}`, "") })));
  const coins = await all<CoinRow>("SELECT * FROM coins ORDER BY created_at DESC");
  const held = await heldCoins();
  const prices = await priceMap();

  const addrs = [...system.map((w) => w.address), ...coins.map((c) => c.fee_wallet)].filter(Boolean) as Address[];
  const bal = new Map<string, number | null>();
  await Promise.all(addrs.map(async (a) => {
    bal.set(a.toLowerCase(), await publicClient.getBalance({ address: a }).then((b) => Number(formatEther(b))).catch(() => null));
  }));
  const ethOf = (a: string) => (a ? bal.get(a.toLowerCase()) ?? null : null);
  const lowTank = Number(formatEther(R.gasTankLowWei));
  const lowFee = Number(formatEther(R.gasFloorWei));

  // A fee wallet's spare ETH is its balance minus the pot it holds for holders (ETH-paired coins).
  const spareOf = (c: CoinRow) => (ethOf(c.fee_wallet) ?? 0) - Number(formatEther(BigInt(c.pot)));
  const anyFeeWalletLow = coins.some((c) => c.status === "active" && spareOf(c) < lowFee);
  // The Gas tank is only a backup, so it only counts as low when a fee wallet actually needs it.
  const wallets: Wallet[] = system.map((w) => ({
    ...w, eth: ethOf(w.address), low: w.name === "Gas tank" && anyFeeWalletLow && (ethOf(w.address) ?? 0) < lowTank,
  }));

  // Things that stop the bot outright, with what to do about each.
  const problems: string[] = [];
  if (!hasDb) problems.push("No database: set DATABASE_URL (Postgres, e.g. Supabase's session pooler on port 5432) for the website, the worker and this admin panel.");
  const disperseCode = await publicClient.getCode({ address: disperseAddress() }).catch(() => null);
  if (disperseCode === undefined || disperseCode === "0x") problems.push(`Payouts can't run: no Disperse contract at ${disperseAddress()} on Ink. Check DISPERSE_ADDRESS.`);
  if (!seen || now() - seen > 120) problems.push(seen ? `The worker hasn't checked in for ${Math.round((now() - seen) / 60)} min. Rounds, launches and fee claims are stopped until it runs again.` : "The worker has never run. Start it (npm start runs the website and the worker together).");
  const waiting = await all<{ id: number; symbol: string; error: string }>("SELECT r.id, c.symbol, r.error FROM rounds r JOIN coins c ON c.address = r.coin WHERE r.status = 'swap' AND r.error IS NOT NULL AND r.created_at < ?", now() - 3600);
  for (const r of waiting) problems.push(`Round #${r.id} (${r.symbol}) has waited over an hour to buy its stock: ${r.error}. It keeps trying by itself.`);
  const stuck = await all<LaunchRow>("SELECT * FROM launches WHERE status IN ('paid', 'launched', 'refunding') AND attempts > 0");
  for (const l of stuck) problems.push(`Launch #${l.id} (${JSON.parse(l.data).symbol}) keeps failing: ${l.error ?? "unknown error"}`);
  for (const c of coins) {
    if (c.status === "active" && spareOf(c) < lowFee && (wallets.find((w) => w.name === "Gas tank")?.eth ?? 0) < lowFee) {
      problems.push(`${c.symbol}'s fee wallet ${c.fee_wallet} is out of gas. Send it a little ETH (or put some in the Gas tank as a backup).`);
    }
  }

  const rounds = (await one<{ open: number; done: number; failed: number; usd: number }>(
    "SELECT COUNT(*) FILTER (WHERE status NOT IN ('done','failed')) AS open, COUNT(*) FILTER (WHERE status = 'done') AS done, COUNT(*) FILTER (WHERE status = 'failed') AS failed, COALESCE(SUM(usd) FILTER (WHERE status = 'done'), 0) AS usd FROM rounds",
  ))!;
  const errors24h = (await one<{ n: number }>("SELECT COUNT(*) AS n FROM events WHERE level = 'error' AND ts > ?", now() - 86_400))!.n;
  const feeWallets = (await one<{ used: number; total: number }>("SELECT COUNT(coin) AS used, COUNT(*) AS total FROM wallets"))!;

  return {
    worker: { seenAgo: seen ? now() - seen : null, paused: await isPaused() },
    comingSoon: (await comingSoonState()).on,
    launches: await all<{ status: string; n: number }>("SELECT status, COUNT(*) AS n FROM launches GROUP BY status"),
    problems,
    wallets,
    rounds: { open: rounds.open ?? 0, done: rounds.done ?? 0, failed: rounds.failed ?? 0, usd: rounds.usd ?? 0 },
    errors24h,
    feeWallets: { used: feeWallets.used ?? 0, total: feeWallets.total ?? 0 },
    coins: coins.map((c) => ({
      address: c.address, name: c.name, symbol: c.symbol, status: c.status, held: held.has(c.address),
      feeBps: c.project_fee_bps, launchpad: LAUNCHPADS[launchpadOf(c.launchpad)].name, protocol: c.protocol, potUsd: weiUsd(prices, BigInt(c.pot)), paidUsd: c.paid_usd,
      nextSnapshotIn: c.next_snapshot_at - now(), feeWallet: c.fee_wallet, feeWalletEth: ethOf(c.fee_wallet),
      feeWalletLow: spareOf(c) < lowFee,
    })),
    explorer: EXPLORER,
  };
}

export type WalletRow = { name: string; purpose: string; address: string; eth: number | null; symbol?: string };

/** Every wallet the worker controls: addresses and balances only (keys never leave the worker). */
export async function allWallets(): Promise<{ system: WalletRow[]; fee: WalletRow[] }> {
  const system = await Promise.all(SYSTEM_WALLETS.map(async (w) => ({ name: w.name, purpose: w.purpose, address: await getConfig(`system:${w.name}`, "") })));
  const fee = await all<{ idx: number; address: string; symbol: string | null; reserved: boolean }>(
    "SELECT w.idx, w.address, c.symbol, COALESCE(w.reserved_until, 0) > ? AS reserved FROM wallets w LEFT JOIN coins c ON c.address = w.coin ORDER BY w.idx", now());
  const rows: Omit<WalletRow, "eth">[] = [
    ...system,
    ...fee.map((w) => ({ name: `Fee ${Number(w.idx) - FEE_WALLET_START + 1}`, purpose: w.symbol ? `$${w.symbol}` : w.reserved ? "Reserved for a launch" : "Free", address: w.address, symbol: w.symbol ?? undefined })),
  ];
  // One Multicall3 call for all the balances.
  const known = rows.filter((r) => r.address);
  const mc = ink.contracts.multicall3.address;
  const found = known.length ? await publicClient.multicall({
    contracts: known.map((r) => ({ address: mc, abi: multicall3Abi, functionName: "getEthBalance" as const, args: [r.address as Address] as const })),
  }).catch(() => null) : null;
  const eth = new Map(known.map((r, i) => [r.address, found?.[i]?.status === "success" ? Number(formatEther(found[i].result as bigint)) : null]));
  const full = rows.map((r) => ({ ...r, eth: eth.get(r.address) ?? null }));
  return { system: full.slice(0, system.length), fee: full.slice(system.length) };
}

export type EventRow = { id: number; level: string; message: string; ts: number };
export function events(level: string | undefined, limit = 200): Promise<EventRow[]> {
  return level && ["info", "warn", "error"].includes(level)
    ? all<EventRow>("SELECT * FROM events WHERE level = ? ORDER BY id DESC LIMIT ?", level, limit)
    : all<EventRow>("SELECT * FROM events ORDER BY id DESC LIMIT ?", limit);
}

export type RoundRow = { id: number; coin: string; symbol: string; status: string; stock: string; usd: number | null; eligible: number; paid: number; withheld: number; error: string | null; snapshot_ts: number };
export function recentRounds(limit = 100): Promise<RoundRow[]> {
  return all<RoundRow>(
    "SELECT r.id, r.coin, c.symbol, r.status, r.stock, r.usd, r.eligible, r.paid, r.withheld, r.error, r.snapshot_ts FROM rounds r JOIN coins c ON c.address = r.coin ORDER BY r.id DESC LIMIT ?",
    limit,
  );
}

/** Shelf a reward token sits on, as shown on share cards. */
export type Shelf = "Stock" | "ETF" | "Crypto" | "Pre-IPO" | "Yield";
function shelfOf(symbol: string): Shelf {
  const t = tokenBySymbol(symbol);
  if (t?.category === "pre-ipo") return "Pre-IPO";
  if (t?.category === "yield") return "Yield";
  return t?.type === "crypto" || t?.type === "native" ? "Crypto" : t?.type === "etf" ? "ETF" : "Stock";
}

/** The numbers behind the admin's share cards: public totals only, nothing about wallets or keys. */
export async function shareStats() {
  const d = await dashboard();
  const coins = await all<CoinRow>("SELECT * FROM coins ORDER BY created_at");

  // How many coins chose each token for their basket, best first, with its shelf.
  const picks = new Map<string, number>();
  for (const c of coins) for (const s of JSON.parse(c.basket) as string[]) picks.set(s, (picks.get(s) ?? 0) + 1);
  const favourites = [...picks].map(([symbol, coins]) => ({ symbol, coins, shelf: shelfOf(symbol), name: tokenBySymbol(symbol)?.name ?? symbol }))
    .sort((a, b) => b.coins - a.coins || a.symbol.localeCompare(b.symbol));

  // Each coin: rewards paid, holders now, and price change from its first trade to its last.
  const priceAt = async (coin: string, dir: "ASC" | "DESC") =>
    (await one<{ price: number }>(`SELECT price FROM trades WHERE coin = ? AND price > 0 ORDER BY ts ${dir}, log_index ${dir} LIMIT 1`, coin))?.price ?? null;
  const coinRows = await Promise.all(coins.map(async (c) => {
    const first = await priceAt(c.address, "ASC"), last = await priceAt(c.address, "DESC");
    return {
      symbol: c.symbol, name: c.name, paidUsd: c.paid_usd, protocol: c.protocol, burnedPct: (Number(BigInt(c.burned)) / 1e18 / 1e9) * 100,
      holders: (await one<{ n: number }>("SELECT COUNT(*) AS n FROM holders WHERE coin = ? AND balance != '0'", c.address))!.n,
      changePct: first && last ? ((last - first) / first) * 100 : null,
      rounds: d.topCoins.find((t) => t.address === c.address)?.rounds ?? 0,
    };
  }));

  const biggest = (await one<{ symbol: string; stock: string; usd: number; paid: number; ts: number }>(
    "SELECT c.symbol, r.stock, r.usd, r.paid, r.snapshot_ts AS ts FROM rounds r JOIN coins c ON c.address = r.coin WHERE r.status = 'done' AND r.usd IS NOT NULL ORDER BY r.usd DESC LIMIT 1",
  )) ?? null;

  return {
    site: SITE_URL,
    rewardsUsd: d.rewardsUsd, roundsDone: d.roundsDone, payoutsSent: d.payoutsSent, holdersPaid: d.holdersPaid,
    coins: d.coins, trades: d.trades, flywheelCoins: coins.filter((c) => c.protocol === "flywheel").length, volumeUsd: d.volumeUsd, feesUsd: d.feesUsd,
    last7Usd: d.daily.slice(-7).reduce((s, x) => s + x.usd, 0),
    last7Rounds: d.daily.slice(-7).reduce((s, x) => s + x.rounds, 0),
    daily: d.daily,
    paidIn: d.byStock.map((s) => ({ ...s, shelf: shelfOf(s.symbol) })),
    favourites,
    topCoins: [...coinRows].sort((a, b) => b.paidUsd - a.paidUsd),
    movers: coinRows.filter((c) => c.changePct !== null).sort((a, b) => b.changePct! - a.changePct!),
    biggest,
  };
}

/** How many coins pick each symbol, and what each has paid. */
export async function tokenUsage() {
  const inBaskets = new Map<string, number>();
  for (const c of await all<{ basket: string }>("SELECT basket FROM coins")) for (const s of JSON.parse(c.basket) as string[]) inBaskets.set(s, (inBaskets.get(s) ?? 0) + 1);
  const paid = new Map((await all<{ stock: string; usd: number }>("SELECT stock, COALESCE(SUM(usd), 0) AS usd FROM rounds WHERE status = 'done' GROUP BY stock")).map((r) => [r.stock, r.usd]));
  return { inBaskets, paid };
}
