import Link from "next/link";
import { Footer } from "@/components/Footer";
import { FlywheelIcon } from "@/components/Protocol";
import { SHELVES, shelfOf, type ShelfId } from "@/components/Shelf";
import { TopCoins } from "@/components/TopCoins";
import { ago, usd } from "@/components/format";
import { xUrl } from "@/lib/config";
import { publicRules } from "@/lib/settings";
import { offeredTokens } from "@/lib/tokens";
import { listCoins, rounds, stats } from "@/lib/views";
import { ready } from "@/lib/ready";

export const dynamic = "force-dynamic";

export default async function Home() {
  await ready();
  const pr = publicRules();
  const x = xUrl();
  const [coins, s, recent, offered] = await Promise.all([listCoins(), stats(), rounds("WHERE r.status = 'done'"), offeredTokens()]);
  const shelves = (Object.keys(SHELVES) as ShelfId[]).map((id) => {
    const tokens = offered.filter((t) => shelfOf(t.category) === id);
    const symbols = new Set(tokens.map((t) => t.symbol));
    return { id, tokens, coins: coins.filter((c) => c.basket.some((b) => symbols.has(b))).length };
  });

  return (
    <>
      <section className="landing" aria-labelledby="hero-h">
        <div className="cover">
          <div>
            <h1 id="hero-h">Own an asset that&nbsp;captures protocol revenue.</h1>
            <p>Launch a coin that uses trading fees to buy tokenized stocks and send them to eligible holders on Ink.</p>
            <div className="actions">
              <Link href="/launch">Launch a coin ↗</Link>
              <Link href="/coins">Browse coins</Link>
              {x && (
                <a className="x-link" href={x} target="_blank" rel="noopener noreferrer" aria-label="PARQUET on X">
                  <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true"><path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" /></svg>
                </a>
              )}
            </div>
          </div>
          <img className="stack-art" src="/stack.svg" alt="" fetchPriority="high" />
        </div>
        <div className="ribbon">
          <Link href="/docs">Network<b>Ink mainnet</b></Link>
          <Link href="/transparency">Funding source<b>Trading fees</b></Link>
          <Link href="/rewards">Holder rewards<b>Tokenized stocks</b></Link>
          <Link href="/protocols">Flywheel<b>Buyback &amp; burn</b></Link>
        </div>
      </section>
      <div className="overview">
          <div className="stats">
            <div className="stat"><div className="k">Paid to holders</div><div className="v">{usd(s.paidUsd)}</div></div>
            <div className="stat"><div className="k">Holders paid</div><div className="v">{s.holdersPaid.toLocaleString()}</div></div>
            <div className="stat"><div className="k">Coins launched</div><div className="v">{s.coins.toLocaleString()}</div></div>
            <div className="stat"><div className="k">Payout checks</div><div className="v" style={{ fontSize: 18 }}>every {pr.snapshotText}</div></div>
          </div>
      </div>
      <div className="panes c2e">
      <section className="pane" aria-labelledby="how-h">
        <div className="pane-head"><h2 id="how-h">How it works</h2><Link className="small" href="/docs">Read the docs →</Link></div>
        <div className="pane-in stack" style={{ gap: 22 }}>
          <ol className="steps">
            <li><span><strong>Launch a coin</strong> on Krakt or Hookit, two launchpads on Ink. It trades in its own Uniswap v4 pool from the first block, paired with ETH.</span></li>
            <li><span><strong>Every trade pays its fee</strong> (set at launch) in ETH to the coin&apos;s own fee wallet. That&apos;s the pot.</span></li>
            <li><span><strong>Pick what it pays in:</strong> up to {pr.maxBasket} stocks, pre-IPO names, yield tokens or crypto. They take turns being on air, five minutes each.</span></li>
            <li><span><strong>Every {pr.snapshotText}</strong>, if the pot holds ${pr.payoutUsd}+, it buys whatever is on air and sends it to everyone holding ${pr.minHolderUsd}+ of the coin.</span></li>
          </ol>

          <div className="between"><h3>On the board</h3><Link className="small" href="/board">See every reward →</Link></div>
          <div className="stack" style={{ gap: 10 }}>
            {shelves.map(({ id, tokens, coins: n }) => {
              const sh = SHELVES[id];
              return (
                <Link key={id} href={`/board#${id}`} className="card" style={{ padding: 16 }}>
                  <div className="between" style={{ marginBottom: 8 }}>
                    <span style={{ display: "flex", alignItems: "center", gap: 8, fontWeight: 700, fontSize: 17 }}><span className="dot" style={{ background: sh.color, width: 10, height: 10 }} />{sh.label}</span>
                    <span className="mono small muted">{tokens.length} listed · {n} {n === 1 ? "coin" : "coins"}</span>
                  </div>
                  <p className="muted small" style={{ margin: "0 0 10px" }}>{sh.blurb}</p>
                  <div className="row" style={{ gap: 5 }}>
                    {tokens.slice(0, 7).map((t) => <span key={t.symbol} className="chip">{t.icon && <img src={t.icon} alt="" />}{t.symbol}</span>)}
                    {tokens.length > 7 && <span className="chip line">+{tokens.length - 7}</span>}
                  </div>
                </Link>
              );
            })}
          </div>

          <Link href="/protocols" className="card lav" style={{ padding: 18 }}>
            <div className="row" style={{ gap: 10, marginBottom: 6 }}><FlywheelIcon size={20} /><strong>Or turn on the Flywheel</strong></div>
            <span className="muted small">Instead of paying holders, every trade&apos;s fee buys the coin back and burns it, forever. Pick it when you launch.</span>
          </Link>
        </div>
      </section>

      <section className="pane" aria-labelledby="live-h">
        <div className="pane-head"><h2 id="live-h"><span className="live-dot" style={{ display: "inline-block", marginRight: 8 }} aria-hidden="true" />Top coins</h2><Link className="small" href="/coins">All {coins.length} →</Link></div>
        <div className="pane-in stack" style={{ gap: 22 }}>
          <TopCoins initial={coins} rules={pr} />
          <h3>Latest payouts</h3>
          {recent.length === 0 ? (
            <div className="well muted small">Payouts show up here the moment they&apos;re sent, each with its transactions as proof.</div>
          ) : (
            <div className="stack" style={{ gap: 6 }}>
              {recent.slice(0, 10).map((r) => (
                <Link key={r.id} href={`/coin/${r.coin}`} className="card" style={{ padding: "10px 14px" }}>
                  <div className="between small">
                    <span><strong>{r.coinSymbol}</strong> paid <strong>{r.amount} {r.stock}</strong> to {r.paid} holders</span>
                    <span className="muted">{usd(r.usd)} · {ago(r.ts)}</span>
                  </div>
                </Link>
              ))}
            </div>
          )}
          <Footer />
        </div>
      </section>
      </div>
    </>
  );
}
