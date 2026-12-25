"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { matches, searchTerm } from "@/lib/search";
import type { PublicRules } from "@/lib/settings";
import type { CoinView } from "@/lib/views";
import { CoinCard } from "./CoinCard";
import { Footer } from "./Footer";
import { liveNow } from "./format";
import { SHELVES, shelfOf, type ShelfId } from "./Shelf";

const SORTS = [["new", "New"], ["trending", "Trending"], ["mcap", "Market cap"], ["about", "About to pay"], ["top", "Top payers"], ["yield", "Best yield"]] as const;
type Sort = (typeof SORTS)[number][0];

/** The coins page: filters in the left panel, the live grid in the right one. */
export function CoinFeed({ initial, rules }: { initial: CoinView[]; rules: PublicRules }) {
  const [coins, setCoins] = useState(initial);
  const [nowSec, setNow] = useState(() => Math.floor(Date.now() / 1000));
  const [tab, setTab] = useState<Sort>("new");
  const [air, setAir] = useState("Any");
  const [shelf, setShelf] = useState<ShelfId | "any">("any");
  const [proto, setProto] = useState<"any" | "rewards" | "flywheel">("any");
  const [q, setQ] = useState("");

  useEffect(() => {
    const t = setInterval(() => setNow(Math.floor(Date.now() / 1000)), 1000);
    const r = setInterval(() => fetch("/api/coins").then((x) => x.json()).then((d) => Array.isArray(d) && setCoins(d)).catch(() => {}), 15_000);
    return () => { clearInterval(t); clearInterval(r); };
  }, []);

  const shown = useMemo(() => {
    let list = coins.map((c) => ({ c, live: liveNow(c.basket, c.launchedAt, nowSec, rules.turnSeconds) }));
    if (air !== "Any") list = list.filter((x) => x.live.symbol === air);
    if (shelf !== "any") list = list.filter(({ c }) => c.basket.some((b) => shelfOf(c.categories[b]) === shelf));
    if (proto !== "any") list = list.filter(({ c }) => c.protocol === proto);
    const s = searchTerm(q);
    if (s) list = list.filter(({ c }) => matches(s, c));
    const by: Record<Sort, (a: CoinView, b: CoinView) => number> = {
      new: (a, b) => b.launchedAt - a.launchedAt,
      trending: (a, b) => b.vol24hUsd - a.vol24hUsd,
      mcap: (a, b) => b.mcUsd - a.mcUsd,
      about: (a, b) => b.potUsd - a.potUsd,
      top: (a, b) => b.paidUsd - a.paidUsd,
      yield: (a, b) => b.yield7d.per100 - a.yield7d.per100,
    };
    return list.sort((a, b) => by[tab](a.c, b.c));
  }, [coins, nowSec, tab, air, shelf, proto, q, rules.turnSeconds]);

  const airOptions = useMemo(() => ["Any", ...Array.from(new Set(coins.map((c) => liveNow(c.basket, c.launchedAt, nowSec, rules.turnSeconds).symbol).filter(Boolean))).sort()], [coins, nowSec, rules.turnSeconds]);

  return (
    <div className="interior market">
      <header className="mast">
        <div>
          <span className="network">Coin explorer</span>
          <h1>All coins</h1>
          <p>Find a coin by its rewards, trading activity or next payout.</p>
        </div>
        <Link href="/launch" className="btn">Launch a coin ↗</Link>
      </header>
      <aside className="region" aria-label="Filters">
        <div className="stack" style={{ gap: 20 }}>


          <div>
            <label className="lbl" htmlFor="coin-search">Search</label>
            <input id="coin-search" className="input" type="search" placeholder="Name, ticker or address" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
          <label className="sort">Sort by
            <select className="input" value={tab} onChange={e => setTab(e.target.value as Sort)}>
              {SORTS.map(([key, text]) => <option value={key} key={key}>{text}</option>)}
            </select>
          </label>
          <details className="filters">
            <summary>Filters {shelf !== "any" || proto !== "any" || air !== "Any" ? "•" : ""}</summary>
            <div className="filter-options">
          <div>
            <div className="lbl">Pays in</div>
            <div className="pill-group" role="group" aria-label="Pays in">
              {(["any", "stock", "pre-ipo", "yield"] as const).map((k) => <button key={k} type="button" className="pill" aria-pressed={shelf === k} onClick={() => setShelf(k)}>{k === "any" ? "Anything" : SHELVES[k].label}</button>)}
            </div>
          </div>
          <div>
            <div className="lbl">Protocol</div>
            <div className="pill-group" role="group" aria-label="Protocol">
              {([["any", "All"], ["rewards", "Stock rewards"], ["flywheel", "Flywheel"]] as const).map(([k, l]) => <button key={k} type="button" className="pill" aria-pressed={proto === k} onClick={() => setProto(k)}>{l}</button>)}
            </div>
          </div>
          <div>
            <div className="lbl">On air now</div>
            <div className="row" style={{ gap: 6 }}>
              {airOptions.map((s) => <button key={s} type="button" className={`chip ${air === s ? "on" : ""}`} aria-pressed={air === s} onClick={() => setAir(s)}>{s}</button>)}
            </div>
          </div>
              <button className="btn soft sm" type="button" onClick={() => {setShelf("any");setProto("any");setAir("Any")}}>Reset filters</button>
            </div>
          </details>
        </div>
      </aside>
      <section className="region" aria-label="Coins">
        <div className="section-title"><h2>{shown.length} {shown.length === 1 ? "coin" : "coins"}</h2><span className="muted small">Updates every 15 s</span></div>
        <div className="stack" style={{ gap: 24 }}>
          {shown.length === 0 ? (
            <div className="empty">
              {coins.length === 0 ? <><strong>No coins yet.</strong><Link className="btn sm" href="/launch">Launch the first one</Link></> : <span>No coin matches that. Try clearing a filter.</span>}
            </div>
          ) : (
            <div className="grid-cards">{shown.map(({ c, live }) => <CoinCard key={c.address} c={c} live={live} rules={rules} />)}</div>
          )}
          <Footer />
        </div>
      </section>
    </div>
  );
}
