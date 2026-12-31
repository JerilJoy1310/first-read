import "server-only";
import { chain, GENESIS, type ChainedEvent, type RecordEvent } from "../domain/record";
import { totals } from "../domain/file";
import type { DocText } from "../domain/evidence";
import type { Guide } from "../domain/guide";
import type { DocKind, Reading } from "../domain/merge";
import { str } from "../domain/file";
import type { Decision, FileDoc, Lane, State } from "../domain/types";
import { query, tx, type Q } from "./index";

/** Every read and write of the database goes through this file. */

export interface Submission {
  ws: string;
  ref: number;
  sample: string | null;
  state: State;
  lane: Lane | null;
  owner: string | null;
  insured: string | null;
  broker: string;
  subject: string;
  start_date: string | null;
  insured_value: number | null;
  received_at: Date;
  prepared_at: Date | null;
  first_response_at: Date | null;
  decided_at: Date | null;
  file: FileDoc | null;
  rev: number;
}
export interface Message {
  id: string;
  direction: "in" | "out";
  kind: string;
  from_name: string;
  from_email: string;
  to_email: string;
  subject: string;
  body: string;
  at: Date;
  by_person: string | null;
}
export interface Doc {
  id: string;
  message_id: string;
  name: string;
  media_type: string;
  kind: DocKind;
  sha256: string;
  size: number;
  content: DocText | null;
  reading: Reading | null;
  added_at: Date;
}
export interface Step {
  key: string;
  seq: number;
  agent: string;
  title: string;
  state: "running" | "done" | "failed";
  note: string;
  model: string | null;
  tokens_in: number;
  tokens_out: number;
  cost: number;
  started_at: Date;
  finished_at: Date | null;
  output: unknown;
}
export interface Run {
  id: string;
  trigger: string;
  state: "running" | "done" | "failed";
  guide_version: number;
  started_at: Date;
  beat_at: Date;
  finished_at: Date | null;
  error: string | null;
}
export interface DecisionRow {
  id: string;
  decision: Decision;
  by_person: string;
  level: number;
  reason: string;
  against: boolean;
  against_reason: string | null;
  snapshot: unknown;
  snapshot_sha256: string;
  at: Date;
}
export interface GuideRow {
  version: number;
  body: Guide;
  note: string;
  author: string;
  created_at: Date;
}

export async function listSubmissions(ws: string): Promise<Submission[]> {
  return query<Submission>("select * from first_read.submissions where ws = $1 order by received_at desc", [ws]);
}
export async function getSubmission(ws: string, ref: number, q: Q = query): Promise<Submission | null> {
  return (await q<Submission>("select * from first_read.submissions where ws = $1 and ref = $2", [ws, ref]))[0] ?? null;
}
/** Changes whenever anything on the desk does. */
export async function deskStamp(ws: string): Promise<string> {
  const [r] = await query<{ stamp: string }>(
    `select coalesce(string_agg(ref || '.' || rev || '.' || state, ' ' order by ref), '') || ' g' || (select coalesce(max(version), 0) from first_read.guides where ws = $1) as stamp
     from first_read.submissions where ws = $1`, [ws]);
  return r.stamp;
}
/** Changes whenever this file does, including when the agents start or finish work on it. */
export async function fileStamp(ws: string, ref: number): Promise<string> {
  const [r] = await query<{ stamp: string }>(
    `select s.rev || '.' || s.state || ' ' || coalesce((select r.id || '.' || r.state from first_read.runs r where r.ws = s.ws and r.ref = s.ref order by r.started_at desc limit 1), '')
       || ' e' || (select count(*) from first_read.events e where e.ws = s.ws and e.ref = s.ref) || ' g' || (select coalesce(max(version), 0) from first_read.guides g where g.ws = s.ws) as stamp
     from first_read.submissions s where s.ws = $1 and s.ref = $2`, [ws, ref]);
  return r?.stamp ?? "";
}
export async function listMessages(ws: string, ref: number): Promise<Message[]> {
  return query<Message>("select * from first_read.messages where ws = $1 and ref = $2 order by at", [ws, ref]);
}
export async function listDocs(ws: string, ref: number, q: Q = query): Promise<Doc[]> {
  return q<Doc>("select id, message_id, name, media_type, kind, sha256, size, content, reading, added_at from first_read.documents where ws = $1 and ref = $2 order by added_at, id", [ws, ref]);
}
/** The first paper of every file that has one, so the desk can fetch them before a file is opened. */
export async function firstPapers(ws: string): Promise<{ ref: number; id: string; print: string }[]> {
  return query("select distinct on (ref) ref, id, left(sha256, 12) as print from first_read.documents where ws = $1 and id like 'd%' and media_type = 'application/pdf' order by ref, id", [ws]);
}
export async function getBlob(ws: string, ref: number, docId: string): Promise<{ name: string; media_type: string; data: Uint8Array } | null> {
  const [r] = await query<{ name: string; media_type: string; data: Uint8Array }>(
    "select d.name, d.media_type, b.data from first_read.documents d join first_read.blobs b on b.sha256 = d.sha256 where d.ws = $1 and d.ref = $2 and d.id = $3",
    [ws, ref, docId],
  );
  return r ?? null;
}
export async function latestRun(ws: string, ref: number): Promise<Run | null> {
  return (await query<Run>("select * from first_read.runs where ws = $1 and ref = $2 order by started_at desc limit 1", [ws, ref]))[0] ?? null;
}
export async function listSteps(ws: string, ref: number, runId?: string, q: Q = query): Promise<(Step & { run_id: string })[]> {
  return q("select * from first_read.steps where ws = $1 and ref = $2 and ($3::text is null or run_id = $3) order by started_at, seq", [ws, ref, runId ?? null]);
}
export async function listEvents(ws: string, ref: number): Promise<ChainedEvent[]> {
  const rows = await query<{ seq: number; at: Date; actor: string; kind: RecordEvent["kind"]; action: string; detail: unknown; prev: string; hash: string }>("select seq, at, actor, kind, action, detail, prev, hash from first_read.events where ws = $1 and ref = $2 order by seq", [ws, ref]);
  return rows.map((r) => ({ ...r, at: r.at.toISOString() }));
}
export async function listDecisions(ws: string, ref?: number): Promise<(DecisionRow & { ref: number })[]> {
  return query("select * from first_read.decisions where ws = $1 and ($2::int is null or ref = $2) order by at", [ws, ref ?? null]);
}
export async function currentGuide(ws: string, q: Q = query): Promise<GuideRow> {
  const [r] = await q<GuideRow>("select version, body, note, author, created_at from first_read.guides where ws = $1 order by version desc limit 1", [ws]);
  if (!r) throw new Error("This desk has no appetite guide.");
  return r;
}
export async function listGuides(ws: string): Promise<GuideRow[]> {
  return query<GuideRow>("select version, body, note, author, created_at from first_read.guides where ws = $1 order by version desc", [ws]);
}
export async function guideAt(ws: string, version: number, q: Q = query): Promise<GuideRow | null> {
  return (await q<GuideRow>("select version, body, note, author, created_at from first_read.guides where ws = $1 and version = $2", [ws, version]))[0] ?? null;
}

