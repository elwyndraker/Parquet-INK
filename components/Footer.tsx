import Link from "next/link";

/** Footer line that sits at the bottom of a page's last panel. */
export function Footer() {
  return (
    <footer className="footer">
      <strong style={{ color: "var(--text)" }}>PARQUET</strong>
      <span>on Ink</span>
      <Link href="/transparency">Transparency</Link>
      <Link href="/docs">Docs</Link>
      <span>Coins launch on Krakt or Hookit · rewards are xStocks bought through LI.FI · Ink mainnet</span>
    </footer>
  );
}
