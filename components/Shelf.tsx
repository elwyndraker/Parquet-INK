/** Shelves on the board: stocks (and funds, crypto), pre-IPO names and yield tokens. */
export type ShelfId = "stock" | "pre-ipo" | "yield";

export const SHELVES: Record<ShelfId, { label: string; tag: string; color: string; blurb: string }> = {
  stock: { label: "Stocks", tag: "Stock", color: "var(--purple)", blurb: "Tesla, Nvidia, Apple and every other listed company and fund on Ink as xStocks, plus a little crypto." },
  "pre-ipo": { label: "Pre-IPO", tag: "Pre-IPO", color: "#e0679a", blurb: "Companies not on an exchange yet, like SpaceX and Anthropic. Hard to get any other way." },
  yield: { label: "Yield", tag: "Yield", color: "#1fa37a", blurb: "Tokens that keep earning on their own, like US Treasury bills." },
};

export const shelfOf = (category?: string | null): ShelfId => (category === "pre-ipo" || category === "yield" ? category : "stock");

export function ShelfTag({ category }: { category?: string | null }) {
  const s = SHELVES[shelfOf(category)];
  return (
    <span className="chip line" style={{ fontSize: 11.5, minHeight: 22, padding: "0 8px" }}>
      <span className="dot" style={{ background: s.color }} aria-hidden="true" />
      {s.tag}
    </span>
  );
}

/** How a token's status reads on the site (statuses: tokenStatus in lib/tokens.ts). */
export const STATUS = {
  buyable: { label: "Buyable now", color: "var(--good)", help: "Someone on Ink sells it for ETH at a fair price" },
  closed: { label: "Closed right now", color: "var(--warn)", help: "Sold on Ink in the last week, but not at this moment" },
  price: { label: "Bad price", color: "var(--muted)", help: "Sold on Ink, but too far from its real price" },
  "no-lp": { label: "No LP", color: "var(--muted)", help: "It exists on Ink, but has no liquidity: nobody sells it for ETH, so it can't be paid out yet" },
  unchecked: { label: "Not checked yet", color: "var(--muted)", help: "We haven't asked for a price yet" },
} as const;

/** Basket chip: coloured dot by shelf; the one on air is filled with ink. */
export function BasketChip({ symbol, category, live, icon }: { symbol: string; category?: string | null; live?: boolean; icon?: string }) {
  const s = SHELVES[shelfOf(category)];
  return (
    <span className={`chip ${live ? "on" : ""}`} title={`${symbol} · ${s.label}${live ? " · on air" : ""}`}>
      {icon ? <img src={icon} alt="" /> : <span className="dot" style={{ background: live ? "var(--on-lav)" : s.color }} aria-hidden="true" />}
      {symbol}
    </span>
  );
}
