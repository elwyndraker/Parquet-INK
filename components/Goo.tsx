"use client";

import { useCallback, useLayoutEffect, useRef, useState, type ReactNode } from "react";

/**
 * The Ink "melt". Children marked with data-goo="lav|soft|panel|dark|purple" get their background
 * drawn as a blob in a layer underneath, and the whole layer runs through the SVG goo filter
 * (GooDefs), so neighbouring pills melt into each other. Items marked data-goo-item get a liquid
 * highlight that slides to whichever one is hovered (or aria-current when nothing is).
 * The real buttons and links stay on top, crisp and clickable; before hydration they keep their
 * own background, so nothing is missing without JavaScript.
 */
type Blob = { x: number; y: number; w: number; h: number; tone: string; r: string };
const PAD = 14; // .goo-bg extends this far outside the box so the blur has room

export function Goo({ children, className = "", style, highlight = "lav" }: { children: ReactNode; className?: string; style?: React.CSSProperties; highlight?: string }) {
  const box = useRef<HTMLDivElement>(null);
  const fg = useRef<HTMLDivElement>(null);
  const [blobs, setBlobs] = useState<Blob[]>([]);
  const [items, setItems] = useState<(Blob & { current: boolean })[]>([]);
  const [hot, setHot] = useState<number | null>(null);
  const [hotItem, setHotItem] = useState<number | null>(null);
  const [press, setPress] = useState<number | null>(null);

  const measure = useCallback(() => {
    const el = box.current, f = fg.current;
    if (!el || !f) return;
    const base = el.getBoundingClientRect();
    const rect = (n: HTMLElement, tone: string) => {
      const r = n.getBoundingClientRect();
      return { x: r.left - base.left + PAD, y: r.top - base.top + PAD, w: r.width, h: r.height, tone, r: getComputedStyle(n).borderRadius };
    };
    setBlobs([...f.querySelectorAll<HTMLElement>("[data-goo]")].filter((n) => n.offsetParent !== null).map((n) => rect(n, n.dataset.goo || "soft")));
    setItems([...f.querySelectorAll<HTMLElement>("[data-goo-item]")].filter((n) => n.offsetParent !== null).map((n) => ({ ...rect(n, highlight), current: n.getAttribute("aria-current") === "page" })));
  }, [highlight]);

  useLayoutEffect(() => {
    measure();
    const f = fg.current!;
    const ro = new ResizeObserver(measure);
    ro.observe(f);
    f.querySelectorAll("[data-goo],[data-goo-item]").forEach((n) => ro.observe(n));
    const mo = new MutationObserver(() => {
      f.querySelectorAll("[data-goo],[data-goo-item]").forEach((n) => ro.observe(n));
      measure();
    });
    mo.observe(f, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ["aria-current", "class", "data-goo"] });
    // On a window resize (or a phone turning) the blobs jump to their new places instead of sliding.
    const onResize = () => {
      const el = box.current;
      el?.setAttribute("data-snap", "");
      measure();
      requestAnimationFrame(() => requestAnimationFrame(() => el?.removeAttribute("data-snap")));
    };
    window.addEventListener("resize", onResize);
    // Corners follow the "ink" slider, so re-measure when it moves.
    return () => { ro.disconnect(); mo.disconnect(); window.removeEventListener("resize", onResize); };
  }, [measure]);

  const indexOf = (target: EventTarget | null, sel: string) => {
    const f = fg.current;
    const n = (target as HTMLElement | null)?.closest?.(sel);
    if (!f || !n) return null;
    const i = [...f.querySelectorAll<HTMLElement>(sel)].filter((x) => x.offsetParent !== null).indexOf(n as HTMLElement);
    return i < 0 ? null : i;
  };

  const cur = hotItem ?? items.findIndex((i) => i.current);
  const sel = cur >= 0 ? items[cur] : null;

  return (
    <div
      ref={box}
      className={`goo ${blobs.length ? "ready" : ""} ${className}`}
      style={style}
      onPointerOver={(e) => { setHot(indexOf(e.target, "[data-goo]")); setHotItem(indexOf(e.target, "[data-goo-item]")); }}
      onPointerLeave={() => { setHot(null); setHotItem(null); setPress(null); }}
      onPointerDown={(e) => setPress(indexOf(e.target, "[data-goo]"))}
      onPointerUp={() => setPress(null)}
    >
      <div className="goo-bg" aria-hidden="true">
        {blobs.map((b, i) => (
          <span key={i} className={`blob tone-${b.tone} ${hot === i ? "hot" : ""} ${press === i ? "press" : ""}`} style={{ left: b.x, top: b.y, width: b.w, height: b.h, borderRadius: b.r }} />
        ))}
        {sel && <span className={`blob tone-${sel.tone}`} style={{ left: sel.x, top: sel.y, width: sel.w, height: sel.h, borderRadius: sel.r }} />}
      </div>
      <div ref={fg} className="goo-fg">{children}</div>
    </div>
  );
}

/** The SVG filters the goo uses. Rendered once, in the root layout. */
export function GooDefs() {
  return (
    <svg width="0" height="0" aria-hidden="true" focusable="false" style={{ position: "absolute" }}>
      <defs>
        <filter id="goo" x="-20%" y="-50%" width="140%" height="200%" colorInterpolationFilters="sRGB">
          <feGaussianBlur id="goo-blur" in="SourceGraphic" stdDeviation="6" result="blur" />
          <feColorMatrix in="blur" mode="matrix" values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 22 -10" result="goo" />
          <feComposite in="SourceGraphic" in2="goo" operator="atop" />
        </filter>
        <filter id="goo-big" colorInterpolationFilters="sRGB">
          <feGaussianBlur in="SourceGraphic" stdDeviation="18" result="blur" />
          <feColorMatrix in="blur" mode="matrix" values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 26 -11" />
        </filter>
      </defs>
    </svg>
  );
}
