import type { ReactElement, ReactNode } from "react";
import type { Shelf, shareStats } from "./data";

/**
 * The admin's Share kit: 1200x675 posters (X's in-feed size) plus ready-to-post text, built from
 * live numbers only. Rendered to PNG by app/admin/share/card/[id]/route.tsx with next/og (Satori):
 * flexbox only, and every element with more than one child needs display: flex.
 * Look: the Ink fluid style. A soft white (or near-black) page, lavender and purple ink blobs
 * melting into each other, one big rounded panel with a big clean number, the PARQUET logo in the corner.
 */

export type ShareStats = Awaited<ReturnType<typeof shareStats>>;
export const W = 1200, H = 675;

type Theme = "light" | "dark";
const T = {
  light: { bg: "#fbfaff", panel: "#ffffff", text: "#16131f", muted: "#6d6880", line: "#ece8f7", soft: "#f3f0fd", chip: "#ffffff" },
  dark: { bg: "#0b0a0f", panel: "#17151f", text: "#f5f3ff", muted: "#a29cb8", line: "#2a2638", soft: "#1f1c2a", chip: "#1f1c2a" },
};
const LAV = "#a98bfa", PURPLE = "#7132f5", LAV_LIGHT = "#d9ccfd", UP = "#1f9d55", DOWN = "#e0452b";

export type Assets = { mark: string };
export type CardDef = { id: string; title: string; blurb: string; theme: Theme; render: (s: ShareStats, a: Assets) => ReactElement; text: (s: ShareStats) => string };

// ---------- numbers ----------
export function money(n: number): string {
  if (!Number.isFinite(n) || n === 0) return "$0";
  if (n >= 1e6) return `$${(n / 1e6).toFixed(2)}M`;
  if (n >= 1e4) return `$${(n / 1e3).toFixed(1)}k`;
  if (n >= 1) return `$${n.toLocaleString("en-US", { maximumFractionDigits: n >= 1000 ? 0 : 2, minimumFractionDigits: n >= 1000 ? 0 : 2 })}`;
  return `$${n.toPrecision(2)}`;
}
const int = (n: number) => Math.round(n).toLocaleString("en-US");
const pct = (n: number) => { const m = Math.abs(n); return `${n >= 0 ? "+" : "−"}${m >= 100 ? int(m) : m >= 1 ? m.toFixed(1) : m.toFixed(2)}%`; };
const plural = (n: number, one: string, many = `${one}s`) => `${int(n)} ${n === 1 ? one : many}`;
const today = () => new Date().toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
/** The site link for posts, left out while the site only runs on this machine. */
const link = (s: ShareStats) => (/localhost|127\.0\.0\.1/.test(s.site) ? "" : `\n\n${s.site.replace(/\/$/, "")}`);
const days14 = (s: ShareStats) => s.daily.reduce((t, d) => t + d.usd, 0);

// ---------- building blocks ----------
type Blob = { x: number; y: number; r: number; c: string };
/** Overlapping discs plus a few bridges, so they read as one gooey drop of ink. */
const BLOBS: Record<"right" | "corner" | "low", Blob[]> = {
  right: [
    { x: 930, y: 300, r: 210, c: LAV }, { x: 1110, y: 170, r: 120, c: PURPLE }, { x: 820, y: 520, r: 120, c: PURPLE },
    { x: 1080, y: 470, r: 150, c: LAV }, { x: 760, y: 170, r: 70, c: LAV_LIGHT }, { x: 1170, y: 620, r: 80, c: LAV_LIGHT },
  ],
  corner: [
    { x: 1120, y: 120, r: 200, c: LAV }, { x: 960, y: 40, r: 110, c: PURPLE }, { x: 1180, y: 330, r: 110, c: PURPLE }, { x: 900, y: 210, r: 60, c: LAV_LIGHT },
    { x: 80, y: 690, r: 150, c: LAV }, { x: 240, y: 700, r: 80, c: PURPLE },
  ],
  low: [
    { x: 1000, y: 700, r: 260, c: LAV }, { x: 760, y: 740, r: 150, c: PURPLE }, { x: 1180, y: 520, r: 130, c: PURPLE }, { x: 620, y: 700, r: 70, c: LAV_LIGHT },
    { x: 1160, y: 90, r: 90, c: LAV }, { x: 1060, y: 40, r: 50, c: LAV_LIGHT },
  ],
};

