import { one } from "@/lib/db";
import { hasDb } from "@/lib/db";
import { IPFS_GATEWAYS, ipfsPath } from "@/lib/ipfs";

export const runtime = "nodejs";

// The launch form only accepts these, and SVG is left out on purpose: served
// from this origin it could run script.
const TYPES = ["image/png", "image/jpeg", "image/gif", "image/webp"];
const MAX_BYTES = 5 * 1024 * 1024;
const CACHE_MAX_ENTRIES = 200;
const CACHE_MAX_BYTES = 1024 * 1024;

const cache = new Map<string, { body: ArrayBuffer; type: string }>();

const image = (body: ArrayBuffer, type: string) =>
  new Response(body, {
    headers: {
      "Content-Type": type,
      // A coin's image never changes after launch.
      "Cache-Control": "public, max-age=604800, immutable",
      "X-Content-Type-Options": "nosniff",
    },
  });

const missing = (status: number) => new Response(null, { status, headers: { "Cache-Control": "public, max-age=60" } });

/** A coin's image, fetched through working IPFS gateways (see lib/ipfs.ts). */
export async function GET(_req: Request, { params }: { params: Promise<{ coin: string }> }) {
  const { coin } = await params;
  const mint = coin.toLowerCase();
  const hit = cache.get(mint);
  if (hit) return image(hit.body, hit.type);
  if (!hasDb) return missing(404);

  const row = await one<{ imageUrl: string | null }>("SELECT logo AS \"imageUrl\" FROM coins WHERE address = ?", mint);
  if (!row?.imageUrl) return missing(404);
  const path = ipfsPath(row.imageUrl);
  const sources = path ? IPFS_GATEWAYS.map((g) => g + path) : [row.imageUrl];

  for (const url of sources) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
      const type = (res.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
      if (!res.ok || !TYPES.includes(type)) continue;
      const body = await res.arrayBuffer();
      if (body.byteLength > MAX_BYTES) continue;
      if (body.byteLength <= CACHE_MAX_BYTES) {
        if (cache.size >= CACHE_MAX_ENTRIES) cache.delete(cache.keys().next().value!);
        cache.set(mint, { body, type });
      }
      return image(body, type);
    } catch {
      // Try the next gateway.
    }
  }
  return missing(502);
}
