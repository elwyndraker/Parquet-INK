import { NextResponse } from "next/server";
import { launchStatus } from "@/lib/coins";
import { one, type LaunchRow } from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Where a launch is: awaiting_payment → paid → launched → done (or refunding → refunded). */
export async function GET(req: Request) {
  const id = Number(new URL(req.url).searchParams.get("id"));
  if (!Number.isInteger(id)) return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  const l = await one<LaunchRow>("SELECT * FROM launches WHERE id = ?", id);
  if (!l) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const s = launchStatus(l);
  const coin = l.coin ? await one<{ symbol: string }>("SELECT symbol FROM coins WHERE address = ?", l.coin) : undefined;
  return NextResponse.json({ ...s, symbol: coin?.symbol ?? JSON.parse(l.data).symbol });
}
