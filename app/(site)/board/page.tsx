import { BoardList, type BoardToken } from "@/components/BoardList";
import { shelfOf } from "@/components/Shelf";
import { all, now } from "@/lib/db";
import { priceMap } from "@/lib/prices";
import { publicRules } from "@/lib/settings";
import { allTokens, buyableMap, isOffered, tokenStatus } from "@/lib/tokens";
import { liveTurn } from "@/lib/turns";
import { ready } from "@/lib/ready";

export const dynamic = "force-dynamic";
export const metadata = { title: "The board", description: "Every stock, pre-IPO name, yield token and crypto a coin can pay its holders in." };

export default async function BoardPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const { q } = await searchParams;
  await ready();
  const [prices, buyable, coins, paidRows] = await Promise.all([
    priceMap(), buyableMap(),
    all<{ basket: string; launched_at: number }>("SELECT basket, launched_at FROM coins WHERE status = 'active' AND basket != '[]'"),
    all<{ stock: string; usd: number }>("SELECT stock, SUM(usd) AS usd FROM rounds WHERE status = 'done' GROUP BY stock"),
  ]);
  const paid = new Map(paidRows.map((r) => [r.stock, r.usd]));
  const t = now();
  const inBaskets = new Map<string, number>(), onAir = new Map<string, number>();
  for (const c of coins) {
    const b: string[] = JSON.parse(c.basket);
    for (const s of b) inBaskets.set(s, (inBaskets.get(s) ?? 0) + 1);
    const live = liveTurn(b, c.launched_at, t).symbol;
    onAir.set(live, (onAir.get(live) ?? 0) + 1);
  }
  const tokens: BoardToken[] = allTokens()
    .filter((x) => x.type !== "native" && (x.reward || inBaskets.has(x.symbol)))
    .map((x) => ({
    symbol: x.symbol, name: x.name, address: x.address, type: x.type, limited: x.limited, category: x.category ?? null, icon: x.icon ?? null,
    shelf: shelfOf(x.category), price: prices.get(x.address.toLowerCase()) ?? null,
    coins: inBaskets.get(x.symbol) ?? 0, live: onAir.get(x.symbol) ?? 0, paid: paid.get(x.symbol) ?? 0,
    status: tokenStatus(x, buyable.get(x.address.toLowerCase()), t), offered: isOffered(x, buyable.get(x.address.toLowerCase()), t),
  }))
    // What can be paid out comes first; the order within each group stays.
    .sort((a, b) => Number(b.offered) - Number(a.offered));
  return <BoardList tokens={tokens} initialQuery={q ?? ""} maxBasket={publicRules().maxBasket} />;
}
