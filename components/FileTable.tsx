import Link from "next/link";
import { money, shortDate, waiting } from "@/lib/domain/format";
import type { Guide } from "@/lib/domain/guide";
import { personName } from "@/lib/domain/people";
import { nextStep } from "@/lib/desk-view";
import type { DecisionRow, Submission } from "@/lib/db/store";

const WORD = { quote: "Quote", decline: "Decline", refer: "Refer" } as const;

export function FileTable({ items, guide, decisions }: { items: Submission[]; guide: Guide; decisions: Map<number, DecisionRow> }) {
  const now = Date.now();
  return (
    <div className="scroll">
      <table className="files">
        <colgroup><col style={{ width: "25%" }} /><col /><col style={{ width: 124 }} /><col style={{ width: 82 }} /><col style={{ width: 92 }} /></colgroup>
        <thead>
          <tr>
            <th>Business</th>
            <th>Next</th>
            <th className="num">Insured value</th>
            <th className="nowrap">Starts</th>
            <th className="num">Arrived</th>
          </tr>
        </thead>
        <tbody>
          {items.map((s) => {
            const d = s.state === "decided" ? decisions.get(s.ref) : null;
            const r = s.file?.recommendation;
            return (
              <tr key={s.ref}>
                <td>
                  <Link className="title" href={`/file/${s.ref}`}>{s.insured ?? s.subject}</Link>
                  <div className="small quiet">{s.broker}, {s.ref}</div>
                </td>
                <td className="next">
                  {d ? (
                    <>
                      <span className="by-person"><strong>{d.decision === "quote" ? "Quoted" : "Declined"}</strong> by {personName(d.by_person)}.</span>{" "}
                      <span className="quiet">{d.reason.length > 130 ? `${d.reason.slice(0, 127).trim()}…` : d.reason}</span>
                    </>
                  ) : (
                    <>
                      {s.state === "underwriter" && r?.decision && <span className="agent-mark" style={{ fontWeight: 650, marginRight: 9 }}>{WORD[r.decision]}</span>}
                      {nextStep(s, guide)}
                    </>
                  )}
                </td>
                <td className="num" data-label="Insured value">{money(s.insured_value) || <span className="quiet">not given</span>}</td>
                <td className="nowrap" data-label="Starts">{s.start_date ? shortDate(s.start_date).replace(/, \d{4}$/, "") : <span className="quiet">not given</span>}</td>
                <td className="num quiet" data-label="Arrived">{waiting(now - s.received_at.getTime())}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
