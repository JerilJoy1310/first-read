"use client";
import { useEffect, useRef, useState } from "react";
import { decideAction, takeAction } from "@/app/actions";
import { goesAgainst, onMerits, referTo } from "@/lib/domain/authority";
import { clock } from "@/lib/domain/format";
import { personName } from "@/lib/domain/people";
import type { Decision } from "@/lib/domain/types";
import { useFile, type FileView } from "./context";

const OPTIONS: { d: Decision; name: string; says: string }[] = [
  { d: "quote", name: "Quote", says: "Offer terms" },
  { d: "decline", name: "Decline", says: "Say no" },
  { d: "refer", name: "Refer", says: "Send to higher authority" },
];

export const canDecide = (v: FileView) => v.person.level > 0 && v.state === "underwriter" && v.owner === v.person.id;

/** The only place a decision is made. Everything in blue here is the underwriter's. */
export function Decide() {
  const { v, act } = useFile();
  const early = v.state === "assistant" || v.state === "broker";
  const [open, setOpen] = useState(!early);
  const [d, setD] = useState<Decision | "">("");
  const [reason, setReason] = useState("");
  const [why, setWhy] = useState("");
  const [email, setEmail] = useState<{ subject: string; body: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const r = v.file.recommendation, t = v.file.triage!;

  const against = d !== "" && goesAgainst(v.file, v.person, d);
  const recommended = r?.decision && !onMerits(v.file, v.person);

  if (v.person.level === 0 || v.state === "decided" || v.state === "reading") return null;
  if (v.state === "underwriter" && v.owner !== v.person.id) {
    return (
      <section className="sheet pad row" style={{ justifyContent: "space-between" }}>
        <p>This file is with {personName(v.owner)}.</p>
        <button className="btn" disabled={busy} onClick={async () => { setBusy(true); setError(await act(() => takeAction(v.ref))); setBusy(false); }}>Take this file</button>
        {error && <p className="error">{error}</p>}
      </section>
    );
  }
  if (!open) {
    return (
      <section className="sheet pad row" style={{ justifyContent: "space-between" }}>
        <p>{v.state === "broker" ? "The broker has been asked and has not answered yet." : "An assistant still has something to settle on this file."}</p>
        <button className="link" onClick={() => setOpen(true)}>Decide without waiting</button>
      </section>
    );
  }

  const waiting = v.file.missing.filter((m) => m.state === "open" || m.state === "asked");
  const pick = (x: Decision) => {
    setD(x);
    setEmail(x === "refer" ? null : { ...v.emails[x] });
    setError("");
  };
  const to = d === "refer" ? referTo(v.person, t).name : null;

  return (
    <section className="sheet decide" id="decision">
      <header>
        <h2>Your decision</h2>
        <p>Goes on the record with your name, the time and your reason.</p>
      </header>
      <form className="pad stack" onSubmit={async (e) => {
        e.preventDefault();
        if (!d) return setError("Choose quote, decline or refer.");
        setBusy(true);
        setError(await act(() => decideAction(v.ref, { decision: d, reason, againstReason: against ? why : undefined, email })));
        setBusy(false);
      }}>
        <fieldset>
          <legend className="visually-hidden">Decision</legend>
          <div className="options">
            {OPTIONS.map((o) => {
              const may = v.may[o.d];
              return (
                <label className="option" key={o.d}>
                  <input type="radio" name="decision" value={o.d} disabled={!may.ok} checked={d === o.d} onChange={() => pick(o.d)} />
                  <strong className={may.ok ? `d-${o.d}` : undefined}>{o.name}</strong>
                  <small>{may.ok ? o.says : may.why}</small>
                </label>
              );
            })}
          </div>
        </fieldset>
        {d && (
          <>
            {waiting.length > 0 && d === "quote" && <p className="note">Still missing: {waiting.map((m) => m.label.toLowerCase()).join(", ")}. Say in your reason what the quote depends on.</p>}
            {against && (
              <label className="field">
                <span>The agents {recommended ? `recommended ${r!.decision}` : `leaned to ${r?.leaning}`}. What did they miss?</span>
                <small>The Chief Underwriting Officer uses these answers to improve the guide.</small>
                <textarea value={why} onChange={(e) => setWhy(e.target.value)} required minLength={10} rows={2} />
              </label>
            )}
            <label className="field">
              <span>{d === "refer" ? `Why are you referring this to ${to}?` : `Why are you ${d === "quote" ? "quoting" : "declining"}?`}</span>
              <textarea value={reason} onChange={(e) => setReason(e.target.value)} required minLength={10} rows={3} placeholder={d === "refer" ? "What you want them to look at" : "A sentence or two, in your own words"} />
            </label>
            {email && (
              <details open={d === "decline"}>
                <summary><strong>Email to {v.file.broker.contact}</strong> <span className="quiet">sent when you sign</span></summary>
                <div className="stack" style={{ marginTop: 10 }}>
                  <input className="input" aria-label="Subject" value={email.subject} onChange={(e) => setEmail({ ...email, subject: e.target.value })} />
                  <textarea aria-label="Message" rows={10} value={email.body} onChange={(e) => setEmail({ ...email, body: e.target.value })} />
                  <button type="button" className="link small" onClick={() => setEmail(null)}>Do not send an email</button>
                </div>
              </details>
            )}
          </>
        )}
        {error && <p className="error" role="alert">{error}</p>}
        <div className="sign">
          <div className="line">{d && reason.trim().length >= 10 ? <span className="signature">{v.person.name}</span> : <span className="quiet small">{v.person.name}, {v.person.title.toLowerCase()}</span>}</div>
          <button className="btn primary" disabled={busy || !d}>{busy ? "Signing" : d === "refer" ? "Sign and refer" : d === "quote" ? "Sign and quote" : d === "decline" ? "Sign and decline" : "Sign"}</button>
        </div>
      </form>
    </section>
  );
}

/** A decision that has been made, signed in blue. */
export function Decided() {
  const { v } = useFile();
  const newest = useRef<HTMLElement>(null);
  const seen = useRef(v.decisions.length);
  // Signing happens far down the page and the signed decision is at the top of it. Go there, so that people see what they signed.
  useEffect(() => {
    if (v.decisions.length > seen.current) newest.current?.scrollIntoView({ block: "center" });
    seen.current = v.decisions.length;
  }, [v.decisions.length]);
  if (!v.decisions.length) return null;
  return (
    <>
      {[...v.decisions].reverse().map((d, i) => (
        <section className="sheet decide" key={d.at} ref={i === 0 ? newest : undefined}>
          <div className="pad signed">
            <div>
              <h2 className={`d-${d.decision}`}>{d.decision === "quote" ? "Quoted" : d.decision === "decline" ? "Declined" : "Referred"}</h2>
              <p style={{ marginTop: 6, maxWidth: "62ch" }}>{d.reason}</p>
              {d.against && d.againstReason && <p className="quiet" style={{ marginTop: 6 }}>Against the agents&rsquo; recommendation: {d.againstReason}</p>}
            </div>
            <div style={{ textAlign: "right" }}>
              <span className="signature">{personName(d.by)}</span>
              <p className="small quiet">{clock(d.at)}</p>
            </div>
          </div>
        </section>
      ))}
    </>
  );
}
