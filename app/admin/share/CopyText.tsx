"use client";

import { useState } from "react";

/** Copies text, and says so for a moment. */
export function CopyText({ text, label = "Copy text", className = "btn", name }: { text: string; label?: string; className?: string; name?: string }) {
  const [done, setDone] = useState<"ok" | "fail" | null>(null);
  async function copy() {
    try { await navigator.clipboard.writeText(text); setDone("ok"); }
    catch { setDone("fail"); } // the clipboard needs https or localhost; the text is still selectable
    setTimeout(() => setDone(null), 1800);
  }
  return <button type="button" className={className} onClick={copy} aria-live="polite" aria-label={name && !done ? `${label} ${name}` : undefined}>{done === "ok" ? "Copied" : done === "fail" ? "Select the text instead" : label}</button>;
}
