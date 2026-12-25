/**
 * Horizontal bars for one measure: one hue, no legend (the title names it).
 * Value labels sit beside each bar; hover shows the exact figures.
 */
export function BarList({ rows, format }: { rows: { label: string; value: number; detail?: string }[]; format: (n: number) => string }) {
  const max = Math.max(...rows.map((r) => r.value), 0);
  if (!rows.length) return <div className="muted small">Nothing yet.</div>;
  return (
    <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 10 }}>
      {rows.map((r) => (
        <li key={r.label} title={`${r.label}: ${format(r.value)}${r.detail ? ` · ${r.detail}` : ""}`} style={{ display: "grid", gridTemplateColumns: "84px minmax(0, 1fr) 84px", alignItems: "center", gap: 10 }}>
          <span className="small" style={{ fontWeight: 700, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{r.label}</span>
          <span className="bar-track"><span className="bar-fill" style={{ width: `${max ? Math.max(1, (r.value / max) * 100) : 0}%` }} /></span>
          <span className="mono small" style={{ textAlign: "right" }}>{format(r.value)}</span>
        </li>
      ))}
    </ul>
  );
}

/** Vertical bars over time (one series). Every day is shown, including zero days. */
export function DailyBars({ days, format }: { days: { day: number; usd: number; rounds: number }[]; format: (n: number) => string }) {
  const max = Math.max(...days.map((d) => d.usd), 0);
  const label = (t: number) => new Date(t * 1000).toLocaleDateString(undefined, { month: "short", day: "numeric" });
  if (!days.length) return <div className="muted small">Nothing yet.</div>;
  return (
    <div>
      <div style={{ display: "flex", alignItems: "flex-end", gap: 5, height: 160, borderBottom: "1px solid var(--line-2)", padding: "0 2px" }}>
        {days.map((d) => (
          <div key={d.day} title={`${label(d.day)}: ${format(d.usd)} in ${d.rounds} rounds`} style={{ flex: "1 1 0", height: "100%", display: "flex", alignItems: "flex-end" }}>
            <div className="bar-fill" style={{ width: "100%", height: `${max ? Math.max(d.usd > 0 ? 3 : 0, (d.usd / max) * 100) : 0}%`, borderRadius: "8px 8px 2px 2px" }} />
          </div>
        ))}
      </div>
      <div className="mono muted" style={{ display: "flex", justifyContent: "space-between", fontSize: 12, marginTop: 6 }}>
        <span>{label(days[0].day)}</span><span>{label(days[days.length - 1].day)}</span>
      </div>
    </div>
  );
}
