import { Done, Problem } from "@/components/Problem";
import { short, usd } from "@/components/format";
import { requireAdmin } from "@/lib/admin/auth";
import { tokenUsage } from "@/lib/admin/data";
import { EXPLORER } from "@/lib/config";
import { matches, searchTerm } from "@/lib/search";
import { allTokens, buyableMap, CATEGORIES, hasLp, isBuiltIn, isOffered, tokenStatus, type Buyable, type TokenInfo, type TokenStatus } from "@/lib/tokens";
import { ready } from "@/lib/ready";
import { addTokenAction, checkTokenAction, editTokenAction, removeTokenAction } from "../actions";

const MAX_ROWS = 150;
const NOW: Record<TokenStatus, string> = { buyable: "buyable", closed: "closed now", price: "bad price", "no-lp": "No LP", unchecked: "not checked" };
export const metadata = { title: "Tokens" };

export default async function TokensPage({ searchParams }: { searchParams: Promise<{ ok?: string; e?: string; q?: string; show?: string }> }) {
  await requireAdmin();
  await ready();
  const { ok, e, q = "", show = "all" } = await searchParams;
  const [usage, buyable] = await Promise.all([tokenUsage(), buyableMap()]);
  const s = searchTerm(q);
  const list = allTokens().filter((t) => t.type !== "native");
  const rows = list
    .filter((t) => matches(s, t))
    .filter((t) => show === "all" || (show === "added" ? t.added : show === "off" ? !t.reward : show === "buyable" ? buyable.get(t.address.toLowerCase())?.ok : show === "no-lp" ? tokenStatus(t, buyable.get(t.address.toLowerCase())) === "no-lp" : t.category === show))
    .sort((a, b) => Number(!!a.catalog) - Number(!!b.catalog) || Number(!!b.category) - Number(!!a.category) || Number(!!b.added) - Number(!!a.added) || a.symbol.localeCompare(b.symbol));
  const filters = [["all", "All"], ...CATEGORIES.map((c) => [c.id, c.label]), ["buyable", "Buyable now"], ["no-lp", "No LP"], ["added", "Added by you"], ["off", "Switched off"]];

  return (
    <div className="panes c2r fill">
      <aside className="pane">
        <div className="pane-in stack" style={{ gap: 16 }}>
          <h1 style={{ fontSize: "clamp(28px, 3vw, 40px)" }}>Tokens</h1>
          <p className="muted small" style={{ margin: 0 }}>Everything creators can pick as a reward. Add any token on Ink by its address: it only has to be buyable with ETH through LI.FI. Changes show on the site and in the worker within a few seconds. Creators can only pick tokens the worker could buy in the last 7 days. The rest are listed on the site as No LP and open up by themselves once someone sells them.</p>
          <Problem message={e} /><Done message={ok} />
          <form className="card stack" style={{ padding: 16, gap: 12 }}>
            <h2 style={{ fontSize: 17 }}>Add a token</h2>
            <div><label className="lbl" htmlFor="address">Contract address</label><input id="address" name="address" className="input mono" placeholder="0x…" required pattern="0x[0-9a-fA-F]{40}" /></div>
            <div>
              <label className="lbl" htmlFor="type">Kind</label>
              <select id="type" name="type" className="input" defaultValue="stock"><option value="stock">Stock</option><option value="etf">ETF / fund</option><option value="crypto">Crypto</option></select>
            </div>
            <div>
              <label className="lbl" htmlFor="category">Shelf</label>
              <select id="category" name="category" className="input" defaultValue=""><option value="">None</option>{CATEGORIES.map((c) => <option key={c.id} value={c.id}>{c.label}: {c.help.toLowerCase()}</option>)}</select>
            </div>
            <div><label className="lbl" htmlFor="symbol">Symbol (optional)</label><input id="symbol" name="symbol" className="input mono" maxLength={12} placeholder="from the contract" /></div>
            <div className="muted small">The check makes sure it&apos;s a normal token and how much a $50 and a $500 buy through LI.FI lose against its price. xStocks quote mostly during US market hours.</div>
            <div className="row" style={{ gap: 8 }}>
              <button className="btn soft" formAction={checkTokenAction}>Check only</button>
              <button className="btn" formAction={addTokenAction}>Check &amp; add</button>
            </div>
          </form>
        </div>
      </aside>
      <section className="pane">
        <div className="pane-head"><h2>The list ({list.length.toLocaleString()})</h2></div>
        <div className="pane-in stack" style={{ gap: 14 }}>
          <form className="row" style={{ gap: 8 }}>
            <label className="sr" htmlFor="q">Search</label>
            <input id="q" name="q" type="search" className="input" defaultValue={q} placeholder="Search symbol, name, or paste an address" style={{ flex: "1 1 240px", maxWidth: 380 }} />
            <div className="pill-group">{filters.map(([k, l]) => <button key={k} name="show" value={k} className="pill" aria-pressed={show === k}>{l}</button>)}</div>
          </form>
          <div className="card"><div className="table-wrap">
            <table className="t" style={{ minWidth: 820 }}>
              <thead><tr><th>Token</th><th>Kind</th><th>Shelf</th><th>Used</th><th>Now</th><th></th></tr></thead>
              <tbody>
                {rows.length === 0 && <tr><td colSpan={6} className="muted">Nothing matches.</td></tr>}
                {rows.slice(0, MAX_ROWS).map((t) => <Row key={t.address} t={t} coins={usage.inBaskets.get(t.symbol) ?? 0} paid={usage.paid.get(t.symbol) ?? 0} buyable={buyable.get(t.address.toLowerCase()) ?? null} />)}
              </tbody>
            </table>
          </div></div>
          {rows.length > MAX_ROWS && <p className="muted small" style={{ margin: 0 }}>Showing {MAX_ROWS} of {rows.length.toLocaleString()}. Search to find the rest.</p>}
        </div>
      </section>
    </div>
  );
}

