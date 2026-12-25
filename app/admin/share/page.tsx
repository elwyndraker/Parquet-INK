import { Loader } from "@/components/Loader";
import { requireAdmin } from "@/lib/admin/auth";
import { shareStats } from "@/lib/admin/data";
import { CARDS } from "@/lib/admin/share-cards";
import { ready } from "@/lib/ready";
import { CopyText } from "./CopyText";

export const metadata = { title: "Share kit" };

export default async function ShareKit() {
  await requireAdmin();
  await ready();
  const stats = await shareStats();
  const v = Date.now(); // fresh numbers on every visit, never a cached image

  return (
    <div className="panes fill" style={{ gridTemplateColumns: "1fr" }}>
      <section className="pane">
        <div className="pane-head"><h2>Share kit</h2><span className="muted small">Live numbers · 1200×675 for X</span></div>
        <div className="pane-in stack" style={{ gap: 18 }}>
          <p className="muted" style={{ margin: 0, maxWidth: 760 }}>
            Ready-made posts: each poster with its text, built from the site&apos;s live numbers. Download the image, copy the text, post.
            <strong> Post on X</strong> opens a draft with the text filled in; attach the downloaded image there.
          </p>
          {CARDS.map((c) => {
            const text = c.text(stats);
            return (
              <article key={c.id} className="card share-post">
                <div className="share-preview">
                  <Loader label={`Rendering ${c.title}`} />
                  <img src={`/share/card/${c.id}?v=${v}`} alt={`${c.title} poster`} width={1200} height={675} loading="lazy" />
                </div>
                <div className="stack" style={{ padding: 20, gap: 12, minWidth: 0 }}>
                  <div>
                    <h3 style={{ fontSize: 20 }}>{c.title}</h3>
                    <p className="muted small" style={{ margin: "4px 0 0" }}>{c.blurb}</p>
                  </div>
                  <pre className="share-text">{text}</pre>
                  <div className="row" style={{ gap: 8 }}>
                    <CopyText text={text} />
                    <a className="btn soft" href={`/share/card/${c.id}?download=1&v=${v}`} download>Download PNG</a>
                    <a className="btn ghost" href={`https://x.com/intent/post?text=${encodeURIComponent(text)}`} target="_blank" rel="noopener noreferrer">Post on X ↗</a>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      </section>
    </div>
  );
}
