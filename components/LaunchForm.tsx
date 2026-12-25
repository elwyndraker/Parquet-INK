"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import type { PublicRules } from "@/lib/settings";
import { matches, searchTerm } from "@/lib/search";
import type { TokenStatus } from "@/lib/tokens";
import { PROTOCOLS } from "@/lib/protocols";
import { HOOKIT_BASE_BPS, HOOKIT_CREATOR_BPS, HOOKIT_DEFAULT_TAX_BPS, HOOKIT_TAX_OPTIONS, type HookitTerms, type LaunchpadId, LAUNCHPADS } from "@/lib/launchpads";
import { Loader } from "./Loader";
import { FlywheelIcon } from "./Protocol";
import { BasketChip, ShelfTag, STATUS } from "./Shelf";
import { EXPLORER, short } from "./format";
import { useWallet } from "./Wallet";

type Reward = { symbol: string; name: string; address: string; type: string; limited: boolean; category: string | null; icon: string | null; status: TokenStatus; offered: boolean };
type Preset = { id: string; label: string; help: string; symbols: string[] };
type Status = { id: number; status: string; coin: string | null; error: string | null; feeWallet: string; requiredEth: string; symbol?: string };

const KINDS = [["stock", "Stocks"], ["pre-ipo", "Pre-IPO"], ["yield", "Yield"], ["etf", "Funds"], ["crypto", "Crypto"]] as const;
const SHELF_KINDS = new Set(["pre-ipo", "yield"]);
const SAVED = "pq-launch";
const STEP_TEXT: Record<string, string> = {
  awaiting_payment: "Waiting for your ETH…",
  paid: "Payment received. Launching your coin…",
  launched: "Launched! Listing it and sending your first-buy tokens…",
  refunding: "The launch couldn't go through. Refunding your ETH…",
};

