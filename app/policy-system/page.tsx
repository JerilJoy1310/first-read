import type { Metadata } from "next";
import Link from "next/link";
import { Shell } from "@/components/Shell";
import { query } from "@/lib/db";
import { personName } from "@/lib/domain/people";
import { needSession } from "@/lib/session";

export const metadata: Metadata = { title: "Policy system" };

interface Rec {
  ref: number;
  id: string;
  fields: Record<string, string | number | boolean>;
  status: string;
  created_by: string;
  created_at: Date;
}

/** STAND-IN for the client's policy system. Deliberately somebody else's software. */
export default async function PolicySystem({ searchParams }: { searchParams: Promise<{ id?: string }> }) {
  const { ws, person } = await needSession();
  const rows = await query<Rec>("select ref, id, fields, status, created_by, created_at from first_read.policy_records where ws = $1 order by updated_at desc", [ws]);
  const id = (await searchParams).id;
  const rec = rows.find((r) => r.id === id) ?? rows[0];
  return (
    <Shell person={person}>
      <div className="page">
        <div className="page-head">
          <div>
            <h1>Policy system</h1>
            <p>A stand-in for the system Tarnfield already has. First Read sits beside it and fills it in: nobody types these fields. A record is written only after a person has passed a file on or decided it.</p>
          </div>
        </div>
        <div className="legacy">
          <p style={{ marginBottom: 12 }}>POLICY ADMINISTRATION / SUBMISSIONS / {rows.length} RECORD{rows.length === 1 ? "" : "S"} FROM FIRST READ</p>
          <div className="scroll">
            <table>
              <thead><tr><th>RECORD</th><th>INSURED</th><th>EFF DATE</th><th>FIELDS</th><th>STATUS</th><th>BY</th></tr></thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id}>
                    <td><Link href={`/policy-system?id=${r.id}`}>{r.id}</Link></td>
                    <td>{String(r.fields.INSURED_NM ?? "").toUpperCase()}</td>
                    <td>{r.fields.EFF_DT ?? ""}</td>
                    <td>{Object.keys(r.fields).length}</td>
                    <td>{r.status.toUpperCase()}</td>
                    <td>{personName(r.created_by).toUpperCase()}</td>
                  </tr>
                ))}
                {!rows.length && <tr><td colSpan={6}>NO RECORDS</td></tr>}
              </tbody>
            </table>
          </div>
          {rec && (
            <div style={{ borderTop: "1px solid #2c5563", marginTop: 14, paddingTop: 12 }}>
              <p style={{ marginBottom: 8 }}>{rec.id} / SUBMISSION {rec.ref}</p>
              <div className="fields">{Object.entries(rec.fields).map(([k, v]) => <div key={k}><span>{k}</span><span style={{ textAlign: "right", overflowWrap: "anywhere" }}>{String(v)}</span></div>)}</div>
            </div>
          )}
        </div>
      </div>
    </Shell>
  );
}
