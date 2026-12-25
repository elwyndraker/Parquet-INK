"use server";

import { redirect } from "next/navigation";
import { hasDb, logEvent, now, one, run, setConfig } from "@/lib/db";
import { tokenUsage } from "@/lib/admin/data";
import { login, logout, requireAdmin } from "@/lib/admin/auth";
import { previewSecret, rotatePreviewSecret, setComingSoon } from "@/lib/comingSoon";
import { LINK_SECONDS, PREVIEW_PATH, mintPreview } from "@/lib/preview";
import { SITE_URL } from "@/lib/config";
import { resetSetting, saveSettings } from "@/lib/settings";
import { checkToken, describeCheck, TokenCheckError } from "@/lib/token-check";
import { CATEGORIES, editToken, isBuiltIn, loadTokens, removeAddedToken, saveAddedToken, tokenByAddress, type Category } from "@/lib/tokens";

// Every action re-checks the session: server actions are public endpoints.
// The admin panel talks to the database directly; there is no admin API and no admin token.

const go = (page: string, q: "e" | "ok", msg: string): never => redirect(`${page}${page.includes("?") ? "&" : "?"}${q}=${encodeURIComponent(msg)}`);
/** Everything the admin saves lives in the database: without one, say so instead of crashing. */
const needDb = (page: string) => {
  if (!hasDb) go(page, "e", "Not saved: there is no database yet. Set DATABASE_URL (the same Postgres connection string) on both the website and the admin service, then try again.");
};
const errMsg = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 400);

export async function loginAction(form: FormData) {
  const err = await login(String(form.get("password") ?? ""));
  if (err) redirect(`/login?e=${encodeURIComponent(err)}`);
  redirect("/");
}

export async function logoutAction() {
  await logout();
  redirect("/login");
}

export async function saveSettingsAction(form: FormData) {
  await requireAdmin();
  needDb("/settings");
  const values = Object.fromEntries([...form.entries()].filter(([k, v]) => !k.startsWith("$") && typeof v === "string")) as Record<string, string>;
  let changes: string[] = [];
  try {
    changes = await saveSettings(values);
  } catch (e) {
    go("/settings", "e", errMsg(e));
  }
  for (const c of changes) await logEvent("info", `admin: ${c}`);
  go("/settings", "ok", changes.length ? `Saved ${changes.length} change${changes.length === 1 ? "" : "s"}.` : "Nothing changed.");
}

export async function resetSettingAction(form: FormData) {
  await requireAdmin();
  needDb("/settings");
  const d = await resetSetting(String(form.get("key") ?? ""));
  if (!d) go("/settings", "e", "unknown setting");
  await logEvent("info", `admin: ${d!.label} reset to default`);
  go("/settings", "ok", `${d!.label} is back to its default.`);
}

export async function setPausedAction(form: FormData) {
  await requireAdmin();
  needDb("/");
  const paused = form.get("paused") === "true";
  await setConfig("paused", String(paused));
  await logEvent("warn", `admin: payouts ${paused ? "PAUSED for every coin" : "resumed"}`);
  redirect("/");
}

export async function setComingSoonAction(form: FormData) {
  await requireAdmin();
  needDb("/");
  const on = form.get("on") === "true";
  await setComingSoon(on);
  await logEvent("warn", `admin: Coming soon ${on ? "ON: the public site shows only the Coming soon screen" : "OFF: the public site is open"}`);
  redirect("/");
}

/** Opens the real site in this browser while Coming soon is on (a 2-minute signed pass). */
export async function previewAction() {
  await requireAdmin();
  needDb("/");
  const pass = mintPreview(await previewSecret(), "link", LINK_SECONDS);
  redirect(`${SITE_URL}${PREVIEW_PATH}?pass=${encodeURIComponent(pass)}`);
}

export async function endPreviewsAction() {
  await requireAdmin();
  needDb("/");
  await rotatePreviewSecret();
  await logEvent("info", "admin: ended every site preview");
  redirect("/");
}

const coinOf = async (address: unknown) => {
  const c = await one<{ address: string; symbol: string }>("SELECT address, symbol FROM coins WHERE address = ?", String(address ?? "").toLowerCase());
  if (!c) go("/", "e", "unknown coin");
  return c!;
};

