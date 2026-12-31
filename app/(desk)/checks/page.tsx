import type { Metadata } from "next";
import { SignRelease } from "@/components/SignRelease";
import { listApprovals, mayStop, RELEASE } from "@/lib/approval";
import { FIELDS } from "@/lib/domain/fields";
import { clock, dayOf, list } from "@/lib/domain/format";
import { FIRST_GUIDE } from "@/lib/domain/guide";
import { person as who, personName } from "@/lib/domain/people";
import type { Score } from "@/lib/evaluate";
import { needSession } from "@/lib/session";
import { latestEvaluation } from "@/lib/workspace";

export const metadata: Metadata = { title: "Agent checks" };

/** How well the agents read, measured on papers where the right answer was fixed beforehand. */
export default async function Checks() {
  const { ws, person } = await needSession();
  const [e, signed] = await Promise.all([latestEvaluation(), listApprovals(ws)]);
  const last = signed[0];
  const running = last?.action === "approved" && last.release === RELEASE;
  // The times on a sample desk are moved to look recent, so for a day after a scoring its approval can seem to come first. The date is left out until it does not.
  const first = signed.filter((a) => a.action === "approved" && a.release === RELEASE).at(-1);
  const scoredOn = e && (!first || e.at <= first.at) ? `${dayOf(e.at)} ` : "";
  const scores = e?.results.scores ?? [];
  const papers = scores.filter((s) => s.facts.total > 0);
  const sum = (f: (s: Score) => number) => papers.reduce((a, s) => a + f(s), 0);
  const total = sum((s) => s.facts.total), right = sum((s) => s.facts.right), invented = sum((s) => s.facts.invented.length);
  const placed = scores.filter((s) => s.lane.ok).length;
  const fresh = scores.filter((s) => s.unseen);
  const special = scores.flatMap((s) => s.special.map((x) => ({ ...x, name: s.name })));
  const secs = papers.map((s) => s.seconds).sort((a, b) => a - b);
  const cost = papers.length ? sum((s) => s.cost) / papers.length : 0;

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>How well the agents read</h1>
          <p>The agents read a set of submissions whose right answers were written down first. A change to a model or an instruction is a new release: it is scored here first, and reads no real submission until the compliance lead has approved it.</p>
        </div>
      </div>
      {!e ? <p className="sheet empty">The agents have not been scored since the last release. Scores appear a few minutes after one.</p> : (
        <>
          <dl className="figures">
            <div><dt>Facts read correctly</dt><dd>{right === total ? "100" : ((right / Math.max(1, total)) * 100).toFixed(1)}%<small>{right} of {total} names, dates, places and amounts</small></dd></div>
            <div><dt>Facts made up</dt><dd>{invented}<small>Values given where the papers had none</small></dd></div>
            <div><dt>Sent to the right place</dt><dd>{placed} of {scores.length}<small>Ready, ask, refer, outside the guide or not a submission</small></dd></div>
            <div><dt>Time and cost per file</dt><dd>{secs.length ? `${secs[Math.floor(secs.length / 2)]} s` : ""}<small>Median time. ${cost.toFixed(2)} in model costs on average</small></dd></div>
          </dl>
          <section className={`sheet decide${running ? "" : " stopped"}`} style={{ marginTop: 16 }} id="approval">
            <header><h2>{running ? "Approved for use" : last?.action === "stopped" ? "Stopped" : "Waiting for approval"}</h2><p>Release {RELEASE} of the agents</p></header>
            <div className="pad stack">
              {signed.slice(0, 3).map((a, i) => (
                <div className="signed" key={a.n} style={i ? { borderTop: "1px solid var(--rule)", paddingTop: 12 } : undefined}>
                  <div>
                    {(i > 0 || !running) && <p><strong>{a.action === "approved" ? `Approved release ${a.release}` : "Stopped the agents"}</strong></p>}
                    <p style={{ maxWidth: "62ch" }}>{a.note}</p>
                  </div>
                  <div style={{ textAlign: "right" }}>
                    <span className="signature">{personName(a.by_person)}</span>
                    <p className="small quiet">{who(a.by_person)?.title}, {clock(a.at)}</p>
                  </div>
                </div>
              ))}
              <SignRelease running={running} release={RELEASE} mayStop={mayStop(person)} mayApprove={person.role === "compliance"} />
            </div>
          </section>
          <section className="sheet" style={{ marginTop: 16 }}>
            <header><h2>File by file</h2><p>Scored {scoredOn}with {e.results.models.reader.split("/").pop()} reading and {e.results.models.analyst.split("/").pop()} weighing</p></header>
            <div className="scroll">
              <table className="facts">
                <thead><tr><th>Submission</th><th>Facts</th><th>Missing items</th><th>Guide rules</th><th>Where it went</th><th className="num">Time</th></tr></thead>
                <tbody>
                  {[...scores.filter((s) => !s.unseen), ...fresh].map((s) => (
                    <tr key={s.key}>
                      <th scope="row" style={{ color: "var(--ink)" }}>{s.name}{s.unseen && <span className="small quiet" style={{ display: "block", fontWeight: 400 }}>New layout</span>}</th>
                      <td>{s.facts.total ? <>{s.facts.right} of {s.facts.total}{[...s.facts.wrong, ...s.facts.missed.map((m) => `Not found: ${m}`), ...s.facts.invented.map((m) => `Made up: ${m}`)].map((x) => <span key={x} className="small missing" style={{ display: "block", fontWeight: 400 }}>{x}</span>)}</> : <span className="quiet">None to read</span>}</td>
                      <td><Ok ok={s.missing.ok} />{!s.missing.ok && <Differs {...s.missing} name={itemName} />}</td>
                      <td><Ok ok={s.rules.ok} />{!s.rules.ok && <Differs {...s.rules} name={ruleName} />}</td>
                      <td><Ok ok={s.lane.ok && s.decision.ok} />{!(s.lane.ok && s.decision.ok) && <span className="small quiet" style={{ display: "block" }}>{s.lane.found}, {s.decision.found ?? "no view"}; expected {s.lane.expected}, {s.decision.expected ?? "no view"}</span>}</td>
                      <td className="num quiet">{s.seconds} s</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
          <section className="sheet">
            <header><h2>The traps</h2><p>Things put in the papers on purpose to catch a careless reader</p></header>
            <ul className="todo">{special.map((x) => <li key={x.what} className="row" style={{ justifyContent: "space-between" }}><span>{x.what}<span className="small quiet" style={{ display: "block" }}>{x.name}</span></span><Ok ok={x.ok} /></li>)}</ul>
          </section>
          {e.replies.length > 0 && (
            <section className="sheet">
              <header><h2>When the broker answers</h2><p>The sample replies, matched by the reply agent to what was asked</p></header>
              <div className="scroll">
                <table className="facts">
                  <thead><tr><th>Submission</th><th>Facts it settles</th><th>Where it went next</th><th className="num">Time</th></tr></thead>
                  <tbody>
                    {e.replies.map((s) => (
                      <tr key={s.key}>
                        <th scope="row" style={{ color: "var(--ink)" }}>{s.name}</th>
                        <td>{s.facts.right} of {s.facts.total}{s.facts.wrong.map((x) => <span key={x} className="small missing" style={{ display: "block", fontWeight: 400 }}>{x}</span>)}</td>
                        <td><Ok ok={s.lane.ok} />{!s.lane.ok && <span className="small quiet" style={{ display: "block" }}>{s.lane.found}; expected {s.lane.expected}</span>}</td>
                        <td className="num quiet">{s.seconds} s</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}
          <p className="small quiet" style={{ marginTop: 14 }}>{fresh.length > 0 && `The ${fresh.length} files marked as a new layout were made after the agents were finished, to see how they cope with papers they were not built on. At first sight they read 180 of 239 facts in the first four, mostly because one subtotal was taken for a building. That was put right, and four more were made: 131 of 133 at first sight. The scores above are from the latest run. `}{scores.length} files are enough to catch a bad release, not to prove a rate. In a pilot this set would be a few hundred of Tarnfield&rsquo;s own past submissions, scored the same way.</p>
        </>
      )}
    </div>
  );
}

const CLAIMS: Record<string, string> = { claims_history: "claims history", claims_years: "claims for all five years", claims_current: "an up-to-date claims report", locations: "a schedule of locations" };
const itemName = (k: string) => CLAIMS[k] ?? FIELDS.find((f) => f.key === k)?.label.toLowerCase() ?? k;
const ruleName = (id: string) => FIRST_GUIDE.rules.find((r) => r.id === id)?.title.toLowerCase() ?? id;

function Differs({ expected, found, name }: { expected: string[]; found: string[]; name: (k: string) => string }) {
  const extra = found.filter((x) => !expected.includes(x)), gone = expected.filter((x) => !found.includes(x));
  return <span className="small missing" style={{ display: "block", fontWeight: 400 }}>{[extra.length ? `Should not list ${list(extra.map(name))}` : "", gone.length ? `Did not list ${list(gone.map(name))}` : ""].filter(Boolean).join(". ")}</span>;
}
const Ok = ({ ok }: { ok: boolean }) => <span className={`tag ${ok ? "ok" : "hit"}`}>{ok ? "Right" : "Wrong"}</span>;
