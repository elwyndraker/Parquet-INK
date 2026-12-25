import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { logEvent } from "../db";

// Admin access is one password (ADMIN_PASSWORD, at least 3 characters of any
// kind) and a signed session cookie (ADMIN_SESSION_SECRET, 32+ random
// characters, never typed by anyone). Until both are set, sign-in is off.
// The signature covers the password, so changing it signs everyone out.

export const ADMIN_COOKIE = "parquet_ink_admin";
const SESSION_SECONDS = 12 * 3600;
export const MIN_PASSWORD_LENGTH = 3;
const MIN_SECRET_LENGTH = 32;

/** What keeps sign-in off, or null when the admin is ready. */
export function adminSetupProblem(): "password" | "secret" | null {
  if ([...(process.env.ADMIN_PASSWORD ?? "")].length < MIN_PASSWORD_LENGTH) return "password";
  if ((process.env.ADMIN_SESSION_SECRET?.length ?? 0) < MIN_SECRET_LENGTH) return "secret";
  return null;
}

export function adminConfigured(): boolean {
  return adminSetupProblem() === null;
}

const digest = (s: string) => createHash("sha256").update(s).digest();
const same = (a: string, b: string) => timingSafeEqual(digest(a), digest(b));
const sign = (payload: string) =>
  createHmac("sha256", process.env.ADMIN_SESSION_SECRET!)
    .update(`${payload}:${digest(process.env.ADMIN_PASSWORD!).toString("hex")}`)
    .digest("base64url");

export function checkPassword(password: string): boolean {
  return adminConfigured() && same(password, process.env.ADMIN_PASSWORD!);
}

export function newSession() {
  const expires = String(Date.now() + SESSION_SECONDS * 1000);
  return {
    name: ADMIN_COOKIE,
    value: `${expires}.${sign(expires)}`,
    options: {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "strict" as const,
      path: "/",
      maxAge: SESSION_SECONDS,
    },
  };
}

function validSession(token: string | undefined): boolean {
  if (!adminConfigured() || !token) return false;
  const [expires, sig] = token.split(".");
  if (!expires || !sig || !same(sig, sign(expires))) return false;
  return Number(expires) > Date.now();
}

export async function isAdmin(): Promise<boolean> {
  return validSession((await cookies()).get(ADMIN_COOKIE)?.value);
}

/** For admin pages: sends anyone not signed in to the login page. */
export async function requireAdmin() {
  if (!(await isAdmin())) redirect("/login");
}

/** True when a state-changing request came from this site's own pages. */
export function sameOrigin(req: Request): boolean {
  const origin = req.headers.get("origin");
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
  if (!origin || !host) return false;
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

/** For admin route handlers: an error response, or null when the request may proceed. */
export async function adminGuard(req: Request): Promise<Response | null> {
  if (!(await isAdmin())) return Response.json({ error: "Not signed in" }, { status: 401 });
  if (req.method !== "GET" && !sameOrigin(req)) return Response.json({ error: "Request must come from the admin pages" }, { status: 403 });
  return null;
}

/** Sign in: an error for the login page, or null after setting the session cookie. */
export async function login(password: string): Promise<string | null> {
  const problem = adminSetupProblem();
  if (problem === "password") return `Sign-in is off: ADMIN_PASSWORD must be at least ${MIN_PASSWORD_LENGTH} characters (letters, numbers or symbols, any mix).`;
  if (problem === "secret") return "Sign-in is off: ADMIN_SESSION_SECRET must be at least 32 random characters.";
  if (!checkPassword(password)) {
    await logEvent("warn", "Admin sign-in failed (wrong password)").catch(() => {});
    await new Promise((r) => setTimeout(r, 800));
    return "Wrong password.";
  }
  const s = newSession();
  (await cookies()).set(s.name, s.value, s.options);
  await logEvent("info", "Admin signed in").catch(() => {});
  return null;
}

export async function logout() {
  (await cookies()).delete(ADMIN_COOKIE);
}
