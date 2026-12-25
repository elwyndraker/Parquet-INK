import Link from "next/link";
import { Goo } from "@/components/Goo";

export default function NotFound() {
  return (
    <div className="panes fill" style={{ gridTemplateColumns: "1fr" }}>
      <section className="pane">
        <div className="pane-in stack" style={{ alignItems: "center", justifyContent: "center", textAlign: "center", minHeight: "100%", gap: 18 }}>
          <div className="stack-panel" aria-hidden="true" style={{ maxWidth: 420 }} />
          <h1 style={{ fontSize: "clamp(32px, 4vw, 52px)" }}>Page not found.</h1>
          <p className="muted" style={{ margin: 0 }}>Nothing lives at this address. If it was a coin, check the link.</p>
          <Goo><Link className="btn" data-goo="lav" href="/coins">Browse coins</Link><Link className="btn soft" data-goo="soft" href="/">Home</Link></Goo>
        </div>
      </section>
    </div>
  );
}
