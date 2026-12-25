import Link from "next/link";
import { ago } from "@/components/format";
import { requireAdmin } from "@/lib/admin/auth";
import { events } from "@/lib/admin/data";

export const metadata = { title: "Logs" };

export default async function LogsPage({ searchParams }: { searchParams: Promise<{ level?: string }> }) {
  await requireAdmin();
  const { level } = await searchParams;
  const rows = await events(level, 300);
  return (
    <div className="panes fill" style={{ gridTemplateColumns: "1fr" }}>
      <section className="pane">
        <div className="pane-head">
          <h2>Logs</h2>
          <div className="pill-group">
            {[["", "All"], ["error", "Errors"], ["warn", "Warnings"], ["info", "Info"]].map(([k, l]) => (
              <Link key={k} href={k ? `/logs?level=${k}` : "/logs"} className="pill" aria-pressed={(level ?? "") === k} style={{ textDecoration: "none" }}>{l}</Link>
            ))}
          </div>
        </div>
        <div className="pane-in">
          <div className="card"><div className="table-wrap"><table className="t">
            <thead><tr><th style={{ width: 90 }}>Level</th><th>Message</th><th style={{ width: 110 }}>When</th></tr></thead>
            <tbody>
              {rows.length === 0 && <tr><td colSpan={3} className="muted">Nothing logged yet.</td></tr>}
              {rows.map((r) => (
                <tr key={r.id}>
                  <td><span className={`chip ${r.level === "error" ? "bad" : r.level === "warn" ? "on" : ""}`}>{r.level}</span></td>
                  <td className="small" style={{ overflowWrap: "anywhere" }}>{r.message}</td>
                  <td className="muted small" title={new Date(r.ts * 1000).toISOString()}>{ago(r.ts)}</td>
                </tr>
              ))}
            </tbody>
          </table></div></div>
        </div>
      </section>
    </div>
  );
}
