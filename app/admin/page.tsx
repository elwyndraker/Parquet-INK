import { Done, Problem } from "@/components/Problem";
import { ago, short, usd } from "@/components/format";
import { requireAdmin } from "@/lib/admin/auth";
import { overview } from "@/lib/admin/data";
import { SITE_URL } from "@/lib/config";
import { ready } from "@/lib/ready";
import { endPreviewsAction, holdCoinAction, previewAction, setComingSoonAction, setPausedAction, snapshotNowAction } from "./actions";

export const metadata = { title: "Overview" };

export default async function Overview({ searchParams }: { searchParams: Promise<{ ok?: string; e?: string }> }) {
  await requireAdmin();
  await ready();
  const { ok, e } = await searchParams;
  const o = await overview();
  const launches = Object.fromEntries(o.launches.map((l) => [l.status, Number(l.n)]));
  const workerOk = o.worker.seenAgo !== null && o.worker.seenAgo < 120;

  return (
    <div className="panes c2 fill">
      <section className="pane" aria-label="Status">
        <div className="pane-in stack" style={{ gap: 18 }}>
          <h1 style={{ fontSize: "clamp(28px, 3vw, 40px)" }}>Overview</h1>
          <Problem message={e} /><Done message={ok} />
          {o.problems.length > 0 && (
            <div className="notice bad stack" role="alert" style={{ gap: 6 }}>
              <strong>Needs attention</strong>
              {o.problems.map((p) => <div key={p} className="small" style={{ overflowWrap: "anywhere" }}>{p}</div>)}
            </div>
          )}

          <section className={`card stack ${o.comingSoon ? "lav" : ""}`} style={{ padding: 18 }} aria-label="Coming soon">
            <div className="between">
              <h2 style={{ fontSize: 18 }}>Coming soon</h2>
              <span className={`chip ${o.comingSoon ? "on" : "good"}`}>{o.comingSoon ? "On: site hidden" : "Off: site open"}</span>
            </div>
            <p className="small" style={{ margin: 0 }}>
              {o.comingSoon
                ? "Every visitor sees only the Coming soon screen. No page, data or API response of the real site is sent to them."
                : "The public site is open to everyone."} Takes effect within a few seconds, no redeploy. This admin panel is never blocked.
            </p>
            <div className="row" style={{ gap: 8 }}>
              <form action={setComingSoonAction}>
                <input type="hidden" name="on" value={String(!o.comingSoon)} />
                <button className={`btn ${o.comingSoon ? "" : "dark"}`}>{o.comingSoon ? "Turn off: open the site" : "Turn on: hide the site"}</button>
              </form>
              {o.comingSoon && (
                <>
                  <form action={previewAction}><button className="btn soft">Preview the real site</button></form>
                  <form action={endPreviewsAction}><button className="btn ghost">End all previews</button></form>
                </>
              )}
            </div>
            {o.comingSoon && <div className="muted small">Preview opens {SITE_URL} in this browser for 12 hours with a signed pass. Nobody else can see it.</div>}
          </section>

          <div className="stats" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))" }}>
            <div className="stat"><div className="k">Worker</div><div className="v" style={{ color: workerOk ? "var(--good)" : "var(--bad)", fontSize: 18 }}>{o.worker.seenAgo === null ? "never ran" : workerOk ? "running" : `quiet ${Math.round(o.worker.seenAgo / 60)} min`}</div></div>
            <div className="stat"><div className="k">Paid out</div><div className="v">{usd(o.rounds.usd)}</div></div>
            <div className="stat"><div className="k">Rounds</div><div className="v">{o.rounds.done}</div><div className="small muted">{o.rounds.open} open · {o.rounds.failed} failed</div></div>
            <div className="stat"><div className="k">Errors, 24h</div><div className="v" style={{ color: o.errors24h ? "var(--bad)" : undefined }}>{o.errors24h}</div></div>
            <div className="stat"><div className="k">Fee wallets used</div><div className="v">{o.feeWallets.used} / {o.feeWallets.total}</div></div>
            <div className="stat"><div className="k">Launches</div><div className="v">{launches.done ?? 0}</div><div className="small muted">{(launches.awaiting_payment ?? 0) + (launches.paid ?? 0) + (launches.launched ?? 0)} in progress · {launches.refunded ?? 0} refunded</div></div>
          </div>

          <section className={`card stack ${o.worker.paused ? "lav" : ""}`} style={{ padding: 18 }} aria-label="Pause">
            <div className="between"><h2 style={{ fontSize: 18 }}>Payouts and launches</h2><span className={`chip ${o.worker.paused ? "bad" : "good"}`}>{o.worker.paused ? "Paused" : "Running"}</span></div>
            <p className="small muted" style={{ margin: 0 }}>Pausing stops new rounds, buybacks and launches for every coin. Fees keep being collected, and rounds already sending finish.</p>
            <form action={setPausedAction}>
              <input type="hidden" name="paused" value={String(!o.worker.paused)} />
              <button className={`btn ${o.worker.paused ? "" : "sell"}`}>{o.worker.paused ? "Resume" : "Pause everything"}</button>
            </form>
          </section>

          <section className="card" aria-label="System wallets">
            <div className="pane-head" style={{ position: "static" }}><h2>System wallets</h2></div>
            <div className="table-wrap"><table className="t">
              <thead><tr><th>Wallet</th><th>Address</th><th>ETH</th></tr></thead>
              <tbody>
                {o.wallets.map((w) => (
                  <tr key={w.name}>
                    <td>{w.name}</td>
                    <td className="mono">{w.address ? <a href={`${o.explorer}/address/${w.address}`} target="_blank" rel="noreferrer">{short(w.address)}</a> : <span className="muted">worker hasn&apos;t started</span>}</td>
                    <td className="mono" style={{ color: w.low ? "var(--bad)" : undefined }}>{w.eth === null ? "—" : w.eth.toFixed(5)}{w.low ? " low" : ""}</td>
                  </tr>
                ))}
              </tbody>
            </table></div>
          </section>
        </div>
      </section>

      <section className="pane" aria-label="Coins">
        <div className="pane-head"><h2>Coins ({o.coins.length})</h2></div>
        <div className="pane-in stack" style={{ gap: 10 }}>
          {o.coins.length === 0 && <div className="well muted">No coins launched yet.</div>}
          {o.coins.map((c) => (
            <div key={c.address} className="card stack" style={{ padding: 14, gap: 8 }}>
              <div className="between">
                <div>
                  <strong>${c.symbol}</strong> <span className="muted small">{c.name}</span>
                  <div className="mono small muted">{c.launchpad} · {c.protocol} · {c.feeBps / 100}% fee · {c.status}{c.held ? " · ON HOLD" : ""}</div>
                </div>
                <a className="mono small" href={`${SITE_URL}/coin/${c.address}`} target="_blank" rel="noreferrer">{short(c.address)} ↗</a>
              </div>
              <div className="row small" style={{ gap: 14 }}>
                <span>Pot <strong>{usd(c.potUsd)}</strong></span>
                <span>Paid <strong>{usd(c.paidUsd)}</strong></span>
                <span>Next snapshot {c.nextSnapshotIn > 0 ? `in ${Math.ceil(c.nextSnapshotIn / 60)} min` : "due"}</span>
                <span style={{ color: c.feeWalletLow ? "var(--bad)" : undefined }}>Fee wallet <a className="mono" href={`${o.explorer}/address/${c.feeWallet}`} target="_blank" rel="noreferrer">{short(c.feeWallet)}</a> {c.feeWalletEth === null ? "" : `${c.feeWalletEth.toFixed(5)} ETH`}{c.feeWalletLow ? " (low)" : ""}</span>
              </div>
              <div className="row" style={{ gap: 6 }}>
                <form action={holdCoinAction}>
                  <input type="hidden" name="coin" value={c.address} /><input type="hidden" name="hold" value={String(!c.held)} />
                  <button className="btn sm ghost">{c.held ? "Resume payouts" : "Hold payouts"}</button>
                </form>
                <form action={snapshotNowAction}>
                  <input type="hidden" name="coin" value={c.address} />
                  <button className="btn sm soft">Snapshot now</button>
                </form>
              </div>
            </div>
          ))}
          <div className="muted small">Updated {ago(Math.floor(Date.now() / 1000))}. Reload for fresh numbers.</div>
        </div>
      </section>
    </div>
  );
}
