import type { Metadata } from "next";
import { BRAND } from "@/lib/brand";

export const metadata: Metadata = { title: "Coming soon", robots: { index: false } };

/** The only page anyone sees while the admin's "Coming soon" switch is on (proxy.ts rewrites every page here). */
export default function ComingSoon() {
  return (
    <main className="soon">
      <img className="soon-stack" src="/stack.svg" alt="" />
      <div className="soon-text">
        <h1>{BRAND}</h1>
        <p>Coming soon to Ink.</p>
      </div>
    </main>
  );
}
