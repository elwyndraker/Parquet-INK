import type { CoinView } from "@/lib/views";
import { compact, usd } from "./format";

/** Two arrows chasing each other: the buyback → burn → scarcer → more trading loop. */
export function FlywheelIcon({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ flex: "none" }}>
      <path d="M20 12a8 8 0 0 1-13.7 5.6" />
      <path d="M4 12a8 8 0 0 1 13.7-5.6" />
      <path d="M17.7 2.6v4h-4" />
      <path d="M6.3 21.4v-4h4" />
    </svg>
  );
}

export function ProtocolBadge({ protocol }: { protocol: string }) {
  if (protocol !== "flywheel") return null;
  return <span className="chip" title="Flywheel protocol: fees buy this coin back and burn it" style={{ background: "var(--text)", color: "var(--panel)" }}><FlywheelIcon size={13} /> Flywheel</span>;
}

/** Replaces the "on air" block on coin cards for Flywheel coins. */
export function FlywheelStrip({ c, minUsd }: { c: CoinView; minUsd: number }) {
  return (
    <>
      <div className="onair" style={{ background: "var(--soft)" }}>
        <FlywheelIcon />
        <span className="grow">Buys back &amp; burns <strong>${c.symbol}</strong></span>
        <span className="mono small">{c.burnedPct.toFixed(c.burnedPct < 1 ? 3 : 2)}% burned</span>
      </div>
      <div>
        <div className="kv small" style={{ marginBottom: 6 }}><span>Next buyback</span><span>{usd(c.potUsd)} / ${minUsd}</span></div>
        <div className={`meter ${c.potUsd >= minUsd ? "full" : ""}`}><div style={{ width: `${Math.min(100, (c.potUsd / Math.max(minUsd, 0.01)) * 100)}%` }} /></div>
      </div>
      <div className="muted small">Burned {compact(c.burned)} ${c.symbol} with {usd(c.burnUsd)} of fees</div>
    </>
  );
}