/** Launch a coin: the form on the left, a live preview of its card and the launch steps on the right. */
export function LaunchForm({ rewards, presets, rules, initialProtocol = "rewards", initialLaunchpad, hookit }: { rewards: Reward[]; presets: Preset[]; rules: PublicRules; initialProtocol?: string; initialLaunchpad?: string; hookit: HookitTerms | null }) {
  const { address, connect, sendTx } = useWallet();
  const [name, setName] = useState("");
  const [ticker, setTicker] = useState("");
  const [story, setStory] = useState("");
  const [x, setX] = useState("");
  const [tg, setTg] = useState("");
  const [web, setWeb] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [basket, setBasket] = useState<string[]>([]);
  const [kind, setKind] = useState<string>("stock");
  const [q, setQ] = useState("");
  const [protocol, setProtocol] = useState(PROTOCOLS.some((p) => p.id === initialProtocol && p.status === "live") ? initialProtocol : "rewards");
  const flywheel = protocol === "flywheel";
  const [pad, setPad] = useState<LaunchpadId>(hookit && initialLaunchpad === "hookit" ? "hookit" : "krakt");
  const onHookit = pad === "hookit" && hookit !== null;
  const [taxBps, setTaxBps] = useState(HOOKIT_DEFAULT_TAX_BPS);
  const [antiSnipe, setAntiSnipe] = useState(true);
  const [antiMev, setAntiMev] = useState(true);
  const [feeBps, setFeeBps] = useState(rules.defaultFeeBps);
  const [startCap, setStartCap] = useState(rules.defaultStartCapUsd);
  const [firstBuy, setFirstBuy] = useState("");
  const [agree, setAgree] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [launch, setLaunch] = useState<Status | null>(null);
  const poll = useRef<ReturnType<typeof setInterval> | null>(null);

  const byS = useMemo(() => new Map(rewards.map((r) => [r.symbol, r])), [rewards]);
  const options = useMemo(() => {
    const term = searchTerm(q);
    if (term) return rewards.filter((r) => matches(term, r));
    return rewards.filter((r) => (SHELF_KINDS.has(kind) ? r.category === kind : r.type === kind && !r.category));
  }, [rewards, kind, q]);
  const full = basket.length >= rules.maxBasket;
  /** What each trade adds to the pot, and (on Hookit) everything a trader pays, in %. */
  const fee = (onHookit ? taxBps + HOOKIT_CREATOR_BPS : feeBps) / 100;
  const hookitTotal = (HOOKIT_BASE_BPS + taxBps) / 100;
  const charge = +(Number(rules.launchGasEth) + (onHookit ? Number(hookit.launchFeeEth) : 0)).toFixed(6);
  const target = flywheel ? rules.flywheelUsd : rules.payoutUsd;
  const ready = agree && (flywheel || basket.length > 0) && name.trim() && ticker.trim() && file && !busy;
  const total = charge + (Number(firstBuy) || 0);

  const toggle = (s: string) => setBasket((b) => (b.includes(s) ? b.filter((v) => v !== s) : b.length < rules.maxBasket ? [...b, s] : b));
  const move = (i: number, d: number) => setBasket((b) => { const n = [...b]; const j = i + d; if (j < 0 || j >= n.length) return b; [n[i], n[j]] = [n[j], n[i]]; return n; });

  // A launch in progress survives a page reload: its id is kept here until it's done.
  useEffect(() => {
    const id = Number(localStorage.getItem(SAVED));
    if (id) follow(id);
    return () => { if (poll.current) clearInterval(poll.current); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  function follow(id: number) {
    if (poll.current) clearInterval(poll.current);
    const tick = () => fetch(`/api/launch/status?id=${id}`).then((r) => r.json()).then((s: Status & { error?: string }) => {
      if (!s || !s.status) { localStorage.removeItem(SAVED); return; }
      setLaunch(s);
      if (["done", "refunded", "expired"].includes(s.status)) {
        localStorage.removeItem(SAVED);
        if (poll.current) clearInterval(poll.current);
      }
    }).catch(() => {});
    tick();
    poll.current = setInterval(tick, 3000);
  }

  function pick(f: File | undefined) {
    setErr(null);
    if (!f) return;
    if (f.size > 4 * 1024 * 1024) { setErr("Image must be under 4 MB"); return; }
    setFile(f);
    setPreview(URL.createObjectURL(f));
  }

  async function go() {
    setErr(null);
    try {
      const creator = address ?? (await connect());
      if (!creator || !file) return;
      setBusy("Uploading your image and reserving a fee wallet…");
      const fd = new FormData();
      Object.entries({ creator, name, symbol: ticker, description: story, twitter: x, telegram: tg, website: web, protocol, basket: JSON.stringify(flywheel ? [] : basket), launchpad: pad, feeBps: String(onHookit ? taxBps : feeBps), antiSnipe: antiSnipe ? "1" : "", antiMev: antiMev ? "1" : "", startCapUsd: String(startCap), firstBuy }).forEach(([k, v]) => fd.append(k, v));
      fd.append("image", file);
      const prep = await fetch("/api/launch/prepare", { method: "POST", body: fd }).then((r) => r.json());
      if (prep.error) throw new Error(prep.error);
      localStorage.setItem(SAVED, String(prep.id));
      setBusy(`Send ${prep.valueEth} ETH to your coin's fee wallet ${short(prep.feeWallet)}…`);
      const hash = await sendTx({ to: prep.feeWallet, value: BigInt(prep.value) });
      setBusy("Checking your payment…");
      for (let i = 0; i < 20; i++) {
        const r = await fetch("/api/launch/paid", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: prep.id, txHash: hash }) }).then((x) => x.json());
        if (!r.error) break;
        if (i === 19 || !/not found|not mined|pending|wait/i.test(r.error)) throw new Error(r.error);
        await new Promise((res) => setTimeout(res, 2500));
      }
      follow(prep.id);
    } catch (e) {
      const m = (e as Error).message ?? String(e);
      setErr(/rejected|denied/i.test(m) ? "You cancelled in your wallet. Nothing was sent." : m.slice(0, 240));
    } finally { setBusy(null); }
  }

  if (launch) return <LaunchProgress s={launch} basket={basket} onNew={() => { setLaunch(null); localStorage.removeItem(SAVED); }} />;

  return (
    <div className="interior studio">
      <header className="mast">
        <div>
          <span className="network">Creator studio</span>
          <h1>Launch a coin</h1>
          <p>Choose how trading fees are used. Your coin launches on Krakt or Hookit with its own ETH pair on Uniswap v4.</p>
        </div>
        
      </header>
      <section className="region" aria-label="Launch form">
        <div className="stack" style={{ gap: 22 }}>

          <Step n={1} title="Where it launches">
            <div role="radiogroup" aria-label="Launchpad" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 10 }}>
              {(["krakt", "hookit"] as const).filter((p) => p === "krakt" || hookit).map((p) => (
                <Option key={p} on={pad === p} onPick={() => setPad(p)} title={LAUNCHPADS[p].name} text={LAUNCHPADS[p].text} />
              ))}
            </div>
            {!hookit && <div className="muted small">Hookit can&apos;t be reached right now, so only Krakt is listed.</div>}
          </Step>

          <Step n={2} title="What the fees do">
            <div role="radiogroup" aria-label="Protocol" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 10 }}>
              <Option on={!flywheel} onPick={() => setProtocol("rewards")} title="Stock rewards" text="The pot pays holders in the stocks, pre-IPO names and yield tokens you pick." />
              {PROTOCOLS.filter((p) => p.status === "live").map((p) => (
                <Option key={p.id} on={protocol === p.id} onPick={() => setProtocol(p.id)} title={p.name} icon={<FlywheelIcon size={18} />} text={p.tagline} />
              ))}
            </div>
            <div className="muted small">Fixed at launch and written in the coin&apos;s metadata. <Link href="/protocols">How protocols work</Link></div>
          </Step>

          <Step n={3} title="The coin">
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: 14 }}>
              <div><label className="lbl" htmlFor="nm">Name</label><input id="nm" className="input" maxLength={32} value={name} onChange={(e) => setName(e.target.value)} placeholder="Mango" /></div>
              <div><label className="lbl" htmlFor="tk">Ticker</label><input id="tk" className="input mono" maxLength={10} value={ticker} onChange={(e) => setTicker(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ""))} placeholder="MANGO" /></div>
            </div>
            <div>
              <label className="lbl" htmlFor="img">Image (PNG, JPG, WEBP or GIF, up to 4 MB)</label>
              <input id="img" className="sr" type="file" accept="image/png,image/jpeg,image/webp,image/gif" onChange={(e) => pick(e.target.files?.[0])} />
              <label className="drop-zone" htmlFor="img">
                {preview ? <img src={preview} alt="" width={56} height={56} style={{ borderRadius: 16, objectFit: "cover" }} /> : <span className="coin-badge">+</span>}
                <span>{file ? file.name : "Choose an image"}</span>
              </label>
            </div>
            <div><label className="lbl" htmlFor="st">Story (optional)</label><textarea id="st" className="input" rows={3} maxLength={500} value={story} onChange={(e) => setStory(e.target.value)} /></div>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))", gap: 14 }}>
              <div><label className="lbl" htmlFor="x">X (optional)</label><input id="x" className="input" value={x} onChange={(e) => setX(e.target.value)} placeholder="https://x.com/…" /></div>
              <div><label className="lbl" htmlFor="tg">Telegram (optional)</label><input id="tg" className="input" value={tg} onChange={(e) => setTg(e.target.value)} placeholder="https://t.me/…" /></div>
              <div><label className="lbl" htmlFor="web">Website (optional)</label><input id="web" className="input" value={web} onChange={(e) => setWeb(e.target.value)} placeholder="https://…" /></div>
            </div>
          </Step>

          {flywheel ? (
            <Step n={4} title="The Flywheel">
              <ol className="steps">{PROTOCOLS.find((p) => p.id === "flywheel")!.steps.map((s) => <li key={s}><span>{s}</span></li>)}</ol>
              <div className="notice lav">No stock rewards on this coin: its fees buy it back and burn it. A buyback runs once the pot reaches ${rules.flywheelUsd}.</div>
            </Step>
          ) : (
            <Step n={4} title={`What it pays (${basket.length} of ${rules.maxBasket})`}>
              <p className="muted small" style={{ margin: 0 }}>They take turns on air in this order, {rules.turnSeconds / 60} minutes each. Holders get paid in whichever is on air at payout time.</p>
              {presets.length > 0 && (
                <div className="row" style={{ gap: 6 }}>
                  <span className="small" style={{ fontWeight: 700 }}>Quick pick</span>
                  {presets.map((p) => <button key={p.id} type="button" className="chip" title={p.help} onClick={() => setBasket(p.symbols.slice(0, rules.maxBasket))}>{p.label}</button>)}
                  {basket.length > 0 && <button type="button" className="chip bad" onClick={() => setBasket([])}>Clear</button>}
                </div>
              )}
              <div className="stack" style={{ gap: 6 }}>
                {basket.length === 0 && <div className="well muted small">Nothing picked yet. Pick below.</div>}
                {basket.map((s, i) => (
                  <div key={s} className="ticket" style={{ display: "flex", alignItems: "center", gap: 10, padding: "8px 10px" }}>
                    <span className="mono small" style={{ width: 18, opacity: 0.6 }}>{i + 1}</span>
                    {byS.get(s)?.icon && <img src={byS.get(s)!.icon!} alt="" width={24} height={24} style={{ borderRadius: 99 }} />}
                    <strong style={{ width: 70 }}>{s}</strong>
                    <span className="grow small" style={{ minWidth: 0 }}>{byS.get(s)?.name} <ShelfTag category={byS.get(s)?.category} /></span>
                    <button type="button" className="chip" aria-label={`Move ${s} up`} onClick={() => move(i, -1)}>↑</button>
                    <button type="button" className="chip" aria-label={`Move ${s} down`} onClick={() => move(i, 1)}>↓</button>
                    <button type="button" className="chip bad" aria-label={`Remove ${s}`} onClick={() => toggle(s)}>✕</button>
                  </div>
                ))}
              </div>
              <div className="row" style={{ gap: 8 }}>
                <label className="sr" htmlFor="q">Search rewards</label>
                <input id="q" className="input" style={{ flex: "1 1 200px" }} type="search" placeholder="Search TSLAx, SpaceX, or paste an address" value={q} onChange={(e) => setQ(e.target.value)} />
                <div className="pill-group">{KINDS.map(([k, l]) => <button key={k} type="button" className="pill" aria-pressed={!q.trim() && kind === k} onClick={() => { setKind(k); setQ(""); }}>{l}</button>)}</div>
              </div>
              <div className="row" style={{ gap: 6, maxHeight: 220, overflowY: "auto", padding: 2 }}>
                {q.trim() && options.length === 0 && <span className="muted small">Nothing on the board matches “{q.trim()}”.</span>}
                {!rewards.some((r) => r.offered) && <span className="muted small">No stock can be bought on Ink right now. Sellers come back with US market hours.</span>}
                {options.slice(0, 80).map((r) => {
                  const on = basket.includes(r.symbol);
                  return (
                    <button key={r.symbol} type="button" title={`${r.name}${r.offered ? (r.limited ? " (thin liquidity)" : "") : `: ${STATUS[r.status].help}`}`} aria-pressed={on} disabled={!on && (full || !r.offered)} className={`chip ${on ? "on" : ""}`} onClick={() => toggle(r.symbol)} style={{ opacity: !on && (full || !r.offered) ? 0.5 : 1 }}>
                      {r.icon && <img src={r.icon} alt="" width={16} height={16} loading="lazy" style={{ borderRadius: 99 }} />}{r.offered ? (on ? "✓ " : "+ ") : ""}{r.symbol}{r.limited ? "*" : ""}{!r.offered && ` · ${STATUS[r.status].label}`}
                    </button>
                  );
                })}
              </div>
              {options.length > 80 && <div className="muted small">Showing 80 of {options.length.toLocaleString()}. Search to find the rest.</div>}
              <div className="muted small">You can pick tokens that were for sale on Ink in the last 7 days. No LP = it exists on Ink, but nobody sells it yet. If one has no seller at payout time, the next one in your list is paid. * = thin liquidity.</div>
            </Step>
          )}

          <Step n={5} title="Fee and starting price">
            {onHookit ? (
              <>
                <div>
                  <div className="lbl">Extra tax on every trade</div>
                  <div className="pill-group" role="radiogroup" aria-label="Extra tax">
                    {HOOKIT_TAX_OPTIONS.map((b) => <button key={b} type="button" role="radio" aria-checked={taxBps === b} className="pill" aria-pressed={taxBps === b} onClick={() => setTaxBps(b)}>{b / 100}%</button>)}
                  </div>
                  <div className="muted small" style={{ marginTop: 6 }}>Traders pay {hookitTotal}% in total: Hookit&apos;s 1% plus this tax. {fee}% goes to your coin&apos;s pot: the whole tax and 0.6% of Hookit&apos;s 1%. Fixed for good at launch.</div>
                </div>
                <div className="stack" style={{ gap: 10 }}>
                  <div className="lbl" style={{ margin: 0 }}>Protection</div>
                  <Check on={antiSnipe} set={setAntiSnipe} title="Anti-snipe" text="Buys pay a 90% tax at the open, fading to normal over 30 seconds. Your own first buy doesn't pay it." />
                  <Check on={antiMev} set={setAntiMev} title="Anti-MEV" text="Nobody can buy and sell in the same block, so sandwich bots fail." />
                </div>
                <div className="muted small">Every Hookit coin starts at a ${hookit.startCapUsd.toLocaleString()} market cap, with its liquidity locked.</div>
              </>
            ) : (
              <>
                <div>
                  <div className="lbl">Coin fee on every trade</div>
                  <div className="pill-group" role="radiogroup" aria-label="Coin fee">
                    {rules.feeOptions.map((b) => <button key={b} type="button" role="radio" aria-checked={feeBps === b} className="pill" aria-pressed={feeBps === b} onClick={() => setFeeBps(b)}>{b / 100}%</button>)}
                  </div>
                  <div className="muted small" style={{ marginTop: 6 }}>All of it goes to your coin&apos;s pot. Krakt also takes its own platform fee. Fixed for good at launch.</div>
                </div>
                <div>
                  <label className="lbl" htmlFor="cap">Starting market cap</label>
                  <div className="row" style={{ gap: 14 }}>
                    <input id="cap" type="range" min={rules.minStartCapUsd} max={rules.maxStartCapUsd} step={500} value={startCap} onChange={(e) => setStartCap(Number(e.target.value))} style={{ flex: "1 1 220px", accentColor: "var(--purple)" }} />
                    <span className="big-num" style={{ fontSize: 26, minWidth: 110, textAlign: "right" }}>${startCap.toLocaleString()}</span>
                  </div>
                  <div className="muted small">Where the price starts. Lower means early buyers move the price more.</div>
                </div>
              </>
            )}
            <div className="stats" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))" }}>
              <div className="stat"><div className="k">$10k of trading adds</div><div className="v">${(100 * fee).toFixed(0)}</div></div>
              <div className="stat"><div className="k">Trading per ${target} {flywheel ? "burn" : "payout"}</div><div className="v">${Math.round(target / (fee / 100)).toLocaleString()}</div></div>
            </div>
          </Step>

          <Step n={6} title="Launch">
            <div className="row" style={{ gap: 10 }}>
              <label className="lbl" htmlFor="fb" style={{ margin: 0 }}>Buy some at launch (optional)</label>
              <input id="fb" className="input mono" inputMode="decimal" style={{ width: 140 }} value={firstBuy} onChange={(e) => setFirstBuy(e.target.value.replace(/[^0-9.]/g, ""))} placeholder="0.00" />
              <strong>ETH</strong>
              {onHookit && <span className="muted small">Hookit allows up to {hookit.maxFirstBuyPct}% of supply, about {hookit.maxFirstBuyEth} ETH.</span>}
            </div>
            <div className="well stack small" style={{ gap: 6 }}>
              <div className="kv"><span>Launch charge ({onHookit ? `Hookit's ${hookit.launchFeeEth} ETH fee` : "Krakt"} + gas for your coin&apos;s wallet)</span><span className="mono">{charge} ETH</span></div>
              <div className="kv"><span>First buy</span><span className="mono">{Number(firstBuy) > 0 ? firstBuy : "0"} ETH</span></div>
              <div className="kv"><strong>You send, in one payment</strong><strong className="mono">{+total.toFixed(6)} ETH</strong></div>
            </div>
            <label style={{ display: "flex", gap: 12, alignItems: "flex-start", cursor: "pointer" }}>
              <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} style={{ width: 20, height: 20, accentColor: "var(--purple)", marginTop: 2 }} />
              <span className="small">{flywheel
                ? "Trading fees buy this coin back and burn it, forever. The protocol and the fee can never be changed."
                : "Trading fees go in the pot and are paid out to holders. The reward list, its order and the fee can never be changed."}
                {" "}If the launch fails, the ETH is sent back to you.</span>
            </label>
            {err && <div className="notice bad" role="alert">{err}</div>}
            {busy && <div className="notice lav with-loader" role="status"><Loader label={null} />{busy}</div>}
            <button className="btn big" type="button" disabled={!ready} onClick={go} style={{ width: "100%" }}>{address ? "Launch on Ink" : "Connect wallet & launch"}</button>
          </Step>
        </div>
      </section>

      <aside className="region" aria-label="Preview">
        <div className="stack" style={{ gap: 18 }}>
          <div className="lbl" style={{ margin: 0 }}>Live preview</div>
          <div className="card stack" style={{ padding: 18 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
              <span className="coin-badge">{preview ? <img src={preview} alt="" /> : (name || "?").charAt(0).toUpperCase()}</span>
              <span className="grow" style={{ minWidth: 0 }}>
                <strong style={{ display: "block", fontSize: 20, overflowWrap: "anywhere" }}>{name || "Your coin"}</strong>
                <span className="mono small muted">${ticker || "TICKER"} / ETH · {LAUNCHPADS[pad].name}</span>
              </span>
              <span className="chip">{fee}% to pot</span>
            </div>
            {flywheel ? (
              <>
                <div className="onair"><FlywheelIcon /><strong>Flywheel</strong><span>buys &amp; burns ${ticker || "TICKER"}</span></div>
                <div className="small muted">Runs when the pot reaches ${rules.flywheelUsd}</div>
              </>
            ) : (
              <>
                <div className="onair"><span className="live-dot" /><strong>On air</strong><span>{basket[0] ?? "—"}</span></div>
                <div className="row" style={{ gap: 6 }}>{basket.length ? basket.map((s, i) => <BasketChip key={s} symbol={s} category={byS.get(s)?.category} icon={byS.get(s)?.icon ?? undefined} live={i === 0} />) : <span className="muted small">Nothing picked yet</span>}</div>
                <div className="small muted">Pays holders with ${rules.minHolderUsd}+ · pays when the pot reaches ${rules.payoutUsd}</div>
              </>
            )}
          </div>
          <div className="card soft stack" style={{ padding: 18 }}>
            <h2 style={{ fontSize: 17 }}>How the launch works</h2>
            <ol className="steps small">
              <li><span>Your image and details go on IPFS, and your coin gets its own fee wallet.</span></li>
              <li><span>You send one ETH payment to that wallet: the launch charge plus your first buy.</span></li>
              <li><span>The fee wallet launches the coin on {LAUNCHPADS[pad].name}, so every trade&apos;s fee belongs to it, for good.</span></li>
              <li><span>Your first-buy tokens are sent to you, and the coin shows up here.</span></li>
            </ol>
          </div>
        </div>
      </aside>
    </div>
  );
}

