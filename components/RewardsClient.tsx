"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { formatUnits } from "viem";
import { ago, EXPLORER, usd } from "./format";
import { Footer } from "./Footer";
import { Goo } from "./Goo";
import { Loader } from "./Loader";
import { useWallet } from "./Wallet";

type Payout = { round_id: number; token: string; amount: string; status: string; tx: string | null; ts: number; coin_symbol: string; coin: string; usd: number };
type Tok = { decimals: number; icon: string | null };

/** Everything a wallet has been paid: lookup and statement on the left, every payout on the right. */
export function RewardsClient({ tokens, minHolderUsd }: { tokens: Record<string, Tok>; minHolderUsd: number }) {
  const { address } = useWallet();
  const [input, setInput] = useState("");
  const [data, setData] = useState<{ payouts: Payout[] } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [looking, setLooking] = useState(false);
  const [shown, setShown] = useState<string | null>(null);
  const dec = (t: string) => tokens[t]?.decimals ?? 18;

  async function look(w: string) {
    setErr(null); setLooking(true);
    try {
      const r = await fetch(`/api/rewards?wallet=${encodeURIComponent(w)}`).then((x) => x.json());
      if (r.error) { setErr(r.error); setData(null); } else setData(r);
    } catch { setErr("Couldn't load rewards. Try again."); }
    finally { setLooking(false); }
  }
  useEffect(() => {
    if (address) { setInput(address); setShown(address); look(address); }
    else if (shown) {
      if (input.toLowerCase() === shown) { setInput(""); setData(null); setErr(null); }
      setShown(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [address]);

  const totals = new Map<string, bigint>();
  let worth = 0, week = 0;
  const weekAgo = Date.now() / 1000 - 7 * 86_400;
  for (const p of data?.payouts ?? []) {
    if (p.status !== "sent") continue;
    totals.set(p.token, (totals.get(p.token) ?? 0n) + BigInt(p.amount));
    worth += p.usd;
    if (p.ts >= weekAgo) week += p.usd;
  }

  return (
    <div className="interior account">
      <header className="mast">
        <div>
          <span className="network">Wallet history</span>
          <h1>My rewards</h1>
          <p>Look up any Ink wallet to see rewards across all its coins.</p>
        </div>
        <form className="stack" style={{ gap: 10 }} onSubmit={(e) => { e.preventDefault(); if (input.trim()) look(input.trim()); }}>
            <label className="lbl" htmlFor="w" style={{ margin: 0 }}>Wallet address</label>
            <input id="w" className="input mono" placeholder="0x… (or connect your wallet)" value={input} onChange={(e) => setInput(e.target.value)} spellCheck={false} autoComplete="off" />
            <Goo style={{ alignSelf: "flex-start" }}><button className="btn" data-goo="lav" type="submit" disabled={looking}>Look up</button></Goo>
          </form>
      </header>
      <aside className="region" aria-label="Look up a wallet">
        <div className="stack" style={{ gap: 20 }}>


          {err && <div className="notice bad">{err}</div>}
          {data && (
            <section className="card lav stack" style={{ padding: 18 }} aria-label="Statement">
              <h2 style={{ fontSize: 18 }}>Statement</h2>
              {totals.size > 0 && (
                <div className="stats" style={{ gridTemplateColumns: "1fr 1fr" }}>
                  <div className="stat"><div className="k">Worth today</div><div className="v">{usd(worth)}</div></div>
                  <div className="stat"><div className="k">Last 7 days</div><div className="v">{usd(week)}</div></div>
                </div>
              )}
              <div className="row" style={{ gap: 8 }}>
                {totals.size === 0 ? <span className="muted small">No rewards yet. Hold ${minHolderUsd}+ of any coin when its snapshot is taken.</span> : [...totals].map(([t, a]) => (
                  <span key={t} className="chip" style={{ fontSize: 14, padding: "6px 12px" }}>
                    {tokens[t]?.icon && <img src={tokens[t].icon!} alt="" width={18} height={18} style={{ borderRadius: 99 }} />}
                    {Number(formatUnits(a, dec(t))).toPrecision(6)} {t}
                  </span>
                ))}
              </div>
            </section>
          )}
          <div className="notice small">Rewards arrive in your wallet on their own. Nothing to claim. If a token doesn&apos;t show in your wallet, add it by its address from the board.</div>
        </div>
      </aside>
      <section className="region" aria-label="Payouts">
        <div className="section-title"><h2>Payouts</h2>{data && <span className="muted small">{data.payouts.length} shown</span>}</div>
        <div className="stack" style={{ gap: 24 }}>
          {looking && !data && <div style={{ display: "grid", placeItems: "center", padding: "60px 0" }}><Loader label="Looking up rewards" /></div>}
          {!data && !looking && <div className="empty muted">Connect your wallet or paste an address to see its payouts.</div>}
          {data && (
            <div className="card">
              <div className="table-wrap"><table className="t" style={{ minWidth: 560 }}>
                <thead><tr><th>Coin</th><th>Round</th><th>Reward</th><th>Status</th><th>When</th></tr></thead>
                <tbody>
                  {data.payouts.length === 0 && <tr><td colSpan={5} className="muted">Nothing here yet.</td></tr>}
                  {data.payouts.map((p) => (
                    <tr key={`${p.round_id}-${p.token}`}>
                      <td><Link href={`/coin/${p.coin}`}>${p.coin_symbol}</Link></td>
                      <td className="mono">#{p.round_id}</td>
                      <td className="mono">{Number(formatUnits(BigInt(p.amount), dec(p.token))).toPrecision(5)} {p.token}{p.usd ? <span className="muted"> ({usd(p.usd)})</span> : null}</td>
                      <td>{p.status === "sent" && p.tx ? <a href={`${EXPLORER}/tx/${p.tx}`} target="_blank" rel="noreferrer">sent</a> : p.status === "withheld" ? `skipped (under $${minHolderUsd} at send)` : p.status}</td>
                      <td className="muted">{ago(p.ts)}</td>
                    </tr>
                  ))}
                </tbody>
              </table></div>
            </div>
          )}
          <Footer />
        </div>
      </section>
    </div>
  );
}
