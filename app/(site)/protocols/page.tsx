import type { Metadata } from "next";
import Link from "next/link";
import { Footer } from "@/components/Footer";
import { Goo } from "@/components/Goo";
import { FlywheelIcon } from "@/components/Protocol";
import { usd } from "@/components/format";
import { all, type CoinRow } from "@/lib/db";
import { PROTOCOLS } from "@/lib/protocols";
import { rules } from "@/lib/settings";
import { coinView, protocolStats } from "@/lib/views";
import { ready } from "@/lib/ready";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Protocols",
  description: "Protocols decide what a coin's trading fees do. Flywheel: every trade buys the coin back and burns it forever.",
};

export default async function ProtocolsPage() {
  await ready();
  const R = rules();
  const data = await Promise.all(PROTOCOLS.map(async (p) => {
    const rows = await all<CoinRow>("SELECT * FROM coins WHERE protocol = ? AND status = 'active' ORDER BY LENGTH(burned) DESC, burned DESC LIMIT 4", p.id);
    return { s: await protocolStats(p.id), top: await Promise.all(rows.map((c) => coinView(c))) };
  }));
  const platformPct = (R.splitBps.ops + R.splitBps.gas) / 100;

  return (
    <div className="interior methods">
      <header className="mast">
        <div>
          <span className="network">Fee allocation</span>
          <h1>Protocols</h1>
          <p>Choose where trading fees go when you launch. This choice is permanent.</p>
        </div>
        
      </header>
      <aside className="region" aria-label="About protocols">
        <div className="stack" style={{ gap: 18 }}>

          <div className="row"><span className="chip">Default</span></div>
          <h2>Stock rewards</h2>
          <p>Trading fees buy tokens from your selection on the board. Eligible holders receive them directly in their wallets.</p>
          <ol className="steps">
            <li><span>Pick the reward tokens at launch.</span></li>
            <li><span>Trading fees collect in the coin’s fee wallet.</span></li>
            <li><span>When the payout threshold is met, the pot buys the active token and distributes it to holders.</span></li>
          </ol>
          <Link className="btn" href="/launch">Launch with rewards ↗</Link>
          <Link href="/board">Explore reward tokens →</Link>
        </div>
      </aside>
      <section aria-label="Protocols">
        <div className="stack">
          {PROTOCOLS.map((p, i) => {
            const { s, top } = data[i];
            return (
              <section key={p.id} id={p.id} className="card stack" style={{ padding: 22, gap: 20 }} aria-labelledby={`${p.id}-h`}>
                <div className="row" style={{ gap: 12 }}>
                  <span className="coin-badge" style={{ background: "var(--lav)", color: "var(--on-lav)" }}><FlywheelIcon size={24} /></span>
                  <h2 id={`${p.id}-h`} className="grow" style={{ fontSize: 30 }}>{p.name}</h2>
                  <span className="chip good">{p.status === "live" ? "Live" : "Coming soon"}</span>
                </div>
                <p style={{ margin: 0, fontSize: 22, fontWeight: 600, letterSpacing: "-0.01em" }}>{p.tagline}</p>
                <ol className="steps">{p.steps.map((step) => <li key={step}><span>{step}</span></li>)}</ol>
                <div className="stats" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))" }}>
                  <div className="stat"><div className="k">Coins using it</div><div className="v">{s.coins.toLocaleString()}</div></div>
                  <div className="stat"><div className="k">Buybacks done</div><div className="v">{s.burns.toLocaleString()}</div></div>
                  <div className="stat"><div className="k">Spent buying back</div><div className="v">{usd(s.burnUsd)}</div></div>
                  <div className="stat"><div className="k">Of each pot, burned</div><div className="v">{100 - platformPct}%</div></div>
                </div>
                <div className="notice lav small">
                  <strong>Where the money goes.</strong> Every trade&apos;s fee lands in the coin&apos;s fee wallet in ETH. On a random {R.snapshotGapMinSec / 60}–{R.snapshotGapMaxSec / 60} minute clock,
                  once the pot reaches ${R.flywheelMinUsd}, {100 - platformPct}% of it buys the coin in its Uniswap v4 pool on Ink and burns every token bought; {platformPct}% runs the platform
                  (the same share as stock-reward coins). Every buy and burn is an on-chain transaction, linked on the coin&apos;s page. The buy pays the coin&apos;s own fee too, which flows straight back into the pot.
                </div>
                {top.length > 0 && (
                  <div className="stack" style={{ gap: 10 }}>
                    <h3 style={{ fontSize: 17 }}>Burning the most</h3>
                    <div className="grid-cards">
                      {top.map((c) => (
                        <Link key={c.address} href={`/coin/${c.address}`} className="card" style={{ display: "flex", alignItems: "center", gap: 12, padding: 12, textDecoration: "none", color: "inherit" }}>
                          <span className="coin-badge">{c.logo ? <img src={c.logo} alt="" /> : c.name.charAt(0)}</span>
                          <span style={{ minWidth: 0 }}>
                            <strong style={{ display: "block", overflowWrap: "anywhere" }}>${c.symbol}</strong>
                            <span className="mono small muted">{c.burnedPct.toFixed(c.burnedPct < 1 ? 3 : 2)}% burned</span>
                          </span>
                        </Link>
                      ))}
                    </div>
                  </div>
                )}
                <div className="row" style={{ gap: 14 }}>
                  <Goo><Link className="btn" data-goo="lav" href={`/launch?protocol=${p.id}`}>Launch with {p.name}</Link></Goo>
                  <span className="muted small">Paired with ETH · fee {R.projectFeeOptions.map((b) => `${b / 100}%`).join(", ")}, your pick · no stock rewards on these coins</span>
                </div>
              </section>
            );
          })}

        </div>
      </section>
      <Footer />
    </div>
  );
}
