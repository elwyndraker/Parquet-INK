import { ago, usd } from "@/components/format";
import { requireAdmin } from "@/lib/admin/auth";
import { recentRounds } from "@/lib/admin/data";
import { all } from "@/lib/db";

export const metadata = { title: "Rounds" };

export default async function RoundsPage() {
  await requireAdmin();
  const [rounds, launches] = await Promise.all([
    recentRounds(150),
    all<{ id: number; status: string; creator: string; data: string; error: string | null; attempts: number; created_at: number; coin: string | null }>(
      "SELECT id, status, creator, data, error, attempts, created_at, coin FROM launches ORDER BY id DESC LIMIT 60"),
  ]);
  return (
    <div className="panes c2 fill">
      <section className="pane">
        <div className="pane-head"><h2>Payout rounds</h2><span className="muted small">latest 150</span></div>
        <div className="pane-in">
          <div className="card"><div className="table-wrap"><table className="t" style={{ minWidth: 640 }}>
            <thead><tr><th>#</th><th>Coin</th><th>Token</th><th>USD</th><th>Paid / eligible</th><th>Status</th><th>When</th></tr></thead>
            <tbody>
              {rounds.length === 0 && <tr><td colSpan={7} className="muted">No rounds yet.</td></tr>}
              {rounds.map((r) => (
                <tr key={r.id}>
                  <td className="mono">{r.id}</td><td>${r.symbol}</td><td><span className="chip">{r.stock}</span></td>
                  <td className="mono">{r.usd === null ? "—" : usd(r.usd)}</td><td>{r.paid} / {r.eligible}{r.withheld ? ` (${r.withheld} skipped)` : ""}</td>
                  <td><span className={`chip ${r.status === "done" ? "good" : r.status === "failed" ? "bad" : ""}`}>{r.status}</span>{r.error && <div className="small" style={{ color: "var(--bad)", maxWidth: 260, overflowWrap: "anywhere" }}>{r.error}</div>}</td>
                  <td className="muted">{ago(r.snapshot_ts)}</td>
                </tr>
              ))}
            </tbody>
          </table></div></div>
        </div>
      </section>
      <section className="pane">
        <div className="pane-head"><h2>Launches</h2><span className="muted small">latest 60</span></div>
        <div className="pane-in">
          <div className="card"><div className="table-wrap"><table className="t" style={{ minWidth: 520 }}>
            <thead><tr><th>#</th><th>Coin</th><th>Status</th><th>Tries</th><th>When</th></tr></thead>
            <tbody>
              {launches.length === 0 && <tr><td colSpan={5} className="muted">No launches yet.</td></tr>}
              {launches.map((l) => (
                <tr key={l.id}>
                  <td className="mono">{l.id}</td><td>${JSON.parse(l.data).symbol}</td>
                  <td><span className={`chip ${l.status === "done" ? "good" : l.status === "refunded" || l.status === "refunding" ? "bad" : ""}`}>{l.status}</span>{l.error && <div className="small" style={{ color: "var(--bad)", maxWidth: 260, overflowWrap: "anywhere" }}>{l.error}</div>}</td>
                  <td>{l.attempts}</td><td className="muted">{ago(l.created_at)}</td>
                </tr>
              ))}
            </tbody>
          </table></div></div>
        </div>
      </section>
    </div>
  );
}
