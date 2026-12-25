export function usd(n: number): string {
  if (!Number.isFinite(n)) return "—";
  if (n >= 1e9) return `$${(n / 1e9).toFixed(2)}B`;
  if (n >= 1e6) return `$${(n / 1e6).toFixed(2)}M`;
  if (n >= 1e3) return `$${(n / 1e3).toFixed(1)}k`;
  if (n >= 1) return `$${n.toFixed(2)}`;
  if (n === 0) return "$0";
  return `$${n.toPrecision(3)}`;
}

export function price(n: number): string {
  if (!n) return "—";
  if (n >= 1) return `$${n.toFixed(4)}`;
  return `$${n.toFixed(Math.min(12, Math.max(4, 2 - Math.floor(Math.log10(n)) + 2)))}`;
}

export const pct = (n: number | null) => (n === null ? "—" : `${n >= 0 ? "+" : ""}${n.toFixed(1)}%`);
export const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;
export const EXPLORER = "https://explorer.inkonchain.com";

export function ago(ts: number): string {
  const s = Math.max(0, Math.floor(Date.now() / 1000) - ts);
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86400)}d ago`;
}

export const mmss = (s: number) => `${Math.floor(Math.max(0, s) / 60)}:${String(Math.max(0, s) % 60).padStart(2, "0")}`;

/** "$2.50" earned per $100 held. */
export const per100 = (n: number) => (n >= 0.01 || n === 0 ? `$${n.toFixed(2)}` : "<$0.01");
/** Yearly pace as a percent; capped so a hot week on a tiny coin doesn't print 6 digits. */
export const yearly = (n: number | null) => (n === null ? "—" : n > 999 ? ">999%" : `${n.toFixed(n < 10 ? 1 : 0)}%`);
export const compact = (n: number) => (n >= 1e9 ? `${(n / 1e9).toFixed(2)}B` : n >= 1e6 ? `${(n / 1e6).toFixed(2)}M` : n >= 1e3 ? `${(n / 1e3).toFixed(1)}K` : n.toFixed(0));
export const trimNum = (s: string, dp = 6) => { const [i, f = ""] = s.split("."); const ff = f.slice(0, dp).replace(/0+$/, ""); return ff ? `${i}.${ff}` : i; };

/** Which basket entry is on air (5-minute turns from launch). Same clock as lib/turns.ts. */
export function liveNow(basket: string[], launchedAt: number, nowSec: number, turnSec = 300) {
  if (!basket.length) return { symbol: "", index: -1, left: 0 };
  const elapsed = Math.max(0, nowSec - launchedAt);
  const turn = Math.floor(elapsed / turnSec);
  return { symbol: basket[turn % basket.length], index: turn % basket.length, left: (turn + 1) * turnSec - elapsed };
}
