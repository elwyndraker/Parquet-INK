import { notFound } from "next/navigation";
import { CoinClient } from "@/components/CoinClient";
import { all, one, type CoinRow } from "@/lib/db";
import { ethUsdOf, priceMap } from "@/lib/prices";
import { publicRules } from "@/lib/settings";
import { allTokens } from "@/lib/tokens";
import { burnsOf, candles, coinView, rounds } from "@/lib/views";
import { ready } from "@/lib/ready";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ address: string }> }) {
  const { address } = await params;
  const c = await one<{ name: string; symbol: string; basket: string }>("SELECT name, symbol, basket FROM coins WHERE address = ?", address.toLowerCase());
  if (!c) return { title: "Coin not found", robots: { index: false } };
  const title = `${c.name} ($${c.symbol})`;
  const basket = (JSON.parse(c.basket) as string[]).join(", ");
  const description = basket
    ? `$${c.symbol} on Ink: trading fees fill a pot that pays holders in ${basket}. Live chart, buy and sell, and every payout.`
    : `$${c.symbol} on Ink, Flywheel protocol: every trade's fees buy back $${c.symbol} and burn it forever. Live chart, buy and sell, and every burn.`;
  return { title, description, alternates: { canonical: `/coin/${address.toLowerCase()}` }, openGraph: { title, description }, twitter: { title, description } };
}

export default async function CoinPage({ params }: { params: Promise<{ address: string }> }) {
  const { address } = await params;
  await ready();
  const c = await one<CoinRow>("SELECT * FROM coins WHERE address = ?", address.toLowerCase());
  if (!c) notFound();
  const prices = await priceMap();
  const [coin, candleRows, roundRows, burns, trades, holders] = await Promise.all([
    coinView(c, prices),
    candles(c.address, 300, ethUsdOf(prices)),
    rounds("WHERE r.coin = ?", c.address),
    burnsOf(c.address),
    all<{ tx: string; side: string; trader: string; quote_amount: string; token_amount: string; ts: number }>(
      "SELECT tx, side, trader, quote_amount, token_amount, price, ts FROM trades WHERE coin = ? ORDER BY ts DESC, log_index DESC LIMIT 50", c.address),
    all<{ holder: string; balance: string }>("SELECT holder, balance FROM holders WHERE coin = ? ORDER BY LENGTH(balance) DESC, balance DESC LIMIT 50", c.address),
  ]);
  const initial = { coin, candles: candleRows, rounds: roundRows, burns, trades, holders, me: null };
  const tokens = Object.fromEntries(allTokens().map((t) => [t.symbol, { symbol: t.symbol, name: t.name, decimals: t.decimals, category: t.category ?? null, icon: t.icon ?? null }]));
  return <CoinClient initial={initial} tokens={tokens} rules={publicRules()} />;
}
