"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { formatUnits } from "viem";
import { LAUNCHPADS } from "@/lib/launchpads";
import { protocolInfo } from "@/lib/protocols";
import type { PublicRules } from "@/lib/settings";
import type { BurnView, CoinView, RoundView } from "@/lib/views";
import { Footer } from "./Footer";
import { ago, compact, EXPLORER, liveNow, mmss, pct, per100, price, short, trimNum, usd, yearly } from "./format";
import { PriceChart, type Candle } from "./PriceChart";
import { FlywheelIcon, ProtocolBadge } from "./Protocol";
import { BasketChip, SHELVES, shelfOf, ShelfTag } from "./Shelf";
import { TradeBox } from "./TradeBox";
import { useWallet } from "./Wallet";

type Data = {
  coin: CoinView; candles: Candle[]; rounds: RoundView[]; burns: BurnView[];
  trades: { tx: string; side: string; trader: string; quote_amount: string; token_amount: string; ts: number }[];
  holders: { holder: string; balance: string }[];
  me: { balance: string; rewards: { token: string; amount: string; status: string; tx: string | null; ts: number }[] } | null;
};
type Token = { symbol: string; name: string; decimals: number; category: string | null; icon: string | null };

const TFS = ["1m", "5m", "15m", "1h", "4h", "1d"];

