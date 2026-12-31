"use client";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { clock, plural } from "@/lib/domain/format";
import { person, personName } from "@/lib/domain/people";
import type { Source } from "@/lib/domain/types";
import { working } from "@/lib/working";
import { Go } from "../Go";
import { Refs } from "./Brief";
import { useFile } from "./context";
import { sourceName, Src } from "./Value";

export function Emails() {
  const { v } = useFile();
  return (
    <section className="sheet" id="emails">
      <header><h2>Emails</h2><p>{v.broker}</p></header>
      {v.messages.map((m) => (
        <article className={`mail${m.direction === "out" ? " out" : ""}`} key={m.id}>
          <div className="head">
            <strong className={m.by ? "by-person" : undefined}>{m.from}</strong>
            <span className="small quiet">{clock(m.at)}</span>
          </div>
          <p style={{ fontWeight: 600, marginBottom: 6 }}>{m.subject}</p>
          <pre>{m.body}</pre>
        </article>
      ))}
    </section>
  );
}

/** Stands in for the broker, so the whole exchange can be seen in one sitting. */
export function BrokerReplies() {
  const { v } = useFile();
  const router = useRouter();
  const [body, setBody] = useState(v.reply?.body ?? "");
  const [sampleFiles, setSampleFiles] = useState(Boolean(v.reply?.files.length));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const files = useRef<HTMLInputElement>(null);
  if (v.state !== "broker") return null;
  return (
    <section className="sheet" style={{ borderStyle: "dashed" }}>
      <header>
        <h2>Let {v.file.broker.contact.split(" ")[0]} reply</h2>
        <p>For the demo, you write the broker&rsquo;s side.</p>
      </header>
      <form className="pad stack" onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setError("");
        const form = new FormData();
        form.set("body", body);
        if (sampleFiles) form.set("withSampleFiles", "yes");
        for (const f of files.current?.files ?? []) form.append("files", f);
        const res = await working(fetch(`/api/file/${v.ref}/reply`, { method: "POST", body: form })).catch(() => null);
        const j = await res?.json().catch(() => null);
        if (!res?.ok) setError(j?.error ?? "That did not go through. Try again.");
        else router.refresh();
        setBusy(false);
      }}>
        <textarea aria-label="The broker's reply" rows={Math.max(5, Math.min(14, body.split("\n").length + 1))} value={body} onChange={(e) => setBody(e.target.value)} placeholder="Type what the broker answers" />
        {v.reply && v.reply.files.length > 0 && <label className="row"><input type="checkbox" checked={sampleFiles} onChange={(e) => setSampleFiles(e.target.checked)} /> Attach {v.reply.files.join(" and ")}</label>}
        <label className="field small"><span>Attach your own files</span><input type="file" multiple ref={files} accept=".pdf,.xlsx,.xls,.csv,.docx,.txt,.png,.jpg,.jpeg" /></label>
        {error && <p className="error" role="alert">{error}</p>}
        <button className="btn" disabled={busy}>{busy ? "Sending" : "Send as the broker"}</button>
      </form>
    </section>
  );
}

interface Answer {
  question: string;
  answer: string;
  inFile: boolean;
  evidence: { source: Source }[];
  facts: string[];
}

/** The first few words of a quote, so that two from the same page can be told apart. */
const shorten = (s: string) => {
  const t = s.replace(/\s+/g, " ").trim();
  return t.length > 48 ? `${t.slice(0, t.lastIndexOf(" ", 46))}…` : t;
};

/** A question the brief did not think of, answered from this file only, with the words it rests on. */
export function Ask() {
  const { v } = useFile();
  const router = useRouter();
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [answers, setAnswers] = useState<Answer[]>([]);
  const newest = useRef<HTMLLIElement>(null);
  // The box is often at the foot of the window, so bring the answer into sight when it arrives.
  useEffect(() => {
    if (answers.length) newest.current?.scrollIntoView({ block: "nearest", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  }, [answers.length]);
  return (
    <section className="sheet" id="ask">
      <header><h2>Ask about this file</h2><p>Answered from these documents only, and kept on the record.</p></header>
      <form className="pad row" style={{ flexWrap: "nowrap" }} onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setError("");
        const res = await working(fetch(`/api/file/${v.ref}/ask`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ question: q }) })).catch(() => null);
        const j = await res?.json().catch(() => null);
        if (!res?.ok) setError(j?.error ?? "The agent could not answer just now. Try again in a moment.");
        else {
          setAnswers([{ question: q, ...j }, ...answers]);
          setQ("");
          router.refresh();
        }
        setBusy(false);
      }}>
        <input className="input" aria-label="Your question" value={q} onChange={(e) => setQ(e.target.value)} placeholder="What do the papers say about fire protection?" minLength={4} required />
        <button className="btn" disabled={busy || q.trim().length < 4}>{busy ? "Reading" : "Ask"}</button>
      </form>
      {error && <p className="error" style={{ margin: "0 20px 16px" }} role="alert">{error}</p>}
      {answers.length > 0 && (
        <ul className="todo" style={{ borderTop: "1px solid var(--rule)" }} aria-live="polite">
          {answers.map((a, i) => (
            <li key={answers.length - i} ref={i === 0 ? newest : undefined} style={{ scrollMarginBottom: 84 }}>
              <p className="q by-person">{a.question}</p>
              <p>{a.answer}</p>
              {(a.evidence.length > 0 || a.facts.length > 0) && (
                <p className="refs">
                  {a.evidence.map((e, n) => <Src key={n} source={e.source} small>{sourceName(v, e.source)}: &ldquo;{shorten(e.source.quote ?? "")}&rdquo;</Src>)}
                  <Refs refs={a.facts} />
                </p>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** Which agent did what, how long it took and what it cost. */
export function Prepared() {
  const { v } = useFile();
  const [open, setOpen] = useState(false);
  if (!v.steps.length) return null;
  const cost = v.steps.reduce((a, s) => a + s.cost, 0);
  return (
    <section className="sheet" id="prepared">
      <header>
        <h2>How it was prepared</h2>
        <p>{plural(v.steps.filter((s) => s.model).length, "agent step")}, ${cost < 0.01 ? cost.toFixed(3) : cost.toFixed(2)} in model costs. <button className="link" onClick={() => setOpen(!open)}>{open ? "Hide" : "Show"}</button></p>
      </header>
      {open && (
        <ol className="work">
          {v.steps.map((s, i) => (
            <li key={`${s.key}${i}`}>
              <span className={`tick ${s.state}`} style={s.model ? undefined : { background: "var(--rule-strong)", boxShadow: "none" }} />
              <strong style={{ fontWeight: 600 }}>{s.title}</strong>
              <span className="small quiet nowrap">{(s.ms / 1000).toFixed(1)} s</span>
              <span className="said">{s.note}{s.model && <span style={{ display: "block", fontSize: 13 }}>{s.agent} agent, {s.model.split("/").pop()}</span>}</span>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

export function Trail() {
  const { v } = useFile();
  return (
    <section className="sheet" id="record">
      <header>
        <h2>Record</h2>
        <p><Go className="link" href={`/file/${v.ref}/record`}>Open the full record</Go></p>
      </header>
      <ul className="trail">
        {v.events.map((e) => (
          <li key={e.seq}>
            <span className={`dot ${e.kind}`} />
            <time className="small quiet nowrap" dateTime={e.at}>{clock(e.at)}</time>
            <span><strong className={e.kind === "person" ? "by-person" : undefined} style={{ fontWeight: 600 }}>{person(e.actor) ? personName(e.actor) : e.actor.charAt(0).toUpperCase() + e.actor.slice(1)}</strong> {e.action}.</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
