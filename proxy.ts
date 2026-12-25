import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { comingSoonState } from "@/lib/comingSoon";
import { COOKIE_SECONDS, PREVIEW_COOKIE, PREVIEW_FLAG_COOKIE, PREVIEW_PATH, mintPreview, verifyPreview } from "@/lib/preview";

// The admin panel is its own site on its own domain. SERVICE_ROLE decides what
// this instance serves:
//   web    the public site (the default, in development too); the admin pages
//          and /api/admin do not exist here (plain 404)
//   admin  only the admin panel, at the root of its domain: "/" is the overview,
//          "/settings", "/tokens", "/rounds", "/logs", "/share", "/login". The public site is a 404.
// In development run both: `npm run dev` and `npm run dev:admin`.

const role = process.env.SERVICE_ROLE || "web";
const COMING_SOON = "/coming-soon";

const isAdminPage = (p: string) => p === "/admin" || p.startsWith("/admin/");
const isAdminApi = (p: string) => p === "/api/admin" || p.startsWith("/api/admin/");

const notFound = (req: NextRequest) =>
  req.nextUrl.pathname.startsWith("/api/")
    ? Response.json({ error: "Not found" }, { status: 404 })
    : // An unmatched route renders app/not-found.tsx with a 404 status.
      NextResponse.rewrite(new URL("/__not-found", req.url));

const noindex = (res: NextResponse) => {
  res.headers.set("X-Robots-Tag", "noindex, nofollow");
  return res;
};

// The Coming Soon screen stands in for real URLs, so no cache may keep it, or
// keep a real page that should now be hidden.
const noStore = (res: NextResponse) => {
  res.headers.set("Cache-Control", "no-store");
  return res;
};

export async function proxy(req: NextRequest) {
  const path = req.nextUrl.pathname;

  if (role === "admin") {
    if (path === "/robots.txt") return new Response("User-agent: *\nDisallow: /\n", { headers: { "Content-Type": "text/plain" } });
    // /admin/... is where the rewrite below lands, so it passes through as is.
    if (isAdminPage(path) || isAdminApi(path) || path === "/api/health" || path.startsWith("/api/coin-image/") || path === "/__not-found") {
      return noindex(NextResponse.next());
    }
    if (path.startsWith("/api/")) return notFound(req);
    // Every other page is served from app/admin; unknown ones are its 404.
    const url = req.nextUrl.clone();
    url.pathname = path === "/" ? "/admin" : `/admin${path}`;
    return noindex(NextResponse.rewrite(url));
  }

  if (isAdminPage(path) || isAdminApi(path)) return notFound(req);

  // Coming Soon (toggled in the admin): every page is served the Coming Soon
  // screen in its place, so none of the real content reaches the browser, and
  // the public API and sitemap, which would list the coins, are closed.
  const { on: locked, secret: previewSecret } = await comingSoonState();

  // An admin preview pass (signed by the admin panel, lib/preview.ts) becomes
  // this browser's preview cookie. A bad or expired pass just lands on "/".
  if (path === PREVIEW_PATH) {
    const home = req.nextUrl.clone();
    home.pathname = "/";
    home.search = "";
    const res = noStore(NextResponse.redirect(home, 303));
    if (verifyPreview(previewSecret, "link", req.nextUrl.searchParams.get("pass"))) {
      const secure = process.env.NODE_ENV === "production" && req.nextUrl.protocol === "https:";
      const options = { path: "/", maxAge: COOKIE_SECONDS, sameSite: "lax" as const, secure };
      res.cookies.set(PREVIEW_COOKIE, mintPreview(previewSecret!, "cookie", COOKIE_SECONDS), { ...options, httpOnly: true });
      res.cookies.set(PREVIEW_FLAG_COOKIE, "1", options);
    }
    return res;
  }

  if (path === COMING_SOON) return locked ? noStore(NextResponse.next()) : notFound(req);
  if (!locked) {
    // The site is open: no preview bar.
    const res = NextResponse.next();
    if (req.cookies.has(PREVIEW_FLAG_COOKIE)) res.cookies.delete(PREVIEW_FLAG_COOKIE);
    return res;
  }
  if (path === "/api/health" || path === "/robots.txt" || path === "/__not-found") return NextResponse.next();
  // The admin's own browser, with a valid preview cookie, sees the real site.
  if (verifyPreview(previewSecret, "cookie", req.cookies.get(PREVIEW_COOKIE)?.value)) {
    const res = noStore(NextResponse.next());
    res.headers.set("X-Robots-Tag", "noindex, nofollow");
    if (!req.cookies.has(PREVIEW_FLAG_COOKIE)) res.cookies.set(PREVIEW_FLAG_COOKIE, "1", { path: "/", maxAge: COOKIE_SECONDS, sameSite: "lax" });
    return res;
  }
  if (path.startsWith("/api/")) {
    return Response.json({ error: "Coming soon" }, { status: 503, headers: { "Cache-Control": "no-store", "Retry-After": "300" } });
  }
  if (path === "/sitemap.xml") return notFound(req);
  const res = noStore(NextResponse.rewrite(new URL(COMING_SOON, req.url)));
  if (req.cookies.has(PREVIEW_FLAG_COOKIE)) res.cookies.delete(PREVIEW_FLAG_COOKIE);
  return res;
}

export const config = {
  // Everything except build assets and files with an extension (icons, images).
  matcher: ["/((?!_next/static|_next/image|.*\\.[a-zA-Z0-9]+$).*)", "/robots.txt", "/sitemap.xml"],
};
