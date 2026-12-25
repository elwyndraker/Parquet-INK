import data from "./tokens.json" with { type: "json" };
import xstocks from "./xstocks-ink.json" with { type: "json" };
import { NATIVE } from "./config";
import { all, detached, now, one, run } from "./db";

export type Category = "pre-ipo" | "yield";
export const CATEGORIES: { id: Category; label: string; help: string }[] = [
  { id: "pre-ipo", label: "Pre-IPO", help: "Companies not listed on an exchange yet" },
  { id: "yield", label: "Yield", help: "Tokens that earn on their own, like Treasury bills" },
];

export type TokenInfo = {
  symbol: string;
  name: string;
  type: "stock" | "etf" | "crypto" | "native";
  address: `0x${string}`;
  decimals: number;
  /** Can be picked for new launches. Switched-off tokens still pay out in coins that already have them. */
  reward: boolean;
  /** Thin liquidity: fine for normal rounds, capped for big ones. */
  limited: boolean;
  /** Shelf it's shown on. No category = plain stock / ETF / crypto. */
  category?: Category;
  /** Logo (xStocks' own icons). */
  icon?: string;
  /** From the full xStocks list (lib/xstocks-ink.json), not the hand-picked one. */
  catalog?: boolean;
  /** Added from the admin panel or `npm run rewards:add`, not in lib/tokens.json. */
  added?: boolean;
};

/** What the admin can change on a token. */
export type TokenEdit = { reward?: boolean; limited?: boolean; category?: Category | null };

export const ETH: TokenInfo = { symbol: "ETH", name: "Ether", type: "native", address: NATIVE, decimals: 18, reward: false, limited: false };
const PICKED = data.tokens as TokenInfo[];
const isFund = (name: string) => /\bETF\b|^(iShares|SPDR|Vanguard|ProShares|Direxion|Leverage Shares|State Street .*SPDR|United States Oil Fund)|Select Sector/.test(name);
/** The hand-picked rewards, then every other xStock on Ink (all have 18 decimals). Most have no LP: see tokenStatus. */
const BUILT_IN: TokenInfo[] = (() => {
  const picked = new Set(PICKED.map((t) => t.address.toLowerCase()));
  return [...PICKED, ...xstocks.filter((x) => !picked.has(x.address.toLowerCase())).map((x): TokenInfo => {
    const name = x.name.replace(/\s*xStock$/, "");
    return { symbol: x.symbol, name, type: isFund(name) ? "etf" : "stock", address: x.address.toLowerCase() as `0x${string}`, decimals: 18, reward: true, limited: false, icon: x.icon, catalog: true };
  })];
})();

/**
 * The live token list: lib/tokens.json, plus rows in the `tokens` table, which hold either a
 * whole token (added by address) or edits to a built-in one. Lookups are synchronous and read a
 * cache that loadTokens() fills; every page, API route and worker tick awaits loadTokens() (or
 * lib/ready.ts) first. A lookup before the first load throws instead of guessing. Once loaded,
 * a stale cache refreshes in the background, so an admin change shows up within CACHE_MS.
 */
const CACHE_MS = 5_000;
type Cache = { at: number; list: TokenInfo[]; bySymbol: Map<string, TokenInfo>; byAddress: Map<string, TokenInfo> };
let cache: Cache | undefined;
let loading: Promise<void> | undefined;

/** Built-in list merged with stored rows (address → whole token or edit). Pure, so tests can use it. */
export function buildList(rows: Map<string, Record<string, unknown>>): Cache {
  rows = new Map(rows);
  const list: TokenInfo[] = [ETH];
  for (const t of BUILT_IN) {
    const edit = rows.get(t.address.toLowerCase());
    rows.delete(t.address.toLowerCase());
    list.push(edit ? applyEdit(t, edit as TokenEdit) : t);
  }
  for (const t of rows.values()) if (t.symbol) list.push({ ...(t as TokenInfo), added: true });
  return { at: Date.now(), list, bySymbol: new Map(list.map((t) => [t.symbol, t])), byAddress: new Map(list.map((t) => [t.address.toLowerCase(), t])) };
}

/** Use these rows instead of the database (tests). */
export function useRows(rows: Map<string, Record<string, unknown>>) {
  cache = buildList(rows);
}

/** Make sure the token list is loaded and fresh. `force` reloads now (after a change). */
export async function loadTokens(force = false): Promise<void> {
  if (!force && cache && Date.now() - cache.at < CACHE_MS) return;
  if (!force && loading) return loading;
  const p = detached(() => all<{ address: string; data: string }>("SELECT address, data FROM tokens")).then((rows) => {
    cache = buildList(new Map(rows.map((r) => [r.address, JSON.parse(r.data)])));
  });
  loading = p.finally(() => { if (loading === p) loading = undefined; });
  return p;
}

function load(): Cache {
  if (!cache) throw new Error("Token list not loaded yet: await loadTokens() (or ready()) first.");
  if (Date.now() - cache.at >= CACHE_MS && !loading) loadTokens().catch((e) => console.error(`token list refresh failed: ${(e as Error).message}`));
  return cache;
}

function applyEdit(t: TokenInfo, e: TokenEdit): TokenInfo {
  const out = { ...t, ...e } as TokenInfo & { category?: Category | null };
  if (!out.category) delete out.category;
  return out;
}

export const allTokens = () => load().list;
export const tokenBySymbol = (s: string) => load().bySymbol.get(s);
export const tokenByAddress = (a: string) => load().byAddress.get(a.toLowerCase());
export const rewardTokens = () => load().list.filter((t) => t.reward);
export const isBuiltIn = (address: string) => BUILT_IN.some((t) => t.address.toLowerCase() === address.toLowerCase());
export const categoryOf = (symbol: string) => tokenBySymbol(symbol)?.category;

