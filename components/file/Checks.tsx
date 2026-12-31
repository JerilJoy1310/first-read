"use client";
import { useState } from "react";
import { clause } from "@/lib/domain/guide";
import { personName } from "@/lib/domain/people";
import type { Check, Finding } from "@/lib/domain/types";
import { firstSource } from "./Brief";
import { useFile } from "./context";
import { sourceName, Src } from "./Value";

const OUT = { decline: "Decline", refer: "Refer", ask: "Ask" } as const;

/** The appetite guide, rule by rule. Worked out by code, so the same facts always give the same answer. */
export function GuideChecks() {
  const { v } = useFile();
  const [all, setAll] = useState(false);
  const f = v.file;
  const loud = f.checks.filter((c) => c.status !== "pass").sort((a, b) => rank(a) - rank(b));
  const fine = f.checks.filter((c) => c.status === "pass");
  if (!f.checks.length) return null;
  return (
    <section className="sheet" id="guide">
      <header>
        <h2>Against the appetite guide</h2>
        <p>Checked by fixed rules, not by an agent. Version {f.guideVersion}{v.guideNow > f.guideVersion ? `; the current one is ${v.guideNow}` : ""}.</p>
      </header>
      <ul className="rules">
        {loud.map((c) => <Rule key={c.rule} c={c} />)}
        {all && fine.map((c) => <Rule key={c.rule} c={c} />)}
      </ul>
      {fine.length > 0 && (
        <p className="pad" style={{ borderTop: loud.length || all ? "1px solid var(--rule)" : undefined, paddingTop: 12, paddingBottom: 12 }}>
          <span className="sign-pass"><Mark kind="pass" /></span> {loud.length ? `${fine.length} other rules are met.` : `All ${fine.length} rules are met.`} <button className="link" onClick={() => setAll(!all)}>{all ? "Hide them" : "Show them"}</button>
        </p>
      )}
    </section>
  );
}
const rank = (c: Check) => (c.status === "hit" ? { decline: 0, refer: 1, ask: 2 }[c.outcome] : 3);

function Rule({ c }: { c: Check }) {
  const { v } = useFile();
  const rule = v.guide.rules.find((r) => r.id === c.rule);
  const from = firstSource(v.file, c.refs, c.rule);
  const kind = c.status === "pass" ? "pass" : c.status === "unknown" ? "unknown" : c.outcome === "decline" ? "hit" : "refer";
  return (
    <li>
      <span className={`sign-${kind}`}><Mark kind={kind} /></span>
      <strong style={{ fontWeight: 600 }}>{c.title}</strong>
      <span className="found">{from ? <Src source={from}>{c.found}</Src> : c.found}</span>
      <span>{c.status === "hit" ? <span className={`tag ${c.outcome === "decline" ? "hit" : "refer"}`}>{OUT[c.outcome]}</span> : c.status === "unknown" ? <span className="tag">Not known</span> : null}</span>
      {c.status === "hit" && rule && <span className="clause">The guide says: {clause(rule)}</span>}
    </li>
  );
}

function Mark({ kind }: { kind: string }) {
  const d = { pass: "M2 7.5l3.5 3.500L12 3.500", hit: "M3 3l8 8M11 3l-8 8", refer: "M7 12V2.500M3 6l4-4 4 4", unknown: "M3 7h8" }[kind];
  return <svg width="14" height="14" viewBox="0 0 14 14" role="img" aria-label={{ pass: "Met", hit: "Decline", refer: "Refer", unknown: "Not known" }[kind]} style={{ verticalAlign: "-2px" }}><path d={d} fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="square" /></svg>;
}

const KIND: Record<Finding["kind"], { label: string; tag: string }> = {
  conflict: { label: "Documents disagree", tag: "hit" },
  undisclosed: { label: "Not on the application", tag: "hit" },
  concern: { label: "Concern", tag: "refer" },
  protection: { label: "In its favor", tag: "ok" },
  instruction: { label: "Aimed at the software", tag: "hit" },
  duplicate: { label: "Already on the desk", tag: "hit" },
  history: { label: "Seen before", tag: "" },
};
const ORDER: Finding["kind"][] = ["duplicate", "instruction", "conflict", "undisclosed", "concern", "history", "protection"];

/** What only shows when the documents are read together. */
export function Findings() {
  const { v } = useFile();
  const items = [...v.file.findings].sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind));
  if (!items.length) return null;
  return (
    <section className="sheet" id="stands-out">
      <header>
        <h2>What stands out</h2>
        <p>From reading the documents against each other and against Tarnfield&rsquo;s own systems.</p>
      </header>
      <ul className="todo">
        {items.map((x) => (
          <li key={x.id}>
            <div className="row" style={{ justifyContent: "space-between", alignItems: "baseline" }}>
              <strong>{x.title}</strong>
              <span className={`tag ${x.state === "settled" ? "person" : KIND[x.kind].tag}`}>{x.state === "settled" ? "Settled" : KIND[x.kind].label}</span>
            </div>
            <p style={{ marginTop: 3 }}>{x.detail}</p>
            {x.sources.length > 0 && <p className="refs">{x.sources.map((s, i) => <Src key={i} source={s} small>{sourceName(v, s)}</Src>)}</p>}
            {x.settled && <p className="by-person" style={{ marginTop: 4 }}>{x.settled.by === "broker" ? "The broker" : personName(x.settled.by)}: {x.settled.note}</p>}
          </li>
        ))}
      </ul>
    </section>
  );
}
