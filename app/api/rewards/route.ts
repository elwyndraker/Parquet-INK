import { NextResponse } from "next/server";
import { isAddress } from "viem";
import { all } from "@/lib/db";
import { priceMap, usdOf } from "@/lib/prices";
import { tokenBySymbol } from "@/lib/tokens";
import { ready } from "@/lib/ready";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const wallet = new URL(req.url).searchParams.get("wallet") ?? "";
  if (!isAddress(wallet)) return NextResponse.json({ error: "Enter a valid wallet address" }, { status: 400 });
  const w = wallet.toLowerCase();
  await ready();
  const prices = await priceMap();
  const payouts = await all<{ token: string; amount: string }>(
      `SELECT p.round_id, p.token, p.amount, p.status, p.tx, r.snapshot_ts AS ts, c.symbol AS coin_symbol, c.address AS coin
       FROM round_payouts p JOIN rounds r ON r.id = p.round_id JOIN coins c ON c.address = r.coin
       WHERE p.holder = ? ORDER BY r.id DESC LIMIT 500`, w);
  return NextResponse.json({
    // usd = what the reward is worth at today's price.
    payouts: payouts.map((p) => { const t = tokenBySymbol(p.token); return { ...p, usd: t ? usdOf(prices, t.address, BigInt(p.amount)) : 0 }; }),
    holdings: await all("SELECT h.coin, h.balance, c.symbol, c.name FROM holders h JOIN coins c ON c.address = h.coin WHERE h.holder = ?", w),
  });
}
