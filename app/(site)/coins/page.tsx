import type { Metadata } from "next";
import { CoinFeed } from "@/components/CoinFeed";
import { BRAND } from "@/lib/brand";
import { publicRules } from "@/lib/settings";
import { listCoins } from "@/lib/views";
import { ready } from "@/lib/ready";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Coins",
  description: `Every coin launched on ${BRAND} on Ink. Filter by what it pays in, search by ticker, and watch what's on air.`,
};

export default async function CoinsPage() {
  await ready();
  return <CoinFeed initial={await listCoins()} rules={publicRules()} />;
}
