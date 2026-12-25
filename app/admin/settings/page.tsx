import { Done, Problem } from "@/components/Problem";
import { requireAdmin } from "@/lib/admin/auth";
import { fmt, rules, settingValues, SETTINGS, shownValue } from "@/lib/settings";
import { ready } from "@/lib/ready";
import { resetSettingAction, saveSettingsAction } from "../actions";

export const metadata = { title: "Settings" };

export default async function SettingsPage({ searchParams }: { searchParams: Promise<{ ok?: string; e?: string }> }) {
  await requireAdmin();
  await ready();
  const { ok, e } = await searchParams;
  const v = settingValues();
  const groups = [...new Set(SETTINGS.map((d) => d.group))];
  const holdersPct = (10_000 - v.splitOpsBps - v.splitBuybackBps - v.splitGasBps) / 100;

  return (
    <div className="panes c2r fill">
      <aside className="pane">
        <div className="pane-in stack" style={{ gap: 16 }}>
          <h1 style={{ fontSize: "clamp(28px, 3vw, 40px)" }}>Settings</h1>
          <p className="muted" style={{ margin: 0 }}>Changes apply to the public site and the worker within a few seconds, with no restart. Every change is written to the log.</p>
          <Problem message={e} /><Done message={ok} />
          <nav className="stack" style={{ gap: 4 }}>{groups.map((g) => <a key={g} href={`#${g.replace(/\W+/g, "-")}`} className="small" style={{ fontWeight: 600 }}>{g}</a>)}</nav>
          <button form="settings" className="btn big">Save settings</button>
          <section className="card soft stack" style={{ padding: 16 }}>
            <strong>Fixed on purpose</strong>
            <p className="small" style={{ margin: 0 }}><strong>Turn length ({rules().turnSeconds / 60} min per token).</strong> Every live coin&apos;s on-air token is worked out from its launch time and this length. Changing it would switch what&apos;s on air for every coin at once.</p>
            <p className="small" style={{ margin: 0 }}><strong>A live coin&apos;s fee and reward list.</strong> Set at launch on Krakt or Hookit and in its metadata; they can&apos;t be changed here.</p>
          </section>
        </div>
      </aside>
      <section className="pane">
        <div className="pane-in stack" style={{ gap: 18 }}>
          {/* Inputs join this form via form=, so each Reset can be its own small form (forms can't nest). */}
          <form id="settings" action={saveSettingsAction} />
          {groups.map((g) => (
            <section key={g} id={g.replace(/\W+/g, "-")} className="card" style={{ scrollMarginTop: 16 }}>
              <div className="pane-head" style={{ position: "static" }}><h2>{g}</h2></div>
              <div className="stack" style={{ padding: 18, gap: 18 }}>
                {g === "Split of every round" && <div className="notice lav small">Holders currently get <strong>{holdersPct}%</strong>, whatever is left after the three shares below.</div>}
                {SETTINGS.filter((d) => d.group === g).map((d) => (
                  <div key={d.key} style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr) auto", gap: "6px 16px", alignItems: "center" }}>
                    <div>
                      <label className="lbl" htmlFor={d.key} style={{ margin: 0 }}>{d.label}</label>
                      <div className="muted small">{d.help} Default {fmt(d, d.def)}.</div>
                    </div>
                    <div className="row" style={{ gap: 8, flexWrap: "nowrap" }}>
                      {d.unit === "$" && <span className="mono">$</span>}
                      <input id={d.key} name={d.key} form="settings" className="input mono" inputMode="decimal" defaultValue={shownValue(d, v[d.key])} style={{ width: 120 }} />
                      {d.unit && d.unit !== "$" && <span className="mono" style={{ minWidth: 30 }}>{d.unit}</span>}
                      {v[d.key] !== d.def && (
                        <form action={resetSettingAction}>
                          <input type="hidden" name="key" value={d.key} />
                          <button className="btn sm ghost" title={`Back to ${fmt(d, d.def)}`}>Reset</button>
                        </form>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </section>
          ))}
        </div>
      </section>
    </div>
  );
}
