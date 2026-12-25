import { NextResponse } from "next/server";
import { all, one, type CoinRow } from "@/lib/db";
import { ethUsdOf, priceMap } from "@/lib/prices";
import { burnsOf, candles, coinView, rounds } from "@/lib/views";
import { ready } from "@/lib/ready";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const TF: Record<string, number> = { "1m": 60, "5m": 300, "15m": 900, "1h": 3600, "4h": 14400, "1d": 86400 };

export async function GET(req: Request, { params }: { params: Promise<{ address: string }> }) {
  const { address } = await params;
  await ready();
  const c = await one<CoinRow>("SELECT * FROM coins WHERE address = ?", address.toLowerCase());
  if (!c) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const url = new URL(req.url);
  const prices = await priceMap();
  const view = await coinView(c, prices);
  const tf = TF[url.searchParams.get("tf") ?? "5m"] ?? 300;
  const unit = url.searchParams.get("unit") === "eth" ? 1 : ethUsdOf(prices);
  const wallet = url.searchParams.get("wallet")?.toLowerCase();

  const [candleRows, trades, holders, roundRows, burns, me] = await Promise.all([
    candles(c.address, tf, unit),
    all("SELECT tx, side, trader, quote_amount, token_amount, price, ts FROM trades WHERE coin = ? ORDER BY ts DESC, log_index DESC LIMIT 50", c.address),
    all("SELECT holder, balance FROM holders WHERE coin = ? ORDER BY LENGTH(balance) DESC, balance DESC LIMIT 50", c.address),
    rounds("WHERE r.coin = ?", c.address),
    burnsOf(c.address),
    wallet
      ? Promise.all([
          one<{ balance: string }>("SELECT balance FROM holders WHERE coin = ? AND holder = ?", c.address, wallet),
          all("SELECT p.token, p.amount, p.status, p.tx, r.snapshot_ts AS ts FROM round_payouts p JOIN rounds r ON r.id = p.round_id WHERE r.coin = ? AND p.holder = ? ORDER BY r.id DESC LIMIT 100", c.address, wallet),
        ]).then(([bal, rewards]) => ({ balance: bal?.balance ?? "0", rewards }))
      : null,
  ]);
  return NextResponse.json({ coin: view, candles: candleRows, trades, holders, rounds: roundRows, burns, me });
}
