import type { Metadata } from "next";
import { Live } from "@/components/Live";
import { Go } from "@/components/Go";
import { notFound } from "next/navigation";
import { PrintButton } from "@/components/PrintButton";
import { listApprovals } from "@/lib/approval";
import { getSubmission, guideAt, listDecisions, listDocs, listEvents, listSteps } from "@/lib/db/store";
import { field } from "@/lib/domain/fields";
import { locationName } from "@/lib/domain/file";
import { dayOf, plural, show, timeOf } from "@/lib/domain/format";
import { clause } from "@/lib/domain/guide";
import { KIND_NAME } from "@/lib/domain/merge";
import { person as who, personName } from "@/lib/domain/people";
import { canonical, firstBreak, sha256 } from "@/lib/domain/record";
import type { Fact } from "@/lib/domain/types";
import { needSession } from "@/lib/session";

type Props = { params: Promise<{ ref: string }> };
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return { title: `Record of ${(await params).ref}` };
}

const stamp = (at: Date | string) => `${dayOf(at)}, ${timeOf(at)}`;

/** Everything a regulator or an internal auditor asks for about one submission, on one page. */
export default async function RecordPage({ params }: Props) {
  const ref = Number((await params).ref);
  const { ws, stamp: now } = await needSession(Number.isInteger(ref) ? ref : undefined);
  const s = Number.isInteger(ref) ? await getSubmission(ws, ref) : null;
  if (!s?.file) notFound();
  const f = s.file;
  const [docs, events, decisions, steps, guide, signed] = await Promise.all([listDocs(ws, ref), listEvents(ws, ref), listDecisions(ws, ref), listSteps(ws, ref), guideAt(ws, f.guideVersion), listApprovals(ws)]);
  const release = signed.find((a) => a.action === "approved" && a.at <= s.received_at) ?? signed.at(-1);
  const broken = firstBreak(ref, events);
  const sealed = decisions.every((d) => sha256(canonical(d.snapshot)) === d.snapshot_sha256);
  const agents = [...new Map(steps.filter((x) => x.model && x.state === "done").map((x) => [x.agent, x.model!])).entries()];
  const source = (x: Fact) => {
    if (x.trust === "worked_out") return "Worked out from other values";
    if (x.trust === "lookup") return "Tarnfield location data";
    const d = docs.find((y) => y.id === x.source?.doc);
    return d ? `${d.name}${x.source?.cell ? `, cell ${x.source.cell}` : d.content && d.content.pages.length > 1 ? `, page ${x.source?.page}` : ""}` : "";
  };
  const how = (x: Fact) => (x.person ? `${x.person.action === "confirmed" ? "Confirmed" : x.person.action === "entered" ? "Entered" : `Corrected from ${show(field(x.group, x.key), x.person.was ?? null) || "blank"}`} by ${personName(x.person.by)}` : { found: "Matched word for word", cell: "Copied from the cell", scan: "Read from a scan", unfound: "Not matched", worked_out: "", lookup: "", person: "" }[x.trust]);
  const name = (x: Fact) => `${field(x.group, x.key).label}${x.group === "location" && x.index ? `, ${locationName(f, x.index)}` : x.group === "claim" ? `, claim ${x.index}` : x.group === "lossrun" ? `, claims report ${x.index}` : ""}`;

  return (
    <div className="doc-page">
      <Live stamp={now} file={ref} />
      <div className="row no-print" style={{ justifyContent: "space-between", marginBottom: 22 }}>
        <Go href={`/file/${ref}`} className="link">Back to the file</Go>
        <span className="row">
          <a className="btn small" href={`/api/record/${ref}`}>Download as data</a>
          <PrintButton />
        </span>
      </div>
      <h1>Record of submission {ref}</h1>
      <p style={{ marginTop: 6 }}>{s.insured ?? s.subject}, from {s.broker}. Received {stamp(s.received_at)}.</p>
      <p className={broken || !sealed ? "error" : "note"} style={{ marginTop: 16 }}>
        {broken ? `This record has been altered. ${broken.why}` : !sealed ? "The sealed copy of a decision no longer matches its fingerprint." : `This record is whole. All ${events.length} entries follow from one another${decisions.length ? ", and the copy sealed at each decision matches its fingerprint" : ""}.`}
      </p>

      <h2>Who decided, and why</h2>
      {decisions.length === 0 && <p>No decision has been made yet.</p>}
      {decisions.map((d) => (
        <div key={d.id} className="signed" style={{ padding: "12px 0", borderBottom: "1px solid var(--rule)" }}>
          <div>
            <p><strong className={`d-${d.decision}`}>{d.decision === "quote" ? "Quote" : d.decision === "decline" ? "Decline" : "Refer"}</strong>, {stamp(d.at)}</p>
            <p style={{ marginTop: 4 }}>{d.reason}</p>
            {d.against ? <p style={{ marginTop: 4 }}><strong>Against the recommendation.</strong> {d.against_reason}</p> : <p className="quiet" style={{ marginTop: 4 }}>In line with the recommendation.</p>}
            <p className="finger" style={{ marginTop: 6 }}>Sealed copy {d.snapshot_sha256}</p>
          </div>
          <div style={{ textAlign: "right" }}>
            <span className="signature">{personName(d.by_person)}</span>
            <p className="small quiet">{who(d.by_person)?.title}</p>
          </div>
        </div>
      ))}

      <h2>What the agents recommended</h2>
      {f.recommendation ? (
        <>
          <p><span className="agent-mark">{f.recommendation.decision ? { quote: "Quote", decline: "Decline", refer: "Refer" }[f.recommendation.decision] : "Too early to recommend"}</span>{f.recommendation.decision !== f.recommendation.leaning && f.recommendation.leaning !== "unclear" ? `, leaning ${f.recommendation.leaning} on the merits` : ""}. {f.recommendation.headline}</p>
          <table className="facts" style={{ marginTop: 8 }}>
            <tbody>
              {[["For", f.recommendation.reasonsFor], ["Against", f.recommendation.reasonsAgainst]].map(([label, points]) => (
                <tr key={label as string}><th scope="row">{label as string}</th><td>{(points as { text: string }[]).map((p) => <p key={p.text}>{p.text}</p>)}{!(points as unknown[]).length && "None given"}</td></tr>
              ))}
            </tbody>
          </table>
        </>
      ) : <p>The briefing agent did not produce a recommendation for this file.</p>}
      <p className="small quiet" style={{ marginTop: 8 }}>Models used: {agents.map(([a, m]) => `${a} (${m})`).join(", ") || "none"}. {release && `${personName(release.by_person)} approved release ${release.release} of the agents on ${dayOf(release.at)}. `}The agents cannot decide, send an email or change a policy.</p>

      <h2>How it measured against the guide</h2>
      <p className="quiet small">Appetite guide version {f.guideVersion}, checked by fixed rules.</p>
      <table className="facts">
        <tbody>
          {f.checks.map((c) => {
            const r = guide?.body.rules.find((x) => x.id === c.rule);
            return (
              <tr key={c.rule}>
                <th scope="row">{c.title}</th>
                <td>{c.found}{r && <span className="small quiet" style={{ display: "block" }}>{clause(r)}</span>}</td>
                <td className="nowrap">{c.status === "pass" ? "Met" : c.status === "unknown" ? "Not known" : <strong>{{ decline: "Decline", refer: "Refer", ask: "Ask" }[c.outcome]}</strong>}</td>
              </tr>
            );
          })}
        </tbody>
      </table>

      <h2>What stood out</h2>
      {f.findings.length ? (
        <table className="facts"><tbody>
          {f.findings.map((x) => <tr key={x.id}><th scope="row">{x.title}</th><td>{x.detail}{x.settled && <p className="by-person">{x.settled.by === "broker" ? "The broker" : personName(x.settled.by)}: {x.settled.note}</p>}</td></tr>)}
        </tbody></table>
      ) : <p>Nothing.</p>}

      <h2>Information used</h2>
      <h3>Documents</h3>
      <table className="facts"><tbody>
        {docs.map((d) => <tr key={d.id}><th scope="row">{d.kind === "email" || d.kind === "reply" ? "Email" : KIND_NAME[d.kind].replace(/^./, (c) => c.toUpperCase())}</th><td>{d.name}<span className="finger" style={{ display: "block" }}>SHA-256 {d.sha256}</span></td></tr>)}
      </tbody></table>
      <h3 style={{ marginTop: 18 }}>{plural(f.facts.length, "fact")}</h3>
      <div className="scroll">
        <table className="facts">
          <thead><tr><th>Fact</th><th>Value</th><th>Where from</th><th>How checked</th></tr></thead>
          <tbody>
            {f.facts.filter((x) => x.key !== "name").map((x) => <tr key={x.id}><th scope="row">{name(x)}</th><td className={x.person ? "val-person" : undefined}>{show(field(x.group, x.key), x.value)}</td><td className="small">{source(x)}</td><td className="small">{how(x)}</td></tr>)}
            {f.missing.map((m) => <tr key={m.id}><th scope="row">{m.label}{m.where.length ? `, ${m.where.join(", ")}` : ""}</th><td className="missing">{m.state === "waived" ? "Not needed" : "Missing"}</td><td /><td className="small">{m.state === "asked" ? "Broker asked" : m.state === "waived" ? "A person went ahead without it" : ""}</td></tr>)}
          </tbody>
        </table>
      </div>

      <h2>Everything that happened</h2>
      <p className="quiet small">Shown in Eastern time. The sealed copy and the data you can download keep UTC.</p>
      <ul className="trail">
        {events.map((e) => (
          <li key={e.seq}>
            <span className={`dot ${e.kind}`} />
            <time className="small quiet" dateTime={e.at}>{dayOf(e.at).replace(/, \d{4}$/, "")}<br />{timeOf(e.at)}</time>
            <div>
              <p><strong className={e.kind === "person" ? "by-person" : undefined}>{who(e.actor) ? personName(e.actor) : e.actor.charAt(0).toUpperCase() + e.actor.slice(1)}</strong> {e.action}.</p>
              <p className="finger">{e.seq}. {e.hash}</p>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
