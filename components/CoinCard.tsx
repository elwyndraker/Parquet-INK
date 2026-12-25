import Link from "next/link";
import { LAUNCHPADS } from "@/lib/launchpads";
import type { PublicRules } from "@/lib/settings";
import type { CoinView } from "@/lib/views";
import { mmss, pct, per100, usd, yearly } from "./format";
import { FlywheelStrip, ProtocolBadge } from "./Protocol";
import { BasketChip, ShelfTag } from "./Shelf";

/** One coin on a grid: who it is, what's on air, how full the pot is. */
export function CoinCard({ c, live, rules }: { c: CoinView; live: { symbol: string; left: number }; rules: PublicRules }) {
  const up = (c.change24h ?? 0) >= 0;
  return (
    <Link href={`/coin/${c.address}`} className="card" style={{ padding: 16 }}>
      <div className="stack" style={{ gap: 12 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          <span className="coin-badge">{c.logo ? <img src={c.logo} alt="" /> : c.name.charAt(0)}</span>
          <span className="grow">
            <span style={{ display: "block", fontWeight: 700, fontSize: 16, overflowWrap: "anywhere", letterSpacing: "-0.02em" }}>{c.name}</span>
            <span className="mono muted small">${c.symbol} · {c.feeBps / 100}% fee · {LAUNCHPADS[c.launchpad].name}</span>
          </span>
          <ProtocolBadge protocol={c.protocol} />
        </div>
        <div className="between">
          <span className="mono small">MC <strong>{usd(c.mcUsd)}</strong></span>
          <span className="mono small" style={{ fontWeight: 700, color: c.change24h === null ? "var(--muted)" : up ? "var(--good)" : "var(--bad)" }}>{pct(c.change24h)}</span>
        </div>
        {c.protocol === "flywheel" ? <FlywheelStrip c={c} minUsd={rules.flywheelUsd} /> : (
          <>
            <div className="onair">
              <span className="live-dot" aria-hidden="true" />
              <span className="small" style={{ fontWeight: 700 }}>On air</span>
              <strong className="grow">{live.symbol}</strong>
              <ShelfTag category={c.categories[live.symbol]} />
              <span className="mono small" suppressHydrationWarning>{mmss(live.left)}</span>
            </div>
            <div className="row" style={{ gap: 5 }}>
              {c.basket.map((s) => <BasketChip key={s} symbol={s} category={c.categories[s]} live={s === live.symbol} icon={c.icons[s]} />)}
            </div>
            <div>
              <div className="kv small" style={{ marginBottom: 6 }}><span style={{ fontWeight: 700 }}>Pot</span><span>{usd(c.potUsd)} / ${rules.payoutUsd}</span></div>
              <div className={`meter ${c.potUsd >= rules.payoutUsd ? "full" : ""}`}><div style={{ width: `${Math.min(100, (c.potUsd / Math.max(rules.payoutUsd, 0.01)) * 100)}%` }} /></div>
            </div>
            <div className="muted small">Paid to holders: <strong style={{ color: "var(--text)" }}>{usd(c.paidUsd)}</strong>
              {c.yield7d.paidUsd > 0 && <> · 7d: <strong style={{ color: "var(--text)" }}>{per100(c.yield7d.per100)}</strong> per $100{c.yield7d.yearlyPct !== null && <> (~{yearly(c.yield7d.yearlyPct)}/yr)</>}</>}
            </div>
          </>
        )}
      </div>
    </Link>
  );
}