export async function holdCoinAction(form: FormData) {
  await requireAdmin();
  needDb("/");
  const c = await coinOf(form.get("coin"));
  const hold = form.get("hold") === "true";
  if (hold) await setConfig(`hold:${c.address}`, "1");
  else await run("DELETE FROM config WHERE key = ?", `hold:${c.address}`);
  await logEvent("warn", `admin: ${c.symbol} payouts ${hold ? "on hold" : "resumed"}`);
  redirect("/");
}

export async function snapshotNowAction(form: FormData) {
  await requireAdmin();
  needDb("/");
  const c = await coinOf(form.get("coin"));
  await run("UPDATE coins SET next_snapshot_at = ? WHERE address = ?", now(), c.address);
  await logEvent("info", `admin: snapshot requested for ${c.symbol}`);
  redirect("/");
}

// ---------------------------------------------------------------- reward tokens

const tokenForm = (form: FormData) => ({
  address: String(form.get("address") ?? "").trim(), type: String(form.get("type") ?? "crypto"),
  symbol: String(form.get("symbol") ?? "").trim(), category: String(form.get("category") ?? ""),
});

async function checked(form: FormData) {
  await loadTokens();
  try {
    return await checkToken(tokenForm(form));
  } catch (e) {
    if (e instanceof TokenCheckError) go("/tokens", "e", e.message);
    throw e;
  }
}

export async function checkTokenAction(form: FormData) {
  await requireAdmin();
  const r = await checked(form);
  go("/tokens", "ok", `Check passed: ${describeCheck(r!)} Press Add to list it.`);
}

export async function addTokenAction(form: FormData) {
  await requireAdmin();
  needDb("/tokens");
  const r = (await checked(form))!;
  await saveAddedToken(r.token);
  await logEvent("info", `admin: added reward token ${describeCheck(r)} ${r.token.address}`);
  go("/tokens", "ok", `Added: ${describeCheck(r)} It's live within a few seconds.`);
}

export async function editTokenAction(form: FormData) {
  await requireAdmin();
  needDb("/tokens");
  await loadTokens();
  const t = tokenByAddress(String(form.get("address") ?? ""));
  if (!t || t.type === "native") go("/tokens", "e", "unknown token");
  const edit: { reward?: boolean; category?: Category | null } = {};
  if (form.has("reward")) edit.reward = form.get("reward") === "true";
  if (form.has("category")) {
    const cat = String(form.get("category") ?? "");
    if (cat && !CATEGORIES.some((c) => c.id === cat)) go("/tokens", "e", "unknown shelf");
    edit.category = (cat || null) as Category | null;
  }
  await editToken(t!.address, edit);
  await logEvent("info", `admin: ${t!.symbol} ${edit.reward !== undefined ? (edit.reward ? "switched on" : "switched off") : ""}${edit.category !== undefined ? ` shelf → ${edit.category ?? "none"}` : ""}`.trim());
  go("/tokens", "ok", "Saved.");
}

export async function removeTokenAction(form: FormData) {
  await requireAdmin();
  needDb("/tokens");
  await loadTokens();
  const t = tokenByAddress(String(form.get("address") ?? ""));
  if (!t || t.type === "native") go("/tokens", "e", "unknown token");
  if (isBuiltIn(t!.address)) go("/tokens", "e", "Built-in tokens can be switched off, not removed.");
  const used = (await tokenUsage()).inBaskets.get(t!.symbol) ?? 0;
  if (used || (await one("SELECT 1 FROM round_payouts WHERE token = ? LIMIT 1", t!.symbol)) || (await one("SELECT 1 FROM carry WHERE token = ? AND amount != '0'", t!.address.toLowerCase()))) {
    go("/tokens", "e", `${t!.symbol} is already used by coins or payouts. Switch it off instead: those coins keep paying it.`);
  }
  await removeAddedToken(t!.address);
  await logEvent("info", `admin: removed reward token ${t!.symbol}`);
  go("/tokens", "ok", "Removed.");
}