function Ink({ blobs }: { blobs: Blob[] }) {
  return (
    <div style={{ position: "absolute", left: 0, top: 0, width: W, height: H, display: "flex" }}>
      {blobs.map((b, i) => (
        <div key={i} style={{
          position: "absolute", left: b.x - b.r, top: b.y - b.r, width: b.r * 2, height: b.r * 2, borderRadius: b.r * 2, display: "flex",
          backgroundColor: b.c, // flat, so overlapping discs melt into one drop
        }} />
      ))}
    </div>
  );
}

/** The homepage headline (app/(site)/page.tsx). Keep the two the same. */
const TAGLINE = "Own an asset that captures protocol revenue.";

function Frame({ a, theme, blobs = "right", children, panelWidth = 700, float }: { a: Assets; theme: Theme; blobs?: keyof typeof BLOBS; children: ReactNode; panelWidth?: number; float?: ReactNode }) {
  const t = T[theme];
  return (
    <div style={{ width: W, height: H, display: "flex", position: "relative", backgroundColor: t.bg, color: t.text, fontFamily: "Jakarta" }}>
      <Ink blobs={[...BLOBS[blobs]].sort((x, y) => (x.c === PURPLE ? 1 : 0) - (y.c === PURPLE ? 1 : 0))} />
      {/* logo, top left */}
      <div style={{ position: "absolute", left: 52, top: 40, display: "flex", alignItems: "center", gap: 14 }}>
        <div style={{ display: "flex", width: 60, height: 60, borderRadius: 20, backgroundColor: t.panel, alignItems: "center", justifyContent: "center", boxShadow: "0 8px 24px rgba(113,50,245,0.16)" }}>
          <img src={a.mark} width={42} height={42} />
        </div>
        <div style={{ display: "flex", fontSize: 30, fontWeight: 800, letterSpacing: -0.5 }}>PARQUET</div>
        <div style={{ display: "flex", fontSize: 16, fontWeight: 700, padding: "6px 14px", borderRadius: 99, backgroundColor: LAV, color: "#16131f" }}>on Ink</div>
      </div>
      {/* the panel */}
      <div style={{
        position: "absolute", left: 52, top: 128, width: panelWidth, height: 440, display: "flex", flexDirection: "column", padding: "40px 48px",
        backgroundColor: t.panel, borderRadius: 44, boxShadow: theme === "light" ? "0 30px 70px rgba(113,50,245,0.14)" : "0 30px 70px rgba(0,0,0,0.5)",
      }}>{children}</div>
      {float}
      {/* footer */}
      <div style={{ position: "absolute", left: 60, top: 600, display: "flex", alignItems: "center", gap: 14, color: t.muted }}>
        <div style={{ display: "flex", fontSize: 19, fontWeight: 700, color: t.text }}>{TAGLINE}</div>
        <div style={{ display: "flex", width: 7, height: 7, borderRadius: 7, backgroundColor: PURPLE }} />
        <div style={{ display: "flex", fontFamily: "Mono", fontSize: 15, letterSpacing: 2 }}>{today().toUpperCase()}</div>
      </div>
    </div>
  );
}

const Kicker = ({ children, theme }: { children: string; theme: Theme }) => (
  <div style={{ display: "flex", fontSize: 26, fontWeight: 700, color: T[theme].muted, letterSpacing: -0.3 }}>{children}</div>
);
const Big = ({ children, size = 132 }: { children: string; size?: number }) => (
  <div style={{ display: "flex", fontSize: children.length > 8 ? size * 0.78 : size, fontWeight: 800, letterSpacing: -5, lineHeight: 1.05, marginTop: 10 }}>{children}</div>
);
const Sub = ({ children, theme }: { children: string; theme: Theme }) => (
  <div style={{ display: "flex", fontSize: 24, fontWeight: 500, color: T[theme].muted, marginTop: "auto", lineHeight: 1.35 }}>{children}</div>
);
/** A floating chip on the ink, like the site's hero. */
const Drop = ({ x, y, label, sub, theme }: { x: number; y: number; label: string; sub: string; theme: Theme }) => (
  <div style={{ position: "absolute", left: x, top: y, display: "flex", alignItems: "center", gap: 12, padding: "12px 22px 12px 12px", borderRadius: 99, backgroundColor: T[theme].chip, boxShadow: "0 14px 34px rgba(40,10,110,0.22)" }}>
    <div style={{ display: "flex", width: 40, height: 40, borderRadius: 40, backgroundColor: LAV_LIGHT, color: PURPLE, alignItems: "center", justifyContent: "center", fontSize: 18, fontWeight: 800 }}>{label.slice(0, 1)}</div>
    <div style={{ display: "flex", flexDirection: "column" }}>
      <div style={{ display: "flex", fontSize: 22, fontWeight: 800, color: T[theme].text }}>{label}</div>
      <div style={{ display: "flex", fontSize: 15, fontWeight: 500, color: T[theme].muted }}>{sub}</div>
    </div>
  </div>
);