export function CoinClient({ initial, tokens, rules }: { initial: Data; tokens: Record<string, Token>; rules: PublicRules }) {
  const { address } = useWallet();
  const [d, setD] = useState(initial);
  const [tf, setTf] = useState("5m");
  const [tab, setTab] = useState<"payouts" | "burns" | "trades" | "holders" | "about">(initial.coin.protocol === "flywheel" ? "burns" : "payouts");
  const [nowSec, setNow] = useState(() => Math.floor(Date.now() / 1000));
  const [copied, setCopied] = useState(false);
  const c = d.coin;
  const flywheel = c.protocol === "flywheel";

  const load = useCallback(() => {
    const qs = new URLSearchParams({ tf, ...(address ? { wallet: address } : {}) });
    fetch(`/api/coins/${c.address}?${qs}`).then((r) => r.json()).then((x) => !x.error && setD(x)).catch(() => {});
  }, [c.address, tf, address]);

  useEffect(() => { load(); const t = setInterval(load, 10_000); return () => clearInterval(t); }, [load]);
  useEffect(() => { const t = setInterval(() => setNow(Math.floor(Date.now() / 1000)), 1000); return () => clearInterval(t); }, []);

  const live = liveNow(c.basket, c.launchedAt, nowSec, rules.turnSeconds);
  const myUsd = d.me ? (Number(d.me.balance) / 1e18) * c.priceUsd : 0;
  const myRewards = new Map<string, bigint>();
  for (const r of d.me?.rewards ?? []) if (r.status === "sent") myRewards.set(r.token, (myRewards.get(r.token) ?? 0n) + BigInt(r.amount));
  const target = flywheel ? rules.flywheelUsd : rules.payoutUsd;
  const up = (c.change24h ?? 0) >= 0;

  return (
    <div className="interior trading">
      <header className="mast identity"><div>
          <Link href="/coins" className="small" style={{ fontWeight: 700 }}>← All coins</Link>
          <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "14px 18px" }}>
            <span className="coin-badge lg">{c.logo ? <img src={c.logo} alt="" /> : c.name.charAt(0)}</span>
            <div className="grow" style={{ flexBasis: 240 }}>
              <h1 style={{ fontSize: "clamp(28px, 3vw, 40px)", overflowWrap: "anywhere" }}>{c.name}</h1>
              <div className="row mono small muted" style={{ gap: 8, marginTop: 6 }}>
                <span>${c.symbol}</span>·
                <a href={`${EXPLORER}/token/${c.address}`} target="_blank" rel="noreferrer">{short(c.address)}</a>
                <button type="button" className="chip" onClick={() => navigator.clipboard.writeText(c.address).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1200); })}>{copied ? "copied" : "copy"}</button>
              </div>
            </div>
            <div className="row" style={{ gap: 6 }}>
              <span className="chip">{c.feeBps / 100}% fee</span>
              <a className="chip" href={LAUNCHPADS[c.launchpad].url} target="_blank" rel="noreferrer" style={{ textDecoration: "none" }}>{LAUNCHPADS[c.launchpad].name} ↗</a>
              <ProtocolBadge protocol={c.protocol} />
              {Object.entries(c.socials).filter(([, v]) => v).map(([k, v]) => (
                <a key={k} href={v} target="_blank" rel="noreferrer" className="chip" style={{ textDecoration: "none" }}>{k === "twitter" ? "X" : k === "telegram" ? "Telegram" : "Website"} ↗</a>
              ))}
            </div>
          </div>

      </div></header>
      <section className="region" aria-label={`${c.name} chart and activity`}>
        <div className="stack" style={{ gap: 22 }}>
          <div className="stats">
            <div className="stat"><div className="k">Price</div><div className="v mono" style={{ fontSize: 18 }}>{price(c.priceUsd)}</div></div>
            <div className="stat"><div className="k">Market cap</div><div className="v">{usd(c.mcUsd)}</div></div>
            <div className="stat"><div className="k">24h</div><div className="v" style={{ color: c.change24h === null ? undefined : up ? "var(--good)" : "var(--bad)" }}>{pct(c.change24h)}</div></div>
            <div className="stat"><div className="k">24h volume</div><div className="v">{usd(c.vol24hUsd)}</div></div>
            <div className="stat"><div className="k">Holders</div><div className="v">{c.holders.toLocaleString()}</div></div>
            {flywheel
              ? <div className="stat"><div className="k">Burned forever</div><div className="v">{c.burnedPct.toFixed(c.burnedPct < 1 ? 3 : 2)}%</div></div>
              : <div className="stat"><div className="k">Paid per $100, 7d</div><div className="v">{c.yield7d.paidUsd > 0 ? per100(c.yield7d.per100) : "—"}</div></div>}
          </div>

          <div className="card" style={{ padding: 14 }}>
            <div className="between" style={{ marginBottom: 8 }}>
              <div className="pill-group" role="group" aria-label="Timeframe">
                {TFS.map((t) => <button key={t} type="button" className="pill mono" aria-pressed={tf === t} onClick={() => setTf(t)} style={{ minHeight: 30, padding: "0 10px" }}>{t}</button>)}
              </div>
              <span className="muted small">USD · Uniswap v4 on Ink</span>
            </div>
            {d.candles.length ? <PriceChart candles={d.candles} /> : <div className="well" style={{ height: 340, display: "grid", placeItems: "center", textAlign: "center" }}><span className="muted">No trades yet. The first buy starts the chart.</span></div>}
          </div>

          <section aria-label="Activity" className="stack" style={{ gap: 10 }}>
            <div className="tabs" role="group" aria-label="Activity">
              {([flywheel ? "burns" : "payouts", "trades", "holders", "about"] as const).map((t) => (
                <button key={t} type="button" className="pill" aria-pressed={tab === t} onClick={() => setTab(t)} style={{ textTransform: "capitalize" }}>{t}</button>
              ))}
            </div>
            <div className="card">
              {tab === "payouts" && (
                <div className="table-wrap"><table className="t" style={{ minWidth: 640 }}>
                  <thead><tr><th>Round</th><th>Paid in</th><th>Amount</th><th>Holders</th><th>Skipped</th><th>When</th><th>Proof</th></tr></thead>
                  <tbody>
                    {d.rounds.length === 0 && <tr><td colSpan={7} className="muted">No payouts yet. The first one runs when the pot reaches ${rules.payoutUsd} at a snapshot.</td></tr>}
                    {d.rounds.map((r) => (
                      <tr key={r.id}>
                        <td className="mono"><strong>#{r.id}</strong></td>
                        <td><BasketChip symbol={r.stock} category={tokens[r.stock]?.category} icon={tokens[r.stock]?.icon ?? undefined} /></td>
                        <td className="mono">{r.amount} {r.usd ? <span className="muted">({usd(r.usd)})</span> : null}</td>
                        <td>{r.status === "done" ? r.paid : <em className="muted">{r.status}…</em>}</td>
                        <td title={`Held under $${rules.minHolderUsd} when sent`}>{r.withheld}</td>
                        <td className="muted">{ago(r.ts)}</td>
                        <td>{r.txs.slice(-3).map((h, i) => <a key={h} href={`${EXPLORER}/tx/${h}`} target="_blank" rel="noreferrer" style={{ marginRight: 8 }}>tx{i + 1}</a>)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table></div>
              )}
              {tab === "burns" && (
                <div className="table-wrap"><table className="t" style={{ minWidth: 560 }}>
                  <thead><tr><th>Burn</th><th>ETH spent</th><th>{c.symbol} burned</th><th>When</th><th>Proof</th></tr></thead>
                  <tbody>
                    {d.burns.length === 0 && <tr><td colSpan={5} className="muted">No burns yet. The first one runs when the pot reaches ${rules.flywheelUsd} at a snapshot.</td></tr>}
                    {d.burns.map((b) => (
                      <tr key={b.id}>
                        <td className="mono"><strong>#{b.id}</strong></td>
                        <td className="mono">{b.eth} ETH {b.usd ? <span className="muted">({usd(b.usd)})</span> : null}</td>
                        <td className="mono">{b.status === "done" ? Number(b.tokens).toLocaleString() : <em className="muted">{b.status}…</em>}</td>
                        <td className="muted">{ago(b.ts)}</td>
                        <td>{b.txs.map((t) => <a key={t.hash} href={`${EXPLORER}/tx/${t.hash}`} target="_blank" rel="noreferrer" style={{ marginRight: 8 }}>{t.step === "protocol" ? "fee" : t.step}</a>)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table></div>
              )}
              {tab === "trades" && (
                <div className="table-wrap"><table className="t" style={{ minWidth: 520 }}>
                  <thead><tr><th>Side</th><th>Wallet</th><th>ETH</th><th>{c.symbol}</th><th>When</th></tr></thead>
                  <tbody>
                    {d.trades.length === 0 && <tr><td colSpan={5} className="muted">No trades yet.</td></tr>}
                    {d.trades.map((t) => (
                      <tr key={t.tx + t.ts + t.trader + t.token_amount}>
                        <td><span className={`chip ${t.side === "buy" ? "good" : "bad"}`}>{t.side === "buy" ? "Buy" : "Sell"}</span></td>
                        <td className="mono"><a href={`${EXPLORER}/tx/${t.tx}`} target="_blank" rel="noreferrer">{short(t.trader)}</a></td>
                        <td className="mono">{trimNum(formatUnits(BigInt(t.quote_amount), 18))}</td>
                        <td className="mono">{Number(formatUnits(BigInt(t.token_amount), 18)).toLocaleString(undefined, { maximumFractionDigits: 0 })}</td>
                        <td className="muted">{ago(t.ts)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table></div>
              )}
              {tab === "holders" && (
                <div className="table-wrap"><table className="t" style={{ minWidth: 440 }}>
                  <thead><tr><th>Wallet</th><th>Balance</th><th>Value</th></tr></thead>
                  <tbody>
                    {d.holders.length === 0 && <tr><td colSpan={3} className="muted">No holders yet.</td></tr>}
                    {d.holders.map((h) => {
                      const v = (Number(h.balance) / 1e18) * c.priceUsd;
                      const special = h.holder === c.feeWallet ? " (fee wallet)" : "";
                      return <tr key={h.holder}><td className="mono"><a href={`${EXPLORER}/address/${h.holder}`} target="_blank" rel="noreferrer">{short(h.holder)}</a>{special}</td><td className="mono">{(Number(h.balance) / 1e18).toLocaleString(undefined, { maximumFractionDigits: 0 })}</td><td className="mono">{usd(v)}{v >= rules.minHolderUsd && !special && !flywheel ? " ✓" : ""}</td></tr>;
                    })}
                  </tbody>
                </table></div>
              )}
              {tab === "about" && (
                <div className="stack" style={{ padding: 18, fontSize: 14 }}>
                  {c.description && <p style={{ margin: 0, whiteSpace: "pre-line" }}>{c.description}</p>}
                  <div>Fee wallet: <a className="mono" href={`${EXPLORER}/address/${c.feeWallet}`} target="_blank" rel="noreferrer">{c.feeWallet}</a></div>
                  <div>Uniswap v4 pool: <span className="mono" style={{ overflowWrap: "anywhere" }}>{c.marketId}</span></div>
                  {c.launchTx && <div>Launch: <a className="mono" href={`${EXPLORER}/tx/${c.launchTx}`} target="_blank" rel="noreferrer">{short(c.launchTx)}</a></div>}
                  <div>Started at a {usd(c.startCapUsd)} market cap on {LAUNCHPADS[c.launchpad].name}. {c.feeBps / 100}% of every trade goes to the pot{c.launchpad === "hookit" ? ", and Hookit keeps 0.4%" : ""}.</div>
                  <div className="muted">{flywheel
                    ? "The Flywheel is written in the coin's metadata on IPFS. Every burn calls the token's own burn(), so the total supply on the explorer drops."
                    : "The reward order is written in the coin's metadata on IPFS, so anyone can check it. The fee wallet launched the coin and is its only fee receiver, for good."}</div>
                </div>
              )}
            </div>
          </section>
        </div>
      </section>

      <aside className="region" aria-label="Trade and rewards">
        <div className="stack" style={{ gap: 18 }}>
          <TradeBox coin={c.address} symbol={c.symbol} feeBps={c.feeBps} launchpad={c.launchpad} launchpadId={c.launchpadId} launchedAt={c.launchedAt} onTraded={load} />

          <section className="card lav stack" style={{ padding: 18 }} aria-label={flywheel ? "Next buyback" : "The pot"}>
            <div className="between">
              <h2 style={{ fontSize: 18, display: "flex", alignItems: "center", gap: 8 }}>{flywheel ? <><FlywheelIcon /> Next buyback</> : "The pot"}</h2>
              {!flywheel && live.symbol && <span className="chip on"><span className="live-dot" style={{ background: "var(--on-lav)" }} />{live.symbol} <span className="mono" suppressHydrationWarning>{mmss(live.left)}</span></span>}
            </div>
            <div><span className="big-num">{usd(c.potUsd)}</span> <span className="mono muted">/ ${target}</span></div>
            <div className={`meter tall ${c.potUsd >= target ? "full" : ""}`} style={{ background: "var(--panel)" }}><div style={{ width: `${Math.min(100, (c.potUsd / Math.max(target, 0.01)) * 100)}%` }} /></div>
            <div className="small muted">
              {flywheel
                ? <>Every trade&apos;s fee lands here in ETH. Every {rules.snapshotText} (random), if the pot is ${rules.flywheelUsd} or more, it buys ${c.symbol} and burns every token it bought.</>
                : <>Every trade&apos;s fee lands here in ETH. Every {rules.snapshotText} (random), if the pot is ${rules.payoutUsd} or more, it buys what&apos;s on air and sends it to everyone holding ${rules.minHolderUsd}+.</>}
            </div>
            {!flywheel && c.yield7d.paidUsd > 0 && (
              <div className="small">Last 7 days: <strong>{per100(c.yield7d.per100)} per $100 held</strong>{c.yield7d.yearlyPct !== null && <>, about {yearly(c.yield7d.yearlyPct)} a year at this pace</>}. Past payouts, not a promise.</div>
            )}
          </section>

          {flywheel ? (
            <section className="card stack" style={{ padding: 18 }} aria-label="Burned so far">
              <h2 style={{ fontSize: 18 }}>Burned so far</h2>
              <div><span className="big-num">{compact(c.burned)}</span> <span className="mono muted">${c.symbol}</span></div>
              <div className="meter"><div style={{ width: `${Math.min(100, c.burnedPct)}%`, background: "var(--purple)" }} /></div>
              <div className="small"><strong>{c.burnedPct.toFixed(c.burnedPct < 1 ? 3 : 2)}%</strong> of the 1B supply is gone, bought with <strong>{usd(c.burnUsd)}</strong> of fees.</div>
              <ol className="steps small">{protocolInfo("flywheel")!.steps.map((x) => <li key={x}><span>{x}</span></li>)}</ol>
            </section>
          ) : (
            <section className="card stack" style={{ padding: 18 }} aria-label="What it pays">
              <div className="between">
                <h2 style={{ fontSize: 18 }}>What it pays</h2>
                <span className="muted small">{(["stock", "pre-ipo", "yield"] as const).map((k) => [k, c.basket.filter((b) => shelfOf(c.categories[b]) === k).length] as const).filter(([, n]) => n).map(([k, n]) => `${n} ${SHELVES[k].label.toLowerCase()}`).join(" · ")}</span>
              </div>
              <div className="stack" style={{ gap: 6 }}>
                {c.basket.map((s, i) => {
                  const on = i === live.index;
                  const next = c.basket.length > 1 && i === (live.index + 1) % c.basket.length;
                  return (
                    <div key={s} className={`ticket ${on ? "on" : ""}`} style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 12px" }}>
                      <span className="mono small" style={{ width: 18, opacity: 0.6 }}>{i + 1}</span>
                      {tokens[s]?.icon ? <img src={tokens[s].icon!} alt="" width={26} height={26} style={{ borderRadius: 99, background: "var(--panel)" }} /> : null}
                      <span className="grow"><strong>{s}</strong> <span className="small" style={{ opacity: 0.75 }}>{tokens[s]?.name ?? ""}</span></span>
                      {on ? <span className="mono small" suppressHydrationWarning>on air · {mmss(live.left)}</span> : next ? <span className="small" style={{ fontWeight: 700 }}>next</span> : <ShelfTag category={c.categories[s]} />}
                    </div>
                  );
                })}
              </div>
              <div className="muted small">They take turns, {rules.turnSeconds / 60} minutes each. Whatever is on air at a snapshot is what holders get. If nobody on Ink sells it right then, the round pays the next one instead.</div>
            </section>
          )}

          {!flywheel && (
            <section className="card stack" style={{ padding: 18 }} aria-label="Your rewards">
              <h2 style={{ fontSize: 18 }}>Your rewards from {c.symbol}</h2>
              {!address ? <div className="muted small">Connect your wallet to see what you&apos;ve received.</div> : (
                <>
                  <div className={`notice ${myUsd >= rules.minHolderUsd ? "ok" : ""}`}>You hold {usd(myUsd)} of {c.symbol}. {myUsd >= rules.minHolderUsd ? "You're in the next payout." : `Hold $${rules.minHolderUsd} or more to get paid.`}</div>
                  <div className="row" style={{ gap: 6 }}>
                    {[...myRewards].length === 0 ? <span className="muted small">Nothing received yet.</span> : [...myRewards].map(([t, a]) => <span key={t} className="chip">{trimNum(formatUnits(a, tokens[t]?.decimals ?? 18))} {t}</span>)}
                  </div>
                </>
              )}
            </section>
          )}
          <Footer />
        </div>
      </aside>
    </div>
  );
}
