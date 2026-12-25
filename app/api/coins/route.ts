import { NextResponse } from "next/server";
import { listCoins } from "@/lib/views";
import { ready } from "@/lib/ready";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  await ready();
  return NextResponse.json(await listCoins());
}
