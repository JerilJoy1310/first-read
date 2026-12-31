import type { Metadata } from "next";
import { Live } from "@/components/Live";
import { Go } from "@/components/Go";
import { currentGuide, listDecisions, listSubmissions } from "@/lib/db/store";
import { plural } from "@/lib/domain/format";
import { personName } from "@/lib/domain/people";
import { needSession } from "@/lib/session";

export const metadata: Metadata = { title: "Overview" };

/** What it takes an assistant to prepare one submission by hand, on average. Tarnfield's own estimate. */
const BY_HAND = 45;

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? (s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2) : null;
};
const span = (ms: number | null) => (ms === null ? "None yet" : ms < 90_000 ? `${Math.round(ms / 1000)} s` : ms < 5_400_000 ? `${Math.round(ms / 60_000)} min` : `${(ms / 3_600_000).toFixed(1)} h`);

/** For the people who answer for the desk: is it fast, is it consistent, and what gets in its way? */
export default async function Overview() {
  const { ws, stamp } = await needSession();
  const [all, decisions, guide] = await Promise.all([listSubmissions(ws), listDecisions(ws), currentGuide(ws)]);
  const subs = all.filter((s) => s.file?.kind === "submission");
  const prepared = median(subs.filter((s) => s.prepared_at).map((s) => s.prepared_at!.getTime() - s.received_at.getTime()).filter((x) => x > 0));
  const answered = subs.filter((s) => s.first_response_at);
  const first = median(answered.map((s) => s.first_response_at!.getTime() - s.received_at.getTime()));
  const straight = subs.filter((s) => s.file!.triage && s.file!.missing.length === 0 && !s.file!.findings.some((f) => f.blocking)).length + subs.filter((s) => s.file!.triage?.lane === "no" && (s.file!.missing.length > 0 || s.file!.findings.some((f) => f.blocking))).length;
  const outside = subs.filter((s) => s.file!.triage?.lane === "no").length;
  const against = decisions.filter((d) => d.against);

  const places = [
    ["With an assistant", subs.filter((s) => ["assistant", "failed"].includes(s.state)).length],
    ["Waiting for a broker", subs.filter((s) => s.state === "broker").length],
    ["With an underwriter", subs.filter((s) => s.state === "underwriter").length],
    ["Decided", subs.filter((s) => s.state === "decided").length],
  ] as const;
  const most = Math.max(1, ...places.map(([, n]) => n));

  const brokers = [...new Set(subs.map((s) => s.broker))].map((b) => {
    const own = subs.filter((s) => s.broker === b);
    const gaps = own.flatMap((s) => s.file!.missing.map((m) => m.label.toLowerCase()));
    return { b, n: own.length, incomplete: own.filter((s) => s.file!.missing.length > 0).length, gaps: [...new Set(gaps)] };
  }).sort((a, b) => b.incomplete / b.n - a.incomplete / a.n);

  const rules = guide.body.rules.map((r) => ({ r, hits: subs.filter((s) => s.file!.checks.some((c) => c.rule === r.id && c.status === "hit")) })).filter((x) => x.hits.length).sort((a, b) => b.hits.length - a.hits.length);

  return (
    <div className="page">
      <Live stamp={stamp} />
      <div className="page-head">
        <div>
          <h1>How the desk is running</h1>
          <p>Worked out from the {plural(subs.length, "submission")} on this desk. The agents&rsquo; times are real. What staff had done before you arrived is made up.</p>
        </div>
      </div>
      <dl className="figures">
        <div><dt>Email to prepared file</dt><dd>{span(prepared)}<small>Median, from arrival to a file a person can act on</small></dd></div>
        <div><dt>First response to the broker</dt><dd>{span(first)}<small>Median of {answered.length}. It averages three working days today</small></dd></div>
        <div><dt>Went straight to an underwriter</dt><dd>{straight} of {subs.length}<small>Nothing to key, check or chase. By hand, about {Math.round((straight * BY_HAND) / 60)} hours at {BY_HAND} minutes each</small></dd></div>
        <div><dt>Outside the guide</dt><dd>{outside} of {subs.length}<small>Found before anyone typed a word. Today it comes after keying</small></dd></div>
      </dl>
      <div className="two">
        <section className="sheet">
          <header><h2>Where files are now</h2></header>
          <table className="facts"><tbody>
            {places.map(([label, n]) => (
              <tr key={label}>
                <th scope="row">{label}</th>
                <td><span style={{ display: "inline-block", height: 12, width: `calc(${(n / most) * 78}% + 2px)`, background: "var(--rule-strong)", verticalAlign: "-1px", marginRight: 10 }} />{n}</td>
              </tr>
            ))}
          </tbody></table>
        </section>
        <section className="sheet">
          <header><h2>Where people disagreed</h2><p>{decisions.length - against.length} of {decisions.length} decisions matched the agents</p></header>
          {against.length ? (
            <ul className="todo">{against.map((d) => {
              const s = subs.find((x) => x.ref === d.ref);
              return <li key={d.id}><p className="q"><Go className="link" href={`/file/${d.ref}/record`}>{s?.insured ?? d.ref}</Go></p><p>The agents said {s?.file?.recommendation?.decision ?? s?.file?.recommendation?.leaning}. {personName(d.by_person)} {d.decision === "quote" ? "quoted" : d.decision === "decline" ? "declined" : "referred it"}. <span className="by-person">What they missed:</span> {d.against_reason}</p></li>;
            })}<li><p className="small quiet">Each one is a reason to look at the guide. Nothing here changes it by itself.</p></li></ul>
          ) : <p className="empty">Nobody has decided against the agents yet. When someone does, what they say the agents missed appears here.</p>}
        </section>
        <section className="sheet">
          <header><h2>What brokers leave out</h2><p>Worth raising at the next broker review</p></header>
          <table className="facts">
            <thead><tr><th>Broker</th><th>Incomplete</th><th>Usually missing</th></tr></thead>
            <tbody>{brokers.map((x) => <tr key={x.b}><th scope="row" style={{ color: "var(--ink)" }}>{x.b}</th><td className="nowrap">{x.incomplete} of {x.n}</td><td>{x.gaps.slice(0, 3).join(", ") || <span className="quiet">Nothing</span>}{x.gaps.length > 3 ? ` and ${x.gaps.length - 3} more` : ""}</td></tr>)}</tbody>
          </table>
        </section>
        <section className="sheet">
          <header><h2>Which rules send files elsewhere</h2><p><Go href="/guide" className="link">Open the guide</Go></p></header>
          <table className="facts"><tbody>
            {rules.map(({ r, hits }) => <tr key={r.id}><th scope="row" style={{ color: "var(--ink)" }}>{r.title}</th><td>{hits.map((s, i) => <span key={s.ref}>{i ? ", " : ""}<Go href={`/file/${s.ref}#guide`} className="link" style={{ fontWeight: 500 }}>{(s.insured ?? s.subject).replace(/,? (Inc\.|LLC|Ltd\.|Company|Co\.)$/g, "")}</Go></span>)}</td></tr>)}
          </tbody></table>
        </section>
      </div>
    </div>
  );
}
