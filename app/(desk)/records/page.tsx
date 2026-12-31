import type { Metadata } from "next";
import { Live } from "@/components/Live";
import { Go } from "@/components/Go";
import { PickOne } from "@/components/PickOne";
import { query } from "@/lib/db";
import { listDecisions, listSubmissions } from "@/lib/db/store";
import { clock, plural } from "@/lib/domain/format";
import { personName } from "@/lib/domain/people";
import { firstBreak, type ChainedEvent } from "@/lib/domain/record";
import { needSession } from "@/lib/session";

export const metadata: Metadata = { title: "Records" };

const ASKS = [
  { key: "", label: "Everything" },
  { key: "against", label: "Decided against the agents" },
  { key: "declined", label: "Declined" },
  { key: "changed", label: "A person changed a fact" },
  { key: "without", label: "Went ahead without something" },
  { key: "open", label: "Not decided yet" },
];

/** The compliance lead's way in: start from the question, not from a file number. */
export default async function Records({ searchParams }: { searchParams: Promise<{ show?: string }> }) {
  const { ws, stamp } = await needSession();
  const show = (await searchParams).show ?? "";
  const [subs, decisions, rows] = await Promise.all([
    listSubmissions(ws), listDecisions(ws),
    query<Omit<ChainedEvent, "at"> & { ref: number; at: Date }>("select ref, seq, at, actor, kind, action, detail, prev, hash from first_read.events where ws = $1 order by ref, seq", [ws]),
  ]);
  const chains = new Map<number, ChainedEvent[]>();
  for (const r of rows) chains.set(r.ref, [...(chains.get(r.ref) ?? []), { ...r, at: r.at.toISOString() }]);
  const broken = subs.filter((s) => firstBreak(s.ref, chains.get(s.ref) ?? []) !== null);
  const has = (ref: number, re: RegExp) => (chains.get(ref) ?? []).some((e) => e.kind === "person" && re.test(e.action));
  const test: Record<string, (ref: number) => boolean> = {
    "": () => true,
    against: (r) => decisions.some((d) => d.ref === r && d.against),
    declined: (r) => decisions.some((d) => d.ref === r && d.decision === "decline"),
    changed: (r) => has(r, /^(corrected|entered)/),
    without: (r) => has(r, /^went ahead without/),
    open: (r) => !decisions.some((d) => d.ref === r && d.decision !== "refer"),
  };
  const decidedAt = (ref: number) => decisions.filter((d) => d.ref === ref).at(-1)?.at.getTime() ?? 0;
  const closed = subs.filter((s) => s.state === "decided").map((s) => s.ref);
  const list = subs.filter((s) => s.file?.kind === "submission").filter((s) => (test[show] ?? test[""])(s.ref)).sort((a, b) => decidedAt(b.ref) - decidedAt(a.ref));

  return (
    <div className="page">
      <Live stamp={stamp} />
      <div className="page-head">
        <div>
          <h1>Records</h1>
          <p>For any submission: the information used, what the agents recommended, who decided and why. Entries can be added but never changed.</p>
        </div>
        <p className={broken.length ? "error" : "tag ok"} style={{ margin: 0 }}>{broken.length ? `${plural(broken.length, "record")} altered: ${broken.map((s) => s.ref).join(", ")}` : `All ${plural(rows.length, "entry", "entries")} checked just now, nothing altered`}</p>
      </div>
      <nav className="row" aria-label="Show" style={{ marginBottom: 14 }}>
        {ASKS.map((a) => <Go key={a.key} href={a.key ? `/records?show=${a.key}` : "/records"} className="btn small" aria-current={show === a.key ? "page" : undefined} style={show === a.key ? { borderColor: "var(--ink)", boxShadow: "inset 0 0 0 1px var(--ink)" } : undefined}>{a.label}</Go>)}
        <span style={{ marginLeft: "auto" }}><PickOne refs={closed} /></span>
      </nav>
      <section className="sheet">
        {list.length ? (
          <div className="scroll">
            <table className="files">
              <colgroup><col style={{ width: "24%" }} /><col style={{ width: 128 }} /><col /><col style={{ width: 172 }} /><col style={{ width: 84 }} /></colgroup>
              <thead><tr><th>Business</th><th>Agents said</th><th>Decision and reason</th><th>Date</th><th className="num">Entries</th></tr></thead>
              <tbody>
                {list.map((s) => {
                  const d = decisions.filter((x) => x.ref === s.ref).at(-1);
                  const r = s.file?.recommendation;
                  return (
                    <tr key={s.ref}>
                      <td><Go className="title" href={`/file/${s.ref}/record`}>{s.insured ?? s.subject}</Go><div className="small quiet">{s.broker}, {s.ref}</div></td>
                      <td data-label="Agents said">{r?.decision ? <span className="agent-mark">{{ quote: "Quote", decline: "Decline", refer: "Refer" }[r.decision]}</span> : <span className="quiet">Too early</span>}</td>
                      <td>{d ? <><strong className="by-person">{d.decision === "quote" ? "Quoted" : d.decision === "decline" ? "Declined" : "Referred"} by {personName(d.by_person)}.</strong> {d.reason}{d.against && <span className="missing"> Against the agents: {d.against_reason}</span>}</> : <span className="quiet">Not decided yet</span>}</td>
                      <td className="nowrap" data-label="Date">{d ? clock(d.at) : ""}</td>
                      <td className="num quiet" data-label="Entries">{chains.get(s.ref)?.length ?? 0}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : <p className="empty">No submission on this desk matches.</p>}
      </section>
    </div>
  );
}
