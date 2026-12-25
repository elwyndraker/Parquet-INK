"use client";

import { BRAND } from "@/lib/brand";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { Goo } from "./Goo";
import { ConnectButton } from "./Wallet";

export const NAV: [string, string][] = [
  ["/coins", "Coins"], ["/launch", "Launch"], ["/protocols", "Protocols"], ["/board", "The board"],
  ["/rewards", "My rewards"], ["/transparency", "Transparency"], ["/docs", "Docs"],
];

/** The floating pill nav: logo, links and wallet melt together in lavender ink. */
export function NavBar() {
  const path = usePathname();
  const [open, setOpen] = useState(false);
  useEffect(() => setOpen(false), [path]);
  const on = (h: string) => path === h || path.startsWith(`${h}/`) || (h === "/coins" && path.startsWith("/coin/"));

  return (
    <header className="topbar">
      <Goo style={{ gap: 6, alignItems: "center" }} highlight="lav">
        <Link href="/" className="logo-dot" data-goo="soft" aria-label={BRAND + " home"}>
          <img src="/tiles.svg" alt="" width={32} height={32} /><strong>{BRAND}</strong>
        </Link>
        <nav aria-label="Main" className="navlinks" data-goo="soft">
          {NAV.map(([h, l]) => (
            <Link key={h} href={h} className={`navlink ${h === "/launch" ? "keep" : ""}`} data-goo-item aria-current={on(h) ? "page" : undefined}>{l}</Link>
          ))}
          <button type="button" className="navlink keep nav-burger" data-goo-item aria-expanded={open} aria-controls="mobile-menu" onClick={() => setOpen((o) => !o)} style={{ border: 0, background: "none", cursor: "pointer" }}>
            {open ? "Close" : "Menu"}
          </button>
        </nav>
        <ConnectButton />
      </Goo>
      {open && (
        <nav id="mobile-menu" className="mobile-menu" aria-label="Menu">
          {NAV.map(([h, l]) => <Link key={h} href={h} aria-current={on(h) ? "page" : undefined}>{l}</Link>)}
        </nav>
      )}
    </header>
  );
}
