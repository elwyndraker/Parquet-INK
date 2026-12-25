export const dynamic = "force-dynamic";

/** For the host's health check. Says nothing about the data. */
export function GET() {
  return Response.json({ ok: true });
}
