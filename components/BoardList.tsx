"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { isAddressTerm, matches, searchTerm } from "@/lib/search";
import { Footer } from "./Footer";
import { short, usd } from "./format";
import type { TokenStatus } from "@/lib/tokens";
import { SHELVES, ShelfTag, STATUS, type ShelfId } from "./Shelf";

export type BoardToken = {
  symbol: string; name: string; address: string; type: string; limited: boolean; category: string | null; icon: string | null;
  shelf: ShelfId; price: number | null; coins: number; live: number; paid: number; status: TokenStatus; offered: boolean;
};

const KIND: Record<string, string> = { stock: "Stock", etf: "Fund", crypto: "Crypto" };
const ORDER: ShelfId[] = ["pre-ipo", "yield", "stock"];

/** The board: search and shelves on the left, every reward token on the right. */
export function BoardList({ tokens, initialQuery = "", maxBasket }: { tokens: BoardToken[]; initialQuery?: string; maxBasket: number }) {
  const [q, setQ] = useState(initialQuery);
  const [only, setOnly] = useState<ShelfId | "all">("all");
  const [ready, setReady] = useState(false);
  const term = searchTerm(q);
  const found = useMemo(() => tokens.filter((t) => matches(term, t)), [tokens, term]);
  const shelves = ORDER.map((id) => ({ id, list: tokens.filter((t) => t.shelf === id && (!ready || t.offered)) })).filter((s) => only === "all" || s.id === only);

  return (
    <div className="interior catalog">
      <header className="mast">
        <div>
          <span className="network">Reward tokens</span>
          <h1>The board</h1>
          <p>Choose up to {maxBasket} tokens for a coin. Holders receive whichever token is on air at payout time.</p>
        </div>
        <Link href="/launch" className="btn">Launch a coin ↗</Link>
      </header>
      <aside className="region" aria-label="About the board">
        <div className="stack" style={{ gap: 20 }}>

          <div>
            <label className="lbl" htmlFor="board-q">Search</label>
            <input id="board-q" className="input" type="search" value={q} onChange={(e) => setQ(e.target.value)} autoComplete="off" spellCheck={false} placeholder="Name, ticker, or paste an address" />
          </div>
          <div>
            <div className="lbl">Shelves</div>
            <div className="pill-group" role="group" aria-label="Shelves">
              <button type="button" className="pill" aria-pressed={only === "all"} onClick={() => setOnly("all")}>All <span className="mono muted">{tokens.length}</span></button>
              {ORDER.map((id) => (
                <button key={id} type="button" className="pill" aria-pressed={only === id} onClick={() => setOnly(id)}>
                  <span className="dot" style={{ background: SHELVES[id].color }} />{SHELVES[id].label} <span className="mono muted">{tokens.filter((t) => t.shelf === id).length}</span>
                </button>
              ))}
              <button type="button" className="pill" aria-pressed={ready} onClick={() => setReady(!ready)}>Can be paid out <span className="mono muted">{tokens.filter((t) => t.offered).length}</span></button>
            </div>
          </div>


        </div>
      </aside>
      <section className="region" aria-label="Reward tokens">
        <div className="stack" style={{ gap: 28 }}>
          {term ? (
            <section aria-live="polite" className="stack">
              <h2>{found.length ? `${found.length} ${found.length === 1 ? "match" : "matches"}` : "Not on the board"}</h2>
              {found.length === 0 ? (
                <div className="well">
                  {isAddressTerm(term)
                    ? <>No reward token has the address <span className="mono" style={{ overflowWrap: "anywhere" }}>{term}</span>. Only tokens on the board can be picked.</>
                    : <>Nothing matches “{q.trim()}”. Try the ticker (like TSLAx) or paste the token&apos;s address.</>}
                </div>
              ) : <Grid list={found} showAddress />}
            </section>
          ) : shelves.map(({ id, list }) => (
            <section key={id} id={id} className="stack" style={{ scrollMarginTop: 80 }}>
              <div>
                <h2 style={{ display: "flex", alignItems: "center", gap: 10 }}><span className="dot" style={{ background: SHELVES[id].color, width: 12, height: 12 }} />{SHELVES[id].label}</h2>
                <p className="muted" style={{ margin: "6px 0 0" }}>{SHELVES[id].blurb}</p>
              </div>
              {list.length === 0 ? <div className="well muted">Nothing on this shelf can be bought on Ink right now.</div> : <Grid list={list} />}
            </section>
          ))}
          <div className="notice lav small">
            <strong>Buyable now</strong> means someone on Ink sold it for ETH at a fair price at the last check. <strong>No LP</strong> means the stock exists on Ink but nobody sells it, so a coin can&apos;t pay it yet. That changes by itself once someone does. xStock market makers quote mostly during US market hours; when the one on air can&apos;t be bought, a round pays the next one in the coin&apos;s list instead.
           Stocks are <a href="https://xstocks.fi">xStocks</a>, backed 1:1 by shares.</div>
          <Footer />
        </div>
      </section>
    </div>
  );
}

const PAGE = 60;
function Grid({ list, showAddress }: { list: BoardToken[]; showAddress?: boolean }) {
  const [shown, setShown] = useState(PAGE);
  return (
    <>
    <div className="asset-list">
      {list.slice(0, shown).map((s) => (
        <div key={s.address} className={`ticket ${s.live ? "on" : ""}`}>
          <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 8 }}>
            {s.icon ? <img src={s.icon} alt="" loading="lazy" width={30} height={30} style={{ borderRadius: 99, background: "var(--panel)" }} /> : <span className="coin-badge sm">{s.symbol[0]}</span>}
            <span className="grow" style={{ minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={s.symbol}><span className="sym" style={{ fontSize: s.symbol.length > 7 ? 15 : 18 }}>{s.symbol}</span></span>
            {s.live > 0 ? <span className="chip" style={{ background: "var(--on-lav)", color: "var(--lav)" }}>On air</span> : <ShelfTag category={s.category} />}
          </div>
          <div className="small" style={{ opacity: 0.8, overflowWrap: "anywhere", minHeight: 20 }}>{s.name}</div>
          <div className="between" style={{ marginTop: 8 }}>
            <span className="mono" style={{ fontWeight: 700 }}>{s.price ? usd(s.price) : "—"}</span>
            <span className="small" style={{ opacity: 0.75 }}>{KIND[s.type] ?? s.type}{s.limited ? " · thin" : ""}</span>
          </div>
          <div className="small" style={{ marginTop: 6, opacity: 0.8 }}>
            {s.coins} {s.coins === 1 ? "coin" : "coins"} · paid {usd(s.paid)}
            {" · "}<span title={STATUS[s.status].help} style={{ fontWeight: 700, color: s.live ? undefined : STATUS[s.status].color }}>{STATUS[s.status].label}</span>
          </div>
          {showAddress && <div className="mono small" title={s.address} style={{ marginTop: 6, opacity: 0.7 }}>{short(s.address)}</div>}
        </div>
      ))}
    </div>
    {list.length > shown && <button type="button" className="btn soft" style={{ alignSelf: "center" }} onClick={() => setShown(shown + PAGE * 4)}>Show more ({(list.length - shown).toLocaleString()} left)</button>}
    </>
  );
}
