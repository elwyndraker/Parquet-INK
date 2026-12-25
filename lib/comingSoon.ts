import { randomBytes } from "node:crypto";
import { getConfig, hasDb, setConfig } from "./db";

/**
 * The admin panel's "Coming soon" switch, kept in the shared config table so the admin service
 * can flip it for the website with no redeploy. proxy.ts reads it on every public request (with
 * a 3-second cache) and, while it is on, serves only the Coming Soon page: real pages, data and
 * API answers never leave the server.
 */
const KEY = "comingSoon";
const SECRET_KEY = "previewSecret";
const CACHE_MS = 3_000;
let cache: { at: number; on: boolean; secret: string | null } | undefined;

export async function comingSoonState(): Promise<{ on: boolean; secret: string | null }> {
  if (cache && Date.now() - cache.at < CACHE_MS) return cache;
  if (!hasDb) {
    // No database: the env var decides, so a fresh deploy can still start hidden.
    return { on: process.env.COMING_SOON === "true", secret: null };
  }
  try {
    const [on, secret] = await Promise.all([getConfig(KEY, process.env.COMING_SOON ?? "false"), getConfig(SECRET_KEY, "")]);
    cache = { at: Date.now(), on: on === "true", secret: secret || null };
  } catch (e) {
    console.error(`coming-soon check failed: ${(e as Error).message}`);
    // Can't read the switch: keep the last known state; with none, stay hidden rather than leak a page meant to be hidden.
    return cache ?? { on: true, secret: null };
  }
  return cache;
}

export async function setComingSoon(on: boolean) {
  await setConfig(KEY, on ? "true" : "false");
  cache = undefined;
}

/** The secret site previews are signed with; created on first use. */
export async function previewSecret(): Promise<string> {
  const s = await getConfig(SECRET_KEY, "");
  if (s) return s;
  const fresh = randomBytes(32).toString("base64url");
  await setConfig(SECRET_KEY, fresh);
  return fresh;
}

/** "End all previews": a new secret voids every pass and cookie. */
export async function rotatePreviewSecret() {
  await setConfig(SECRET_KEY, randomBytes(32).toString("base64url"));
  cache = undefined;
}
