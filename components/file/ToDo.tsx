"use client";
import { useState } from "react";
import { passOnAction, sendQuestionsAction, setFactAction, settleAction, waiveAction } from "@/app/actions";
import { field } from "@/lib/domain/fields";
import { locationName } from "@/lib/domain/file";
import { list, money, show } from "@/lib/domain/format";
import { toCheck } from "@/lib/domain/merge";
import { personName } from "@/lib/domain/people";
import type { Finding, Missing } from "@/lib/domain/types";
import { canWork, useFile } from "./context";
import { sourceName, Src } from "./Value";

/** An assistant's list for one file: only what the agents could not settle, each with its answer one click away. */
export function ToDo() {
  const { v, act } = useFile();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  if (!canWork(v) || v.state === "underwriter") return null;
  const f = v.file;
  const settle = f.findings.filter((x) => x.blocking && x.state !== "settled");
  const missing = f.missing.filter((m) => m.state === "open" || m.state === "asked");
  const look = toCheck(f, v.guide.required);
  const duplicate = settle.some((x) => x.kind === "duplicate");
  const left = settle.length + missing.length + look.length;
  const to = f.triage ? personName(f.triage.lane === "no" ? "owen" : f.triage.level === 1 ? "owen" : f.triage.level === 2 ? "priya" : "ruth") : "";
  const run = async (fn: Parameters<typeof act>[0]) => {
    setBusy(true);
    setError(await act(fn));
    setBusy(false);
  };

  return (
    <section className="sheet" id="to-do">
      <header>
        <h2>{v.state === "broker" ? "Waiting for the broker" : left ? "What this file needs" : "Nothing left to settle"}</h2>
        <p>{left ? "Everything else has been read and matched to its source." : `Ready for ${to}.`}</p>
      </header>
      <ul className="todo">
        {settle.map((x) => <li key={x.id}><Settle x={x} run={run} busy={busy} /></li>)}
        {look.map((x) => {
          const d = field(x.group, x.key);
          const name = `${d.label}${x.group === "location" && x.index !== null ? ` for ${locationName(f, x.index)}` : x.group === "claim" ? `, claim ${x.index}` : ""}`;
          return (
            <li key={x.id}>
              <p className="q">{name}: {x.source ? <Src source={x.source}>{show(d, x.value)}</Src> : show(d, x.value)}</p>
              <p className="small quiet">{x.doubt ?? "Read from a scan."}</p>
              <div className="pick">
                <button className="btn small" disabled={busy} onClick={() => run(() => setFactAction(v.ref, x.id, String(x.value), undefined, false))}>That is right</button>
                <Change id={x.id} label={name} run={run} busy={busy} />
              </div>
            </li>
          );
        })}
        {missing.map((m) => <li key={m.id}><Gap m={m} run={run} busy={busy} /></li>)}
      </ul>
      {error && <p className="error" style={{ margin: "0 20px 14px" }} role="alert">{error}</p>}
      {f.draft && v.state === "assistant" && !duplicate && <Draft />}
      {!duplicate && (
        <div className="pad row" style={{ borderTop: "1px solid var(--rule)", justifyContent: "space-between" }}>
          <p className="small quiet" style={{ maxWidth: "48ch" }}>{left ? `You can pass it on now if ${to} should see it as it is. What is missing goes with it.` : `${f.triage && f.triage.level > 1 && f.triage.lane !== "no" ? `${f.triage.levelReasons[0]} So it goes to ${to}.` : `${to} can decide it as it is.`} Nothing is retyped: the policy system gets its record when the decision is made.`}</p>
          <button className={left ? "btn" : "btn primary"} disabled={busy} onClick={() => run(() => passOnAction(v.ref))}>Pass to {to}</button>
        </div>
      )}
    </section>
  );
}

type Run = (fn: Parameters<ReturnType<typeof useFile>["act"]>[0]) => Promise<void>;

function Settle({ x, run, busy }: { x: Finding; run: Run; busy: boolean }) {
  const { v } = useFile();
  const f = v.file;
  const [writing, setWriting] = useState(false);
  // For a disagreement about one value, the two answers are the buttons.
  const id = x.id === "conflict.total_value" ? "account.total_value_stated" : x.id === "conflict.locations_count" ? "account.locations_count" : x.id.startsWith("conflict.") && !x.id.startsWith("conflict.printed") ? x.id.slice(9) : null;
  const fact = id ? f.facts.find((y) => y.id === id) : null;
  const options: { label: string; raw: string }[] = [];
  if (fact && id) {
    const d = field(fact.group, fact.key);
    const other = x.id === "conflict.total_value" ? f.totals.insuredValue : x.id === "conflict.locations_count" ? new Set(f.facts.filter((y) => y.group === "location").map((y) => y.index)).size : (fact.others?.[0]?.value ?? null);
    for (const val of [fact.value, other]) if (val !== null) options.push({ label: d.type === "money" ? money(Number(val)) : show(d, val), raw: String(val) });
  }
  return (
    <>
      <p className="q">{x.title}{x.state === "asked" && <span className="tag" style={{ marginLeft: 8 }}>Asked</span>}</p>
      <p>{x.detail}</p>
      {x.heard && <p style={{ marginTop: 4 }}><strong style={{ fontWeight: 600 }}>{f.broker.contact.split(" ")[0]}&rsquo;s answer so far:</strong> {x.heard}</p>}
      {x.sources.length > 0 && <p className="refs">{x.sources.map((s, i) => <Src key={i} source={s} small>{sourceName(v, s)}</Src>)}</p>}
      {writing ? (
        <Reason label="How was it settled?" busy={busy} cancel={() => setWriting(false)} go={(note) => run(() => settleAction(v.ref, x.id, note))} />
      ) : (
        <div className="pick">
          {options.map((o) => <button key={o.raw} className="btn small" disabled={busy} onClick={() => run(() => setFactAction(v.ref, id!, o.raw))}>{o.label} is right</button>)}
          <button className="link small" onClick={() => setWriting(true)}>{options.length ? "Settled another way" : "Mark as settled"}</button>
        </div>
      )}
    </>
  );
}

