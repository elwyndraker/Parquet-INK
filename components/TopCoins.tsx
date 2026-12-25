"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import type { PublicRules } from "@/lib/settings";
import type { CoinView } from "@/lib/views";
import { liveNow, mmss, pct, usd } from "./format";
import { FlywheelIcon } from "./Protocol";

/** Compact live list: the top coins by market cap, what each has on air, and how full its pot is. */
export function TopCoins({ initial, rules, limit = 8 }: { initial: CoinView[]; rules: PublicRules; limit?: number }) {
  const [coins, setCoins] = useState(initial);
  const [nowSec, setNow] = useState(() => Math.floor(Date.now() / 1000));
  useEffect(() => {
    const t = setInterval(() => setNow(Math.floor(Date.now() / 1000)), 1000);
    const r = setInterval(() => fetch("/api/coins").then((x) => x.json()).then((d) => Array.isArray(d) && setCoins(d)).catch(() => {}), 15_000);
    return () => { clearInterval(t); clearInterval(r); };
  }, []);
  const top = useMemo(() => [...coins].sort((a, b) => b.mcUsd - a.mcUsd).slice(0, limit), [coins, limit]);

  if (!top.length) {
    return (
      <div className="well stack" style={{ alignItems: "flex-start" }}>
        <strong>No coins launched yet.</strong>
        <span className="muted small">The first coin launched here shows up in this list, with its pot filling live.</span>
        <Link className="btn sm" href="/launch">Launch the first coin</Link>
      </div>
    );
  }
  return (
    <div className="stack" style={{ gap: 8 }}>
      {top.map((c) => {
        const live = liveNow(c.basket, c.launchedAt, nowSec, rules.turnSeconds);
        const target = c.protocol === "flywheel" ? rules.flywheelUsd : rules.payoutUsd;
        return (
          <Link key={c.address} href={`/coin/${c.address}`} className="card" style={{ padding: "12px 14px" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
              <span className="coin-badge sm">{c.logo ? <img src={c.logo} alt="" /> : c.name.charAt(0)}</span>
              <span className="grow">
                <span style={{ fontWeight: 700 }}>{c.symbol}</span>{" "}
                <span className="muted small">{c.protocol === "flywheel" ? <><FlywheelIcon size={12} /> burns itself</> : <>on air <strong style={{ color: "var(--text)" }}>{live.symbol}</strong> <span className="mono" suppressHydrationWarning>{mmss(live.left)}</span></>}</span>
              </span>
              <span style={{ textAlign: "right" }}>
                <span className="mono small" style={{ display: "block", fontWeight: 700 }}>{usd(c.mcUsd)}</span>
                <span className="mono small" style={{ color: c.change24h === null ? "var(--muted)" : c.change24h >= 0 ? "var(--good)" : "var(--bad)" }}>{pct(c.change24h)}</span>
              </span>
            </div>
            <div className={`meter ${c.potUsd >= target ? "full" : ""}`} style={{ height: 6, marginTop: 10 }} title={`Pot ${usd(c.potUsd)} of $${target}`}>
              <div style={{ width: `${Math.min(100, (c.potUsd / Math.max(target, 0.01)) * 100)}%` }} />
            </div>
          </Link>
        );
      })}
    </div>
  );
}
