import { EXPLORER } from "@/components/format";
import { requireAdmin } from "@/lib/admin/auth";
import { allWallets, type WalletRow } from "@/lib/admin/data";
import { CopyText } from "../share/CopyText";

export const metadata = { title: "Wallets" };

function Table({ rows, use }: { rows: WalletRow[]; use: string }) {
  return (
    <div className="card"><div className="table-wrap"><table className="t">
      <thead><tr><th>Wallet</th><th>Address</th><th>ETH</th><th>{use}</th></tr></thead>
      <tbody>
        {rows.length === 0 && <tr><td colSpan={4} className="muted">Appears once the worker has started.</td></tr>}
        {rows.map((w) => (
          <tr key={w.name}>
            <td style={{ whiteSpace: "nowrap" }}>{w.name}</td>
            <td className="mono">
              {w.address ? (
                <span className="row" style={{ gap: 10, flexWrap: "nowrap" }}>
                  <a href={`${EXPLORER}/address/${w.address}`} target="_blank" rel="noreferrer">{w.address}</a>
                  <CopyText text={w.address} label="Copy" className="btn sm ghost" name={`${w.name} address`} />
                </span>
              ) : <span className="muted">worker hasn&apos;t started</span>}
            </td>
            <td className="mono">{w.eth === null ? "—" : w.eth.toFixed(5)}</td>
            <td className="small muted">{w.purpose}</td>
          </tr>
        ))}
      </tbody>
    </table></div></div>
  );
}

export default async function WalletsPage() {
  await requireAdmin();
  const { system, fee } = await allWallets();
  return (
    <div className="panes fill" style={{ gridTemplateColumns: "1fr" }}>
      <section className="pane">
        <div className="pane-in stack" style={{ gap: 18 }}>
          <h1 style={{ fontSize: "clamp(28px, 3vw, 40px)" }}>Wallets</h1>
          <p className="muted small" style={{ margin: 0 }}>Every address the worker controls on Ink. Only addresses are shown here, never keys.</p>
          <h2>System wallets ({system.length})</h2>
          <Table rows={system} use="Purpose" />
          <h2>Fee wallets ({fee.length}), one per coin</h2>
          <Table rows={fee} use="Used by" />
        </div>
      </section>
    </div>
  );
}
