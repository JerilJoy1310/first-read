"use client";
import { useEffect, useMemo, useState } from "react";
import { publishGuideAction } from "@/app/actions";
import { fieldsOf } from "@/lib/domain/fields";
import { list, longDate, money, plural } from "@/lib/domain/format";
import { paramText, PARAM_LABEL, type Guide, type Rule } from "@/lib/domain/guide";
import { personName } from "@/lib/domain/people";
import { working } from "@/lib/working";
import type { Lane } from "@/lib/domain/types";

interface Effect {
  ref: number;
  insured: string;
  before: { lane: Lane; because: string };
  after: { lane: Lane; because: string };
}
const LANE: Record<Lane, string> = { decide: "Ready to decide", refer: "Needs higher authority", ask: "Ask the broker", check: "Check first", no: "Outside the guide" };
const SECTIONS: Rule["section"][] = ["Business", "Property", "General liability", "Claims record"];
const OUT = { decline: "Decline", refer: "Refer", ask: "Ask" } as const;

export function GuideEditor({ guide, version, canEdit, history }: { guide: Guide; version: number; canEdit: boolean; history: { version: number; note: string; author: string; at: string }[] }) {
  const [draft, setDraft] = useState(guide);
  const [effects, setEffects] = useState<{ effects: Effect[]; tested: number } | null>(null);
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const changed = useMemo(() => JSON.stringify(draft) !== JSON.stringify(guide), [draft, guide]);

  useEffect(() => {
    if (!changed) {
      setEffects(null);
      setError("");
      return;
    }
    const stop = new AbortController();
    const t = setTimeout(async () => {
      const res = await fetch("/api/guide-test", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(draft), signal: stop.signal }).catch(() => null);
      const j = await res?.json().catch(() => null); // typing on cancels the check before it
      if (!res || !j) return;
      if (res.ok) {
        setEffects(j);
        setError("");
      } else setError(j.error);
    }, 300);
    return () => {
      clearTimeout(t);
      stop.abort();
    };
  }, [draft, changed]);

  const edit = (fn: (g: Guide) => void) => setDraft((g) => { const n = structuredClone(g); fn(n); return n; });
  const was = (id: string) => guide.rules.find((r) => r.id === id)!;

  return (
    <div className="guide-grid">
      <div>
        {SECTIONS.map((sec) => (
          <section className="sheet" key={sec}>
            <header><h2>{sec}</h2></header>
            {draft.rules.filter((r) => r.section === sec).map((r) => (
              <div key={r.id} className={`clause-row${JSON.stringify(r) !== JSON.stringify(was(r.id)) ? " changed" : ""}`}>
                <strong style={{ fontWeight: 600 }}>{r.title}</strong>
                <span className="text" style={r.on ? undefined : { textDecoration: "line-through", color: "var(--faint)" }}>
                  {r.text.split(/(\{\w+\})/).map((part, i) => {
                    const k = /^\{(\w+)\}$/.exec(part)?.[1];
                    if (!k) return part;
                    return canEdit ? <Param key={i} name={k} value={r.params[k]} on={(v) => edit((g) => { g.rules.find((x) => x.id === r.id)!.params[k] = v; })} /> : <strong key={i}>{paramText(k, r.params[k])}</strong>;
                  })}
                </span>
                <span className="row" style={{ gap: 8, justifyContent: "flex-end" }}>
                  <span className={`tag ${r.outcome === "decline" ? "hit" : "refer"}`}>{OUT[r.outcome]}</span>
                  {canEdit && r.id !== "A1" && <label className="small quiet row" style={{ gap: 4 }}><input type="checkbox" checked={r.on} onChange={(e) => edit((g) => { g.rules.find((x) => x.id === r.id)!.on = e.target.checked; })} />On</label>}
                </span>
              </div>
            ))}
          </section>
        ))}
        <section className="sheet">
          <header><h2>Who can quote what</h2><p>Tarnfield&rsquo;s own limits, checked again on every decision</p></header>
          <div className="scroll">
            <table className="facts">
              <thead><tr><th>Level</th><th>Total insured value up to</th><th>Can quote what the guide refers</th><th>Can make an exception</th></tr></thead>
              <tbody>
                {draft.authority.map((a) => (
                  <tr key={a.level}>
                    <th scope="row" style={{ color: "var(--ink)" }}>{a.title}</th>
                    <td>{a.maxTotal === null ? "No limit" : canEdit ? <Param name="maxTotal" value={a.maxTotal} on={(v) => edit((g) => { g.authority.find((x) => x.level === a.level)!.maxTotal = v as number; })} /> : money(a.maxTotal)}</td>
                    <td>{a.clearsReferrals ? "Yes" : "No"}</td>
                    <td>{a.makesExceptions ? "Yes" : "No"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
        <section className="sheet">
          <header><h2>Types of business</h2><p>An agent matches each business to one of these. It is not told which are closed.</p></header>
          <table className="facts">
            <tbody>
              {draft.classes.map((c) => (
                <tr key={c.code}>
                  <th scope="row" style={{ width: 230, color: "var(--ink)" }}>{c.name}</th>
                  <td className="quiet">{c.covers}</td>
                  <td className="nowrap">
                    {canEdit ? (
                      <select aria-label={c.name} value={c.appetite} style={{ width: "auto", padding: "3px 6px" }} onChange={(e) => edit((g) => { g.classes.find((x) => x.code === c.code)!.appetite = e.target.value as "write"; })}>
                        <option value="write">Open</option><option value="refer">Refer</option><option value="decline">Closed</option>
                      </select>
                    ) : <span className={`tag ${c.appetite === "write" ? "ok" : c.appetite === "refer" ? "refer" : "hit"}`}>{{ write: "Open", refer: "Refer", decline: "Closed" }[c.appetite]}</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
        <section className="sheet">
          <header><h2>What every submission must include</h2></header>
          <div className="pad stack">
            <p>About the business: {list(guide.required.account.map((k) => (k === "insured_name" ? "its name" : fieldsOf("account").find((f) => f.key === k)!.label.toLowerCase())))}.</p>
            <p>For each location: {list(guide.required.location.map((k) => (k === "building_value" ? "building value" : fieldsOf("location").find((f) => f.key === k)!.label.toLowerCase())))}.</p>
            <p>Claims reports for the last {guide.required.claimsYears} years, valued within {guide.required.claimsValuedWithinDays} days.</p>
          </div>
        </section>
      </div>

      {changed && <a className="btn primary float narrow-only" href="#effect">{!effects ? "Checking" : effects.effects.length ? `${plural(effects.effects.length, "file")} would change. See which` : "No file would change"}</a>}
      <aside className="guide-side" id="effect">
        {canEdit && (
          <section className="sheet">
            <header><h2>What would change</h2></header>
            <div className="pad stack">
              {!changed && <p className="quiet">Change a number, a state or a type of business to see its effect on the files on the desk.</p>}
              {error && <p className="error">{error}</p>}
              {changed && !error && !effects && <p className="quiet">Checking</p>}
              {changed && !error && effects && (
                <>
                  <p><strong>{effects.effects.length ? `${plural(effects.effects.length, "file")} of ${effects.tested} would be treated differently` : `None of the ${effects.tested} files on the desk would be treated differently`}</strong></p>
                  <ul className="stack">
                    {effects.effects.map((e) => (
                      <li key={e.ref} style={{ borderTop: "1px solid var(--rule)", paddingTop: 10 }}>
                        <strong>{e.insured}</strong>
                        <span className="small" style={{ display: "block" }}><span className="quiet">{LANE[e.before.lane]}, would be</span> <strong>{LANE[e.after.lane].toLowerCase()}</strong></span>
                        <span className="small quiet" style={{ display: "block" }}>{e.after.because}</span>
                      </li>
                    ))}
                  </ul>
                </>
              )}
              {changed && (
                <form className="stack" onSubmit={async (e) => { e.preventDefault(); setBusy(true); const r = await working(publishGuideAction(draft, note)); if (!r.ok) setError(r.error); setBusy(false); }}>
                  <label className="field"><span>Why is it changing?</span><textarea rows={2} minLength={10} required value={note} onChange={(e) => setNote(e.target.value)} /></label>
                  <div className="row"><button className="btn primary" disabled={busy || Boolean(error)}>{busy ? "Publishing" : `Publish version ${version + 1}`}</button><button type="button" className="link" onClick={() => setDraft(guide)}>Undo changes</button></div>
                  <p className="small quiet">Decisions already made keep the version they were made under.</p>
                </form>
              )}
            </div>
          </section>
        )}
        <section className="sheet">
          <header><h2>Versions</h2></header>
          <ul className="todo">{history.map((h) => <li key={h.version}><strong>Version {h.version}</strong><p className="small quiet">{personName(h.author)}, {longDate(h.at)}</p><p className="small">{h.note}</p></li>)}</ul>
        </section>
      </aside>
    </div>
  );
}

/** A number inside a sentence. Dollars show in full so nobody has to guess the unit. */
function Param({ name, value, on }: { name: string; value: number | string[]; on: (v: number | string[]) => void }) {
  const text = (v: number | string[]) => (Array.isArray(v) ? v.join(", ") : name === "builtBefore" ? String(v) : v.toLocaleString("en-US"));
  const [raw, setRaw] = useState(text(value));
  const unit = PARAM_LABEL[name]?.unit;
  useEffect(() => setRaw((r) => (parse(r, value) === JSON.stringify(value) ? r : text(value))), [value]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <span className="nowrap">
      {(unit === "usd" || unit === "usd_sqft") && "$"}
      <input className="input param" aria-label={PARAM_LABEL[name]?.label ?? name} value={raw} size={Math.max(3, raw.length)} onChange={(e) => { setRaw(e.target.value); on(Array.isArray(value) ? e.target.value.split(/[,\s]+/).filter(Boolean) : Number(e.target.value.replace(/[$,\s]/g, ""))); }} />
      {unit === "percent" && "%"}
    </span>
  );
}
const parse = (raw: string, like: number | string[]) => JSON.stringify(Array.isArray(like) ? raw.split(/[,\s]+/).filter(Boolean) : Number(raw.replace(/[$,\s]/g, "")));