function Gap({ m, run, busy }: { m: Missing; run: Run; busy: boolean }) {
  const { v } = useFile();
  const [mode, setMode] = useState<"" | "enter" | "waive">("");
  const enterable = m.factIds.length > 0 && !m.id.startsWith("missing.claims") && m.id !== "missing.locations";
  return (
    <>
      <p className="q">{m.label} is missing{m.where.length ? ` for ${list(m.where)}` : ""}{m.state === "asked" && <span className="tag" style={{ marginLeft: 8 }}>Asked</span>}</p>
      {mode === "" && (
        <div className="pick">
          {enterable && <button className="link small" onClick={() => setMode("enter")}>Type it in</button>}
          <button className="link small" onClick={() => setMode("waive")}>Go ahead without it</button>
        </div>
      )}
      {mode === "enter" && (
        <form className="pick" onSubmit={(e) => {
          e.preventDefault();
          const form = new FormData(e.currentTarget);
          void (async () => {
            for (const id of m.factIds) {
              const value = String(form.get(id) ?? "").trim();
              if (value) await run(() => setFactAction(v.ref, id, value));
            }
            setMode("");
          })();
        }}>
          {m.factIds.map((id, i) => (
            <label key={id} className="row small">
              {m.where[i] ?? m.label}
              <input className="input" style={{ width: 130, padding: "4px 8px" }} name={id} />
            </label>
          ))}
          <button className="btn small primary" disabled={busy}>Save</button>
          <button type="button" className="link small" onClick={() => setMode("")}>Cancel</button>
        </form>
      )}
      {mode === "waive" && <Reason label="Why is it not needed?" busy={busy} cancel={() => setMode("")} go={(note) => run(() => waiveAction(v.ref, m.id, note))} />}
    </>
  );
}

function Change({ id, label, run, busy }: { id: string; label: string; run: Run; busy: boolean }) {
  const { v } = useFile();
  const [open, setOpen] = useState(false);
  if (!open) return <button className="link small" onClick={() => setOpen(true)}>Correct it</button>;
  return (
    <form className="inline-edit" onSubmit={(e) => { e.preventDefault(); const value = String(new FormData(e.currentTarget).get("value")); void run(() => setFactAction(v.ref, id, value)); }}>
      <input className="input" name="value" aria-label={label} autoFocus />
      <button className="btn small primary" disabled={busy}>Save</button>
    </form>
  );
}

function Reason({ label, go, cancel, busy }: { label: string; go: (note: string) => void; cancel: () => void; busy: boolean }) {
  return (
    <form className="pick" onSubmit={(e) => { e.preventDefault(); go(String(new FormData(e.currentTarget).get("note"))); }}>
      <input className="input" name="note" required minLength={5} aria-label={label} placeholder={label} autoFocus style={{ flex: "1 1 260px" }} />
      <button className="btn small primary" disabled={busy}>Save</button>
      <button type="button" className="link small" onClick={cancel}>Cancel</button>
    </form>
  );
}

/** One email with every question. The agent drafts it; a person sends it. */
function Draft() {
  const { v, act } = useFile();
  const d = v.file.draft!;
  const [subject, setSubject] = useState(d.subject);
  const [body, setBody] = useState(d.body);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return (
    <form className="pad stack" style={{ borderTop: "1px solid var(--rule)" }} onSubmit={async (e) => { e.preventDefault(); setBusy(true); setError(await act(() => sendQuestionsAction(v.ref, { subject, body }))); setBusy(false); }}>
      <div>
        <h3>Ask {v.file.broker.contact.split(" ")[0]} for everything at once</h3>
        <p className="small quiet">Drafted by an agent. Change anything before you send it.</p>
      </div>
      <input className="input" aria-label="Subject" value={subject} onChange={(e) => setSubject(e.target.value)} />
      <textarea aria-label="Message" rows={Math.min(18, body.split("\n").length + 3)} value={body} onChange={(e) => setBody(e.target.value)} />
      {error && <p className="error" role="alert">{error}</p>}
      <div className="row"><button className="btn primary" disabled={busy}>{busy ? "Sending" : `Send to ${v.file.broker.contact.split(" ")[0]}`}</button></div>
    </form>
  );
}

/** Kept for the underwriter's page: the gaps, without the assistant's controls. */
export function StillOpen() {
  const { v } = useFile();
  const missing = v.file.missing.filter((m) => m.state !== "answered" && m.state !== "waived");
  if (!missing.length || v.person.role === "assistant") return null;
  const no = v.file.triage?.lane === "no";
  return (
    <p className="note" style={{ margin: "16px 0" }}>
      {no ? "Also missing, but not chased because it would not change the answer: " : "Still missing: "}
      {list(missing.map((m) => `${m.label.toLowerCase()}${m.where.length ? ` for ${list(m.where)}` : ""}`))}.
    </p>
  );
}
