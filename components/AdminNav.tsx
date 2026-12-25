"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { logoutAction } from "@/app/admin/actions";
import { Goo } from "./Goo";

// The admin is served at the root of its own domain (proxy.ts), so links have no /admin prefix.
export const ADMIN_NAV: [string, string][] = [
  ["/", "Overview"], ["/wallets", "Wallets"], ["/share", "Share kit"], ["/tokens", "Tokens"], ["/settings", "Settings"], ["/rounds", "Rounds"], ["/logs", "Logs"],
];

export function AdminNav({ signedIn }: { signedIn: boolean }) {
  const path = usePathname().replace(/^\/admin(?=\/|$)/, "") || "/";
  const on = (h: string) => (h === "/" ? path === "/" : path === h || path.startsWith(`${h}/`));
  return (
    <header className="topbar">
      <Goo style={{ gap: 6, alignItems: "center" }} highlight="lav">
        <span className="logo-dot" data-goo="soft"><img src="/tiles.svg" alt="" width={32} height={32} /></span>
        <nav aria-label="Admin" className="navlinks" data-goo="soft">
          <span className="navlink" style={{ fontWeight: 800, cursor: "default" }}>Admin</span>
          {signedIn && ADMIN_NAV.map(([h, l]) => (
            <Link key={h} href={h} className="navlink" data-goo-item aria-current={on(h) ? "page" : undefined}>{l}</Link>
          ))}
        </nav>
        {signedIn && (
          <form action={logoutAction} data-goo="soft" className="navlinks">
            <button className="navlink" type="submit" style={{ background: "none", border: 0, font: "inherit", cursor: "pointer" }}>Log out</button>
          </form>
        )}
      </Goo>
    </header>
  );
}