/** Add to the record. Locks the submission first, so two people acting at once still get one unbroken chain. */
export async function record(q: Q, ws: string, ref: number, events: Omit<RecordEvent, "seq" | "at">[], at = new Date().toISOString()): Promise<void> {
  await q("select ref from first_read.submissions where ws = $1 and ref = $2 for update", [ws, ref]);
  const [last] = await q<{ seq: number; hash: string }>("select seq, hash from first_read.events where ws = $1 and ref = $2 order by seq desc limit 1", [ws, ref]);
  let seq = last?.seq ?? 0;
  // Through JSON once, so what is hashed is exactly what the database will give back.
  const items = events.map((e) => ({ seq: ++seq, at, ...e, detail: JSON.parse(JSON.stringify(e.detail ?? {})) }));
  for (const e of chain(ref, items, last?.hash ?? GENESIS)) {
    await q("insert into first_read.events (ws, ref, seq, at, actor, kind, action, detail, prev, hash) values ($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9,$10)", [ws, ref, e.seq, e.at, e.actor, e.kind, e.action, JSON.stringify(e.detail), e.prev, e.hash]);
  }
}

export class Stale extends Error {
  constructor() {
    super("Someone else changed this file while you had it open. It has been reloaded; please try again.");
  }
}

export interface Change {
  file?: FileDoc;
  state?: State;
  owner?: string | null;
  prepared_at?: string;
  first_response_at?: string;
  decided_at?: string;
}

/** Save the file and what it implies. Refuses if the file has moved on since it was read. */
export async function save(q: Q, ws: string, ref: number, rev: number, c: Change): Promise<void> {
  const file = c.file;
  const t = file ? totals(file) : null;
  const rows = await q<{ rev: number }>(
    `update first_read.submissions set
       rev = rev + 1,
       file = coalesce($4::jsonb, file),
       lane = case when $4::jsonb is null then lane else $5 end,
       insured = case when $4::jsonb is null then insured else coalesce($6, insured) end,
       start_date = case when $4::jsonb is null then start_date else $7 end,
       insured_value = case when $4::jsonb is null then insured_value else $8 end,
       state = coalesce($9, state),
       owner = case when $10 then $11 else owner end,
       prepared_at = coalesce($12, prepared_at),
       first_response_at = coalesce(first_response_at, $13),
       decided_at = coalesce($14, decided_at)
     where ws = $1 and ref = $2 and rev = $3 returning rev`,
    [ws, ref, rev, file ? JSON.stringify(file) : null, file?.triage?.lane ?? null, file ? str(file, "account.insured_name") : null, file ? str(file, "account.effective_date") : null, t?.insuredValue ?? null, c.state ?? null, c.owner !== undefined, c.owner ?? null, c.prepared_at ?? null, c.first_response_at ?? null, c.decided_at ?? null],
  );
  if (!rows.length) throw new Stale();
}

export { query, tx };