/** A short ranked list inside the panel. */
function Ledger({ theme, kicker, rows, empty }: { theme: Theme; kicker: string; rows: { label: string; sub: string; value: string; color?: string }[]; empty: string }) {
  const t = T[theme];
  return (
    <div style={{ display: "flex", flexDirection: "column", width: "100%" }}>
      <Kicker theme={theme}>{kicker}</Kicker>
      {rows.length === 0 ? (
        <div style={{ display: "flex", fontSize: 40, fontWeight: 800, marginTop: 30, letterSpacing: -1 }}>{empty}</div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", marginTop: 18 }}>
          {rows.slice(0, 5).map((r, i) => (
            <div key={r.label + i} style={{ display: "flex", alignItems: "center", gap: 18, padding: "11px 0", borderTop: i ? `2px solid ${t.line}` : "none" }}>
              <div style={{ display: "flex", width: 40, height: 40, borderRadius: 40, alignItems: "center", justifyContent: "center", backgroundColor: i === 0 ? PURPLE : t.soft, color: i === 0 ? "#ffffff" : PURPLE, fontSize: 18, fontWeight: 800 }}>{String(i + 1)}</div>
              <div style={{ display: "flex", flexDirection: "column", flexGrow: 1 }}>
                <div style={{ display: "flex", fontSize: 26, fontWeight: 800 }}>{r.label}</div>
                <div style={{ display: "flex", fontSize: 16, fontWeight: 500, color: t.muted }}>{r.sub}</div>
              </div>
              <div style={{ display: "flex", fontFamily: "Mono", fontSize: 26, color: r.color ?? t.text }}>{r.value}</div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

const shelfWord = (s: Shelf) => (s === "ETF" ? "Fund" : s);

// ---------- the cards ----------
export const CARDS: CardDef[] = [
  {
    id: "rewards", title: "Rewards paid", blurb: "Total paid to holders, all time.", theme: "light",
    render: (s, a) => (
      <Frame a={a} theme="light" float={s.paidIn.slice(0, 2).map((p, i) => <Drop key={p.symbol} theme="light" x={[830, 900][i]} y={[190, 410][i]} label={p.symbol} sub={`${money(p.usd)} paid`} />)}>
        <Kicker theme="light">Paid to holders, all time</Kicker>
        <Big>{money(s.rewardsUsd)}</Big>
        <Sub theme="light">{`${plural(s.roundsDone, "round")} · ${plural(s.payoutsSent, "payout")} · ${plural(s.holdersPaid, "wallet")} paid, in real tokenized stocks.`}</Sub>
      </Frame>
    ),
    text: (s) => `${money(s.rewardsUsd)} paid to PARQUET holders on Ink so far.\n\n${plural(s.roundsDone, "round")}, ${plural(s.payoutsSent, "payout")}, ${plural(s.holdersPaid, "wallet")} paid. All of it in real tokenized stocks, straight from trading fees.\n\n${TAGLINE}${link(s)}`,
  },
  {
    id: "holders", title: "Wallets paid", blurb: "How many different holders have been rewarded.", theme: "light",
    render: (s, a) => (
      <Frame a={a} theme="light" blobs="corner">
        <Kicker theme="light">Wallets paid in stocks</Kicker>
        <Big size={150}>{int(s.holdersPaid)}</Big>
        <Sub theme="light">{`Across ${plural(s.payoutsSent, "payout")}. No staking, no claiming: hold a coin and stocks land in your wallet.`}</Sub>
      </Frame>
    ),
    text: (s) => `${plural(s.holdersPaid, "wallet")} paid by PARQUET on Ink so far, across ${plural(s.payoutsSent, "payout")}.\n\nNo staking. No claiming. Hold a coin and stocks land in your wallet.${link(s)}`,
  },
  {
    id: "coins", title: "Coins launched", blurb: "Coins launched, trades and volume.", theme: "light",
    render: (s, a) => (
      <Frame a={a} theme="light" blobs="low">
        <Kicker theme="light">Coins launched on Ink</Kicker>
        <Big size={150}>{int(s.coins)}</Big>
        <Sub theme="light">{`${plural(s.trades, "trade")} · ${money(s.volumeUsd)} volume · ${money(s.feesUsd)} in fees, all turned into rewards.`}</Sub>
      </Frame>
    ),
    text: (s) => `${plural(s.coins, "coin")} launched on PARQUET, on Ink.\n\n${plural(s.trades, "trade")} and ${money(s.volumeUsd)} in volume so far. Every coin's fees fill a pot that pays its holders in stocks, pre-IPO names and yield.\n\nLaunch yours.${link(s)}`,
  },
  {
    id: "week", title: "This week", blurb: "Last 7 days of rewards, with a 14-day chart.", theme: "dark",
    render: (s, a) => {
      const max = Math.max(...s.daily.map((d) => d.usd), 0);
      return (
        <Frame a={a} theme="dark" blobs="corner" panelWidth={1096}>
          <div style={{ display: "flex", width: "100%", height: "100%", gap: 48 }}>
            <div style={{ display: "flex", flexDirection: "column", width: 380 }}>
              <Kicker theme="dark">Paid this week</Kicker>
              <Big size={110}>{money(s.last7Usd)}</Big>
              <Sub theme="dark">{`${plural(s.last7Rounds, "round")} in 7 days. ${money(days14(s))} over 14 days.`}</Sub>
            </div>
            <div style={{ display: "flex", flexGrow: 1, alignItems: "flex-end", gap: 10, paddingTop: 20 }}>
              {s.daily.map((d) => (
                <div key={d.day} style={{ display: "flex", flexGrow: 1, height: `${max ? Math.max(d.usd > 0 ? 4 : 2, (d.usd / max) * 100) : 2}%`, borderRadius: 18, ...(d.usd ? { backgroundImage: `linear-gradient(180deg, ${LAV}, ${PURPLE})` } : { backgroundColor: T.dark.line }) }} />
              ))}
            </div>
          </div>
        </Frame>
      );
    },
    text: (s) => `This week on PARQUET: ${money(s.last7Usd)} paid to holders in ${plural(s.last7Rounds, "round")} (${money(days14(s))} over the last 14 days).\n\nThe pot fills from trading fees on Ink and pays out every few minutes.${link(s)}`,
  },
  {
    id: "biggest", title: "Biggest round", blurb: "The largest single payout round.", theme: "light",
    render: (s, a) => (
      <Frame a={a} theme="light" float={s.biggest ? <Drop theme="light" x={850} y={300} label={s.biggest.stock} sub={`to $${s.biggest.symbol} holders`} /> : null}>
        <Kicker theme="light">Biggest single round</Kicker>
        <Big>{s.biggest ? money(s.biggest.usd) : "$0"}</Big>
        <Sub theme="light">{s.biggest ? `$${s.biggest.symbol} holders got ${s.biggest.stock}, ${plural(s.biggest.paid, "wallet")} in one go.` : "No round has paid yet. The first one is coming."}</Sub>
      </Frame>
    ),
    text: (s) => s.biggest
      ? `Biggest PARQUET round so far: ${money(s.biggest.usd)} of ${s.biggest.stock}, sent to ${plural(s.biggest.paid, "holder")} of $${s.biggest.symbol} at once.\n\n${TAGLINE}${link(s)}`
      : `No PARQUET round has paid out yet. The first one runs as soon as a coin's pot reaches its minimum.${link(s)}`,
  },
  {
    id: "paid-in", title: "What we paid in", blurb: "Top tokens by rewards paid, with their shelf.", theme: "light",
    render: (s, a) => (
      <Frame a={a} theme="light" blobs="corner" panelWidth={760}>
        <Ledger theme="light" kicker="What holders got paid in" empty="Nothing paid yet."
          rows={s.paidIn.map((p) => ({ label: p.symbol, sub: `${shelfWord(p.shelf)} · ${plural(p.rounds, "round")}`, value: money(p.usd) }))} />
      </Frame>
    ),
    text: (s) => s.paidIn.length
      ? `What PARQUET holders got paid in so far:\n\n${s.paidIn.slice(0, 5).map((p, i) => `${i + 1}. ${p.symbol} (${shelfWord(p.shelf)}): ${money(p.usd)}`).join("\n")}\n\nCreators pick the stocks. Holders get them.${link(s)}`
      : `Nothing paid out yet on PARQUET. Creators pick up to 10 stocks, pre-IPO names or yield tokens for their coin, and holders get paid in them.${link(s)}`,
  },
  {
    id: "leaders", title: "Top coins", blurb: "Coins that have paid their holders the most.", theme: "light",
    render: (s, a) => (
      <Frame a={a} theme="light" blobs="low" panelWidth={760}>
        <Ledger theme="light" kicker="Coins that paid holders the most" empty="No coin has paid yet."
          rows={s.topCoins.filter((c) => c.paidUsd > 0).map((c) => ({ label: `$${c.symbol}`, sub: `${plural(c.holders, "holder")} · ${plural(c.rounds, "round")}`, value: money(c.paidUsd) }))} />
      </Frame>
    ),
    text: (s) => {
      const top = s.topCoins.filter((c) => c.paidUsd > 0).slice(0, 5);
      return top.length
        ? `Top PARQUET coins by rewards paid to holders:\n\n${top.map((c, i) => `${i + 1}. $${c.symbol}: ${money(c.paidUsd)}`).join("\n")}${link(s)}`
        : `No PARQUET coin has paid out yet. Launch one on Ink and its holders get paid in stocks.${link(s)}`;
    },
  },
  {
    id: "movers", title: "Best performers", blurb: "Coins by price change since their first trade.", theme: "dark",
    render: (s, a) => (
      <Frame a={a} theme="dark" blobs="right" panelWidth={760}>
        <Ledger theme="dark" kicker="Price since first trade" empty="No trades yet."
          rows={s.movers.map((c) => ({ label: `$${c.symbol}`, sub: c.protocol === "flywheel" ? `Flywheel · ${c.burnedPct.toFixed(2)}% burned` : `${plural(c.holders, "holder")}`, value: pct(c.changePct!), color: c.changePct! >= 0 ? UP : DOWN }))} />
      </Frame>
    ),
    text: (s) => s.movers.length
      ? `PARQUET coins since their first trade:\n\n${s.movers.slice(0, 5).map((c, i) => `${i + 1}. $${c.symbol}: ${pct(c.changePct!)}`).join("\n")}\n\nPast moves, not a promise.${link(s)}`
      : `No trades yet on PARQUET. Be early.${link(s)}`,
  },
  {
    id: "flywheel", title: "Flywheel", blurb: "Coins that buy themselves back and burn it.", theme: "dark",
    render: (s, a) => {
      const top = s.topCoins.filter((c) => c.protocol === "flywheel").sort((x, y) => y.burnedPct - x.burnedPct)[0];
      return (
        <Frame a={a} theme="dark" blobs="low">
          <Kicker theme="dark">Flywheel coins on Ink</Kicker>
          <Big size={150}>{int(s.flywheelCoins)}</Big>
          <Sub theme="dark">{top ? `Every trade buys the coin back and burns it. $${top.symbol} has burned ${top.burnedPct.toFixed(top.burnedPct < 1 ? 3 : 2)}% of its supply.` : "Every trade buys the coin back and burns it, forever."}</Sub>
        </Frame>
      );
    },
    text: (s) => `${plural(s.flywheelCoins, "Flywheel coin")} on PARQUET.\n\nEvery trade's fee buys the coin back and burns it, so the supply only goes down.${link(s)}`,
  },
];

export const cardById = (id: string) => CARDS.find((c) => c.id === id);
