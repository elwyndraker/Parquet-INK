import { NextResponse } from "next/server";
import { isHex } from "viem";
import { confirmPayment, launchStatus, PaymentError } from "@/lib/coins";

export const runtime = "nodejs";

/** Step 2 of a launch: the creator sent the ETH. Checked on-chain, then the worker launches. */
export async function POST(req: Request) {
  const { id, txHash } = await req.json().catch(() => ({}));
  if (!Number.isInteger(id) || !isHex(txHash) || txHash.length !== 66) return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  try {
    return NextResponse.json(launchStatus(await confirmPayment(id, txHash)));
  } catch (e) {
    const status = e instanceof PaymentError ? 400 : 500;
    return NextResponse.json({ error: (e as Error).message.slice(0, 240) }, { status });
  }
}
