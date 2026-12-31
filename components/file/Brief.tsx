"use client";
import { field } from "@/lib/domain/fields";
import { locationName } from "@/lib/domain/file";
import type { FileDoc, Point } from "@/lib/domain/types";
import { Src } from "./Value";
import { useFile } from "./context";
import { Rewriting } from "./Reading";

const VERDICT = { quote: "Quote", decline: "Decline", refer: "Refer" } as const;

/** The agents' case, marked in yellow as theirs, with every statement tied to its source. */
export function Brief() {
  const { v } = useFile();
  const r = v.file.recommendation;
  const t = v.file.triage;
  if (!r) {
    return (
      <section className="sheet brief" id="brief">
        <header><h2>Brief</h2></header>
        <div className="pad stack">
          <p className="headline" style={{ marginTop: 0 }}>{t?.because}</p>
          <p className="quiet">The briefing agent could not write a summary this time. The facts, the guide checks and the documents below are complete.</p>
        </div>
      </section>
    );
  }
  const lean = r.leaning === "unclear" ? null : r.leaning;
  const senior = r.decision === "refer" && t && v.person.level >= t.level;
  return (
    <section className="sheet brief" id="brief">
      <header>
        <h2>Brief</h2>
        <p>Written by an agent. {r.confidence === "high" ? "Well supported by the documents" : r.confidence === "medium" ? "Fairly well supported" : "Thin on evidence"}, against guide version {r.guideVersion}.</p>
      </header>
      <div className="pad">
        {v.rewriting && <div style={{ marginBottom: 14 }}><Rewriting refNo={v.ref} /></div>}
        <p className="verdict">
          {r.decision === null ? <>Too early to recommend{lean ? <>, <span className="agent-mark">leaning {lean}</span></> : ""}</> : senior ? <>Referred to you, <span className="agent-mark">{lean ? `leaning ${lean}` : "no clear lean"}</span></> : <>Recommended: <span className="agent-mark">{VERDICT[r.decision]}</span></>}
        </p>
        <p className="headline">{r.headline}</p>
        <div className="sides">
          <Side title="For" points={r.reasonsFor} none="Nothing in the file speaks clearly in its favor." />
          <Side title="Against" points={r.reasonsAgainst} none="Nothing in the file speaks clearly against it." />
        </div>
        {(r.conditions.length > 0 || r.wouldChange) && (
          <dl className="stack" style={{ marginTop: 16 }}>
            {r.conditions.length > 0 && (
              <div>
                <dt><strong>If you quote, consider</strong></dt>
                {r.conditions.map((c) => <dd key={c}>{c.replace(/\.?$/, ".")}</dd>)}
              </div>
            )}
            {r.wouldChange && (
              <div>
                <dt><strong>What would change this</strong></dt>
                <dd>{r.wouldChange}</dd>
              </div>
            )}
          </dl>
        )}
      </div>
    </section>
  );
}

function Side({ title, points, none }: { title: string; points: Point[]; none: string }) {
  return (
    <div>
      <h3>{title}</h3>
      {points.length ? <ul>{points.map((p) => <li key={p.text}>{p.text}<br /><Refs refs={p.refs} /></li>)}</ul> : <p className="quiet" style={{ padding: "10px 0" }}>{none}</p>}
    </div>
  );
}

/** Turns ids such as location.2.year_built or P5 into something a person can click. */
export function Refs({ refs }: { refs: string[] }) {
  const { v } = useFile();
  return (
    <span className="refs">
      {refs.map((id) => {
        const f = v.file.facts.find((x) => x.id === id);
        if (f) {
          const label = `${f.index !== null && f.group === "location" ? `${locationName(v.file, f.index)} ` : f.group === "claim" ? `Claim ${f.index} ` : ""}${lower(field(f.group, f.key).label, f.group === "account")}`;
          return f.source ? <Src key={id} source={f.source} small>{label}</Src> : <span key={id} className="small quiet">{label}</span>;
        }
        const c = v.file.checks.find((x) => x.rule === id);
        if (c) {
          const from = firstSource(v.file, c.refs, id);
          return from ? <Src key={id} source={from} small>Guide: {c.title.toLowerCase()}</Src> : <a key={id} href="#guide" className="small quiet">Guide: {c.title.toLowerCase()}</a>;
        }
        const n = v.file.findings.find((x) => x.id === id);
        if (n) return n.sources[0] ? <Src key={id} source={n.sources[0]} small>{n.title}</Src> : <a key={id} href="#stands-out" className="small quiet">{n.title}</a>;
        return null;
      })}
    </span>
  );
}
const lower = (s: string, first: boolean) => (first ? s : s.charAt(0).toLowerCase() + s.slice(1));

export function firstSource(file: FileDoc, refs: string[], rule?: string) {
  const b = file.business;
  if (rule === "P3" && b?.features.combustible_panels.source) return b.features.combustible_panels.source;
  if (rule === "G1" && b?.features.special_products.source) return b.features.special_products.source;
  if (rule === "A1" && b?.source) return b.source;
  return refs.map((r) => file.facts.find((f) => f.id === r)?.source).find(Boolean) ?? null;
}
