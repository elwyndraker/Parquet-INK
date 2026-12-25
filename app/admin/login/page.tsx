import { redirect } from "next/navigation";
import { Goo } from "@/components/Goo";
import { Problem } from "@/components/Problem";
import { adminSetupProblem, isAdmin, MIN_PASSWORD_LENGTH } from "@/lib/admin/auth";
import { loginAction } from "../actions";

export const metadata = { title: "Log in" };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ e?: string }> }) {
  if (await isAdmin()) redirect("/");
  const { e } = await searchParams;
  const setup = adminSetupProblem();
  return (
    <div className="panes c2e fill">
      <section className="pane">
        <div className="pane-in stack" style={{ justifyContent: "center", minHeight: "100%", maxWidth: 440, margin: "0 auto", gap: 18 }}>
          <h1 style={{ fontSize: 40 }}>Admin</h1>
          <p className="muted" style={{ margin: 0 }}>The admin password is the only way in.</p>
          {setup === "password" && <Problem message={`Sign-in is off. Set ADMIN_PASSWORD to at least ${MIN_PASSWORD_LENGTH} characters (letters, numbers or symbols, in any mix), then restart.`} />}
          {setup === "secret" && <Problem message="Sign-in is off. Set ADMIN_SESSION_SECRET to 32 or more random characters, then restart." />}
          <Problem message={e} />
          <form action={loginAction} className="stack" style={{ gap: 12 }}>
            <div>
              <label className="lbl" htmlFor="pw">Password</label>
              <input id="pw" name="password" type="password" className="input" autoComplete="current-password" required autoFocus disabled={!!setup} />
              <div className="muted small" style={{ marginTop: 6 }}>At least {MIN_PASSWORD_LENGTH} characters: letters, numbers or symbols, any mix.</div>
            </div>
            <Goo style={{ alignSelf: "flex-start" }}><button className="btn" data-goo="lav" disabled={!!setup}>Log in</button></Goo>
          </form>
        </div>
      </section>
      <aside className="pane" aria-hidden="true">
        <div className="ink-art" style={{ height: "100%", aspectRatio: "auto", borderRadius: 0 }}>
          <div className="blobs"><span className="b" /><span className="b p" /><span className="b" /><span className="b p" /><span className="b" /><span className="b" /></div>
        </div>
      </aside>
    </div>
  );
}
