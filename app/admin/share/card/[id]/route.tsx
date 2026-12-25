import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { ImageResponse } from "next/og";
import { isAdmin } from "@/lib/admin/auth";
import { shareStats } from "@/lib/admin/data";
import { H, W, cardById, type Assets } from "@/lib/admin/share-cards";
import { ready } from "@/lib/ready";

/** GET /share/card/<id>: one Share kit poster as a PNG, from live numbers. ?download=1 saves it. Admins only. */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const DIR = join(process.cwd(), "assets/share");
type Font = { name: string; data: Buffer; weight: 500 | 700 | 800; style: "normal" };
let loaded: Promise<{ fonts: Font[]; assets: Assets }> | undefined;

function load() {
  loaded ??= (async () => {
    const file = (n: string) => readFile(join(DIR, n));
    const [j500, j700, j800, mono, mark] = await Promise.all([
      file("PlusJakartaSans-500.woff"), file("PlusJakartaSans-700.woff"), file("PlusJakartaSans-800.woff"), file("JetBrainsMono-500.woff"), file("mark.png"),
    ]);
    const fonts: Font[] = [
      { name: "Jakarta", data: j500, weight: 500, style: "normal" },
      { name: "Jakarta", data: j700, weight: 700, style: "normal" },
      { name: "Jakarta", data: j800, weight: 800, style: "normal" },
      { name: "Mono", data: mono, weight: 500, style: "normal" },
    ];
    return { fonts, assets: { mark: `data:image/png;base64,${mark.toString("base64")}` } };
  })();
  loaded.catch(() => { loaded = undefined; }); // a missing file shouldn't stick until restart
  return loaded;
}

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!(await isAdmin())) return new Response("Log in first.", { status: 401 });
  const { id } = await params;
  const card = cardById(id);
  if (!card) return new Response("Unknown card.", { status: 404 });
  await ready();
  const [stats, { fonts, assets }] = await Promise.all([shareStats(), load()]);
  const download = new URL(req.url).searchParams.has("download");
  const day = new Date().toISOString().slice(0, 10);
  return new ImageResponse(card.render(stats, assets), {
    width: W, height: H, fonts,
    headers: { "cache-control": "no-store", ...(download ? { "content-disposition": `attachment; filename="parquet-ink-${card.id}-${day}.png"` } : {}) },
  });
}
