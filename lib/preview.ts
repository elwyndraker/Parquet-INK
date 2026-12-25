import { createHash, createHmac, timingSafeEqual } from "node:crypto";

// Site preview: lets the admin see the real public site while Coming Soon is on.
//
// Only the admin panel, behind the admin password, can start one: its "Open
// site preview" button signs a pass that works for LINK_SECONDS and opens
// SITE_URL/preview?pass=... The public site checks the pass and swaps it for a
// preview cookie on that browser for COOKIE_SECONDS. The pass and the cookie
// only lift the Coming Soon screen; they never open the admin.
//
// Both are signed with `previewSecret`, a random value kept in the config
// table (so the web service needs no extra variable). "End all previews"
// replaces it, which voids every pass and cookie within a few seconds.

export const PREVIEW_PATH = "/preview";
export const PREVIEW_COOKIE = "parquet_ink_preview";
/** Not secret: only tells the page to show the preview bar. */
export { PREVIEW_FLAG_COOKIE } from "./previewFlag";
export const LINK_SECONDS = 120;
export const COOKIE_SECONDS = 12 * 3600;

type Kind = "link" | "cookie";

const sign = (secret: string, kind: Kind, expires: string) => createHmac("sha256", secret).update(`preview-${kind}:${expires}`).digest("base64url");
const digest = (s: string) => createHash("sha256").update(s).digest();

/** A signed token of `kind` that expires after `seconds`. */
export function mintPreview(secret: string, kind: Kind, seconds: number): string {
  const expires = String(Date.now() + seconds * 1000);
  return `${expires}.${sign(secret, kind, expires)}`;
}

export function verifyPreview(secret: string | null, kind: Kind, token: string | null | undefined): boolean {
  if (!secret || !token) return false;
  const [expires, sig] = token.split(".");
  if (!expires || !sig || !timingSafeEqual(digest(sig), digest(sign(secret, kind, expires)))) return false;
  return Number(expires) > Date.now();
}