/** Ready-made baskets on the launch form. Empty ones are left out. */
export function presets(offered: TokenInfo[] = rewardTokens()) {
  const ok = new Set(offered.map((t) => t.symbol));
  const of = (c: Category) => offered.filter((t) => t.category === c).map((t) => t.symbol);
  return [
    { id: "pre-ipo", label: "Pre-IPO", help: "Companies not listed on an exchange yet", symbols: of("pre-ipo") },
    { id: "yield", label: "Yield", help: "Tokens that earn on their own", symbols: of("yield") },
    { id: "mix", label: "The full pot", help: "A bit of everything: pre-IPO, yield and big stocks", symbols: [...of("pre-ipo").slice(0, 2), ...of("yield").slice(0, 2), "NVDAx", "TSLAx", "AAPLx"] },
    { id: "big-tech", label: "Big tech", help: "The usual suspects", symbols: ["NVDAx", "AAPLx", "MSFTx", "GOOGLx", "AMZNx", "METAx", "TSLAx"] },
    { id: "index", label: "The index", help: "The whole market in a few tokens", symbols: ["SPYx", "QQQx", "VTIx"] },
  ].map((p) => ({ ...p, symbols: p.symbols.filter((s) => ok.has(s)) })).filter((p) => p.symbols.length);
}

/** Save a token added by address. */
export async function saveAddedToken(t: TokenInfo) {
  const { added: _, ...rest } = t;
  await run("INSERT INTO tokens (address, data, updated_at) VALUES (?, ?, ?)", t.address.toLowerCase(), JSON.stringify({ ...rest, address: t.address.toLowerCase() }), now());
  await loadTokens(true);
}

/** What to store for an edit: an added token keeps its whole row; a built-in one stores only the edits. */
export function editedData(t: TokenInfo, prev: Record<string, unknown> | undefined, e: TokenEdit): Record<string, unknown> {
  return t.added ? { ...prev!, ...e } : { ...(prev ?? {}), ...e };
}

/** Change a token's switch, shelf or thin flag. Built-in tokens store only the edit. */
export async function editToken(address: string, e: TokenEdit): Promise<TokenInfo> {
  await loadTokens();
  const t = tokenByAddress(address);
  if (!t || t.address === NATIVE) throw new Error("unknown token");
  const key = t.address.toLowerCase();
  const prev = await one<{ data: string }>("SELECT data FROM tokens WHERE address = ?", key);
  const next = editedData(t, prev ? JSON.parse(prev.data) : undefined, e);
  await run("INSERT INTO tokens (address, data, updated_at) VALUES (?, ?, ?) ON CONFLICT(address) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at", key, JSON.stringify(next), now());
  await loadTokens(true);
  return tokenByAddress(key)!;
}

/** Remove an added token. Callers check it isn't in any basket first. */
export async function removeAddedToken(address: string) {
  await run("DELETE FROM tokens WHERE address = ?", address.toLowerCase());
  await loadTokens(true);
}

export type Buyable = {
  ok: boolean; lastOk: number | null; loss: number | null;
  /** Last price check; 0 = none yet. */
  checkedAt: number;
  /** USD worth of it in Uniswap v4 on Ink. Null = not read yet, or no known price. */
  lpUsd: number | null;
};
/** Less than this in the pools counts as no LP. */
export const MIN_LP_USD = 25;
export const hasLp = (b: Buyable | undefined) => (b?.lpUsd ?? 0) >= MIN_LP_USD;

/** What the worker last found for each token: LP on-chain, and whether it could be bought (lib/stocks.ts). */
export async function buyableMap(): Promise<Map<string, Buyable>> {
  const rows = await all<{ address: string; ok: boolean | null; checked_at: number | null; last_ok: number | null; loss: number | null; lp_usd: number | null }>(
    "SELECT COALESCE(b.address, l.address) AS address, b.ok, b.checked_at, b.last_ok, b.loss, l.usd AS lp_usd FROM buyable b FULL OUTER JOIN lp l ON l.address = b.address");
  return new Map(rows.map((r) => [r.address, { ok: !!r.ok, checkedAt: r.checked_at ?? 0, lastOk: r.last_ok, loss: r.loss, lpUsd: r.lp_usd }]));
}

/** New launches may pick a token that could be bought within this long: covers nights, weekends and market holidays. */
export const OFFER_SEC = 7 * 86_400;
export const isOffered = (t: TokenInfo, b: Buyable | undefined, at = now()) => t.reward && !!b?.lastOk && at - b.lastOk <= OFFER_SEC;
/**
 * What to say about a token: "buyable" now; "closed" = sold in the last week but not now; "price" =
 * sold, but too far off its price; "no-lp" = nobody sells it on Ink; "unchecked" = not asked yet.
 */
export type TokenStatus = "buyable" | "closed" | "price" | "no-lp" | "unchecked";
export function tokenStatus(t: TokenInfo, b: Buyable | undefined, at = now()): TokenStatus {
  // A price check has the last word. Before the first one, an empty pool already says it can't be bought there.
  if (!b?.checkedAt) return b && b.lpUsd !== null && !hasLp(b) ? "no-lp" : "unchecked";
  if (b.ok) return "buyable";
  if (isOffered(t, b, at)) return "closed";
  return b.loss !== null ? "price" : "no-lp";
}
/** Reward tokens creators can pick today: switched on, and seen for sale on Ink in the last week. */
export async function offeredTokens(): Promise<TokenInfo[]> {
  const b = await buyableMap();
  return rewardTokens().filter((t) => isOffered(t, b.get(t.address.toLowerCase())));
}
