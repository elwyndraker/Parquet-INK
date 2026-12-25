import Link from "next/link";
import { BarList, DailyBars } from "@/components/BarList";
import { Footer } from "@/components/Footer";
import { ago, EXPLORER, short, usd } from "@/components/format";
import { all } from "@/lib/db";
import { dashboard } from "@/lib/dashboard";
import { rounds } from "@/lib/views";
import { rules } from "@/lib/settings";
import { ready } from "@/lib/ready";

export const dynamic = "force-dynamic";
export const metadata = { title: "Transparency", description: "Every reward, fee and trade on Ink, live from the chain." };

export default async function TransparencyPage() {
  await ready();
  const [d, list, wallets, system] = await Promise.all([
    dashboard(),
    rounds(),
    all<{ idx: number; address: string; coin: string | null; symbol: string | null }>("SELECT w.idx, w.address, w.coin, c.symbol FROM wallets w JOIN coins c ON c.address = w.coin ORDER BY w.idx"),
    all<{ key: string; value: string }>("SELECT key, value FROM config WHERE key LIKE 'system:%' ORDER BY key"),
  ]);
  const sys = Object.fromEntries(system.filter((r) => r.key !== "system:Deployer").map((r) => [`${r.key.slice(7)} wallet`, r.value]));
  const bps = rules().splitBps;
  const pct = (b: number) => `${b / 100}%`;

  return (
    <div className="interior ledger">
      <header className="mast">
        <div>
          <span className="network">On-chain activity</span>
          <h1>Transparency</h1>
          <p>Follow trading fees from each coin’s wallet to holder payouts. Dollar values use current prices.</p>
        </div>
        <div className="total" style={{ padding: 22 }}>
            <div className="small" style={{ fontWeight: 700 }}>Rewards sent to holders</div>
            <div className="big-num" style={{ fontSize: "clamp(40px, 5vw, 64px)" }}>{usd(d.rewardsUsd)}</div>
            <div className="small">{d.roundsDone.toLocaleString()} rounds · {d.payoutsSent.toLocaleString()} transfers · {d.holdersPaid.toLocaleString()} holders</div>
          </div>
      </header>
      <section className="region" aria-label="Numbers">
        <div className="stack" style={{ gap: 22 }}>

          <div className="stats" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))" }}>
            <Tile k="Fees collected" v={usd(d.feesUsd)} />
            <Tile k="Trading volume" v={usd(d.volumeUsd)} sub={`${usd(d.volume24hUsd)} in 24h`} />
            <Tile k="Trades" v={d.trades.toLocaleString()} sub={`${d.trades24h.toLocaleString()} in 24h`} />
            <Tile k="Coins launched" v={d.coins.toLocaleString()} />
            <Tile k="Waiting in pots" v={usd(d.pendingPotsUsd)} sub={`+ ${usd(d.carriedUsd)} rolled over`} />
          </div>
          <section className="card stack" style={{ padding: 18 }}>
            <h2 style={{ fontSize: 17 }}>Rewards per day, last 14 days</h2>
            <DailyBars days={d.daily} format={usd} />
          </section>
          <section className="card stack" style={{ padding: 18 }}>
            <h2 style={{ fontSize: 17 }}>Rewards by token</h2>
            <BarList rows={d.byStock.map((s) => ({ label: s.symbol, value: s.usd, detail: `${s.amount.toPrecision(5)} ${s.symbol} over ${s.rounds} rounds` }))} format={usd} />
          </section>
          <section className="card stack" style={{ padding: 18 }}>
            <h2 style={{ fontSize: 17 }}>Where every pot went</h2>
            <p className="muted small" style={{ margin: 0 }}>Each paying round splits its pot: holders {pct(bps.holders)}, ops {pct(bps.ops)}, buyback {pct(bps.buyback)}, protocol fee {pct(bps.gas)}. The creator gets nothing from it.</p>
            <BarList rows={[
              { label: "Holders", value: d.split.holders, detail: pct(bps.holders) },
              { label: "Ops", value: d.split.ops, detail: pct(bps.ops) },
              { label: "Buyback", value: d.split.buyback, detail: pct(bps.buyback) },
              { label: "Protocol", value: d.split.gas, detail: pct(bps.gas) },
            ]} format={usd} />
          </section>
        </div>
      </section>

      <section className="region" aria-label="Records">
        <div className="stack" style={{ gap: 22 }}>
          <section className="card">
            <div className="section-title" style={{ position: "static" }}><h2>Top paying coins</h2></div>
            <div className="table-wrap"><table className="t">
              <thead><tr><th>Coin</th><th>Rounds</th><th>Paid</th></tr></thead>
              <tbody>
                {d.topCoins.length === 0 && <tr><td colSpan={3} className="muted">No coins yet.</td></tr>}
                {d.topCoins.map((c) => <tr key={c.address}><td><Link href={`/coin/${c.address}`}>${c.symbol}</Link></td><td>{c.rounds}</td><td className="mono">{usd(c.paidUsd)}</td></tr>)}
              </tbody>
            </table></div>
          </section>
          <section className="card">
            <div className="section-title" style={{ position: "static" }}><h2>All payout rounds</h2></div>
            <div className="table-wrap"><table className="t" style={{ minWidth: 680 }}>
              <thead><tr><th>#</th><th>Coin</th><th>Paid in</th><th>Amount</th><th>Paid / eligible</th><th>Status</th><th>When</th><th>Txs</th></tr></thead>
              <tbody>
                {list.length === 0 && <tr><td colSpan={8} className="muted">No rounds yet.</td></tr>}
                {list.map((r) => (
                  <tr key={r.id}>
                    <td className="mono">{r.id}</td>
                    <td><Link href={`/coin/${r.coin}`}>${r.coinSymbol}</Link></td>
                    <td><span className="chip">{r.stock}</span></td>
                    <td className="mono">{r.amount} {r.usd ? `(${usd(r.usd)})` : ""}</td>
                    <td>{r.paid} / {r.eligible}</td>
                    <td>{r.status}</td>
                    <td className="muted">{ago(r.ts)}</td>
                    <td>{r.txs.map((h, i) => <a key={h} href={`${EXPLORER}/tx/${h}`} target="_blank" rel="noreferrer" style={{ marginRight: 6 }}>{i + 1}</a>)}</td>
                  </tr>
                ))}
              </tbody>
            </table></div>
          </section>
          <section className="card">
            <div className="section-title" style={{ position: "static" }}><h2>Wallets</h2></div>
            <div className="table-wrap"><table className="t">
              <thead><tr><th>What</th><th>Address</th></tr></thead>
              <tbody>
                {Object.entries(sys).map(([k, a]) => <tr key={k}><td>{k}</td><td className="mono"><a href={`${EXPLORER}/address/${a}`} target="_blank" rel="noreferrer">{short(a)}</a></td></tr>)}
                {wallets.map((w) => <tr key={w.idx}><td>Fee wallet of {w.symbol ? <Link href={`/coin/${w.coin}`}>${w.symbol}</Link> : "—"}</td><td className="mono"><a href={`${EXPLORER}/address/${w.address}`} target="_blank" rel="noreferrer">{short(w.address)}</a></td></tr>)}
                {wallets.length === 0 && !Object.keys(sys).length && <tr><td colSpan={2} className="muted">None yet.</td></tr>}
              </tbody>
            </table></div>
          </section>
          <Footer />
        </div>
      </section>
    </div>
  );
}

function Tile({ k, v, sub }: { k: string; v: string; sub?: string }) {
  return <div className="stat"><div className="k">{k}</div><div className="v">{v}</div>{sub && <div className="mono small muted">{sub}</div>}</div>;
}