function Row({ t, coins, paid, buyable }: { t: TokenInfo; coins: number; paid: number; buyable: Buyable | null }) {
  return (
    <tr style={t.reward ? undefined : { opacity: 0.55 }}>
      <td>
        <div className="row" style={{ gap: 8, flexWrap: "nowrap" }}>
          {t.icon ? <img src={t.icon} alt="" width={26} height={26} style={{ borderRadius: 99 }} /> : <span className="coin-badge sm">{t.symbol[0]}</span>}
          <div>
            <strong>{t.symbol}</strong>{t.category && <span className="chip" style={{ marginLeft: 6, fontSize: 11 }}>{t.category}</span>}
            <div className="small">{t.name}</div>
            <a className="mono small" href={`${EXPLORER}/token/${t.address}`} target="_blank" rel="noreferrer">{short(t.address)}</a>
            <span className="muted small"> · {isBuiltIn(t.address) ? "built in" : "added by you"}{t.limited ? " · thin" : ""}</span>
          </div>
        </div>
      </td>
      <td>{t.type === "etf" ? "ETF" : t.type}</td>
      <td>
        <form action={editTokenAction} className="row" style={{ gap: 6, flexWrap: "nowrap" }}>
          <input type="hidden" name="address" value={t.address} />
          <select name="category" className="input" defaultValue={t.category ?? ""} style={{ minHeight: 36, width: 110, padding: "4px 8px" }} aria-label={`${t.symbol} shelf`}>
            <option value="">None</option>{CATEGORIES.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
          </select>
          <button className="btn sm ghost">Set</button>
        </form>
      </td>
      <td className="mono small">{coins} coins<br />{usd(paid)} paid</td>
      <td className="small" style={{ fontWeight: 700, color: buyable?.ok ? "var(--good)" : buyable ? "var(--muted)" : undefined }}>{!t.reward ? "Off" : isOffered(t, buyable ?? undefined) ? "On" : "Listed only"}<br /><span style={{ fontWeight: 500 }}>{NOW[tokenStatus(t, buyable ?? undefined)]}{buyable?.checkedAt && !buyable.ok && buyable.loss !== null ? ` (${(buyable.loss * 100).toFixed(1)}% off)` : ""}{hasLp(buyable ?? undefined) && <><br />${Math.round(buyable!.lpUsd!).toLocaleString("en-US")} LP</>}</span></td>
      <td>
        <div className="row" style={{ gap: 6 }}>
          <form action={editTokenAction}>
            <input type="hidden" name="address" value={t.address} /><input type="hidden" name="reward" value={String(!t.reward)} />
            <button className="btn sm soft" title={t.reward ? "Hide from new launches. Coins that already have it keep paying it." : "Show it to creators again"}>{t.reward ? "Switch off" : "Switch on"}</button>
          </form>
          {t.added && coins === 0 && (
            <form action={removeTokenAction}><input type="hidden" name="address" value={t.address} /><button className="btn sm sell">Remove</button></form>
          )}
        </div>
      </td>
    </tr>
  );
}