function LaunchProgress({ s, basket, onNew }: { s: Status; basket: string[]; onNew: () => void }) {
  const done = s.status === "done";
  const failed = s.status === "refunded" || s.status === "expired";
  const share = s.coin && s.symbol ? `https://x.com/intent/post?text=${encodeURIComponent(basket.length ? `$${s.symbol} pays holders in ${basket.join(", ")} on Ink. ${location.origin}/coin/${s.coin}` : `Every trade of $${s.symbol} buys it back and burns it. ${location.origin}/coin/${s.coin}`)}` : null;
  return (
    <div className="interior progress">
      <section className="region" aria-label="Launch progress">
        <div className="stack" style={{ gap: 18, justifyContent: "center", minHeight: "100%" }}>
          <h1 style={{ fontSize: "clamp(34px, 4vw, 56px)" }}>{done ? "Launched." : failed ? "Not launched." : "Launching…"}</h1>
          {done && <p style={{ fontSize: 18, margin: 0 }}>${s.symbol} is live on Ink. Trading is open now.</p>}
          {!done && !failed && <div className="notice lav with-loader" role="status"><Loader label={null} />{STEP_TEXT[s.status] ?? s.status}</div>}
          {s.status === "expired" && <div className="notice">No payment arrived within two hours, so this launch was cancelled. Nothing was sent.</div>}
          {s.status === "refunded" && <div className="notice bad">The launch couldn&apos;t go through{s.error ? ` (${s.error})` : ""}. Your ETH was sent back to you.</div>}
          {s.error && !failed && <div className="notice small">Last attempt: {s.error}. Retrying on its own.</div>}
          <div className="row" style={{ gap: 10 }}>
            {s.coin && <Link className="btn" href={`/coin/${s.coin}`}>Open coin page</Link>}
            {done && share && <a className="btn soft" target="_blank" rel="noreferrer" href={share}>Share on X</a>}
            {(done || failed) && <button className="btn ghost" type="button" onClick={onNew}>Launch another</button>}
          </div>
          <div className="small muted">Fee wallet: <a className="mono" href={`${EXPLORER}/address/${s.feeWallet}`} target="_blank" rel="noreferrer">{short(s.feeWallet)}</a> · launch #{s.id}</div>
        </div>
      </section>
      <aside className="region" aria-hidden="true">
        <div className="stack-panel" style={{ height: "100%", aspectRatio: "auto" }} />
      </aside>
    </div>
  );
}

function Step({ n, title, children }: { n: number; title: string; children: React.ReactNode }) {
  return (
    <section className="form-step stack" aria-label={title}>
      <h2 style={{ fontSize: 18, display: "flex", alignItems: "center", gap: 10 }}><span className="step-n">{n}</span>{title}</h2>
      {children}
    </section>
  );
}

function Option({ on, onPick, title, text, icon }: { on: boolean; onPick: () => void; title: string; text: string; icon?: React.ReactNode }) {
  return (
    <button type="button" role="radio" aria-checked={on} onClick={onPick} className={`option ${on ? "on" : ""}`}>
      <span style={{ display: "flex", alignItems: "center", gap: 8, fontWeight: 700, fontSize: 16 }}>{icon}{title}</span>
      <span className="small" style={{ display: "block", marginTop: 4, opacity: 0.8 }}>{text}</span>
    </button>
  );
}

function Check({ on, set, title, text }: { on: boolean; set: (v: boolean) => void; title: string; text: string }) {
  return (
    <label style={{ display: "flex", gap: 12, alignItems: "flex-start", cursor: "pointer" }}>
      <input type="checkbox" checked={on} onChange={(e) => set(e.target.checked)} style={{ width: 20, height: 20, accentColor: "var(--purple)", marginTop: 2 }} />
      <span className="small"><strong>{title}.</strong> {text}</span>
    </label>
  );
}
