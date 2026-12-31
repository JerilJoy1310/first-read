import "server-only";
import { randomBytes } from "node:crypto";
import { callAgent, MODELS, type CallAgent } from "./agents/model";
import { insertRows, query, tx, type Q, type Row } from "./db";
import { FIRST_GUIDE } from "./domain/guide";
import { person } from "./domain/people";
import { canonical, chain, sha256, type RecordEvent } from "./domain/record";
import { getSubmission, latestRun, listSteps } from "./db/store";
import { decide, decisionEmail, sendQuestions } from "./desk";
import { score, scoreReply, type ReplyScore, type Score } from "./evaluate";
import { deliver, deliverReply, prepare } from "./pipeline";
import { brokerOf, SAMPLES, sampleEmail, sampleReply, type SampleCase } from "./samples";

/**
 * The sample desk.
 *
 * The desk is prepared once, by the real agents, and kept as a template. Every visitor gets a
 * private copy of it, so nobody sees another visitor's changes and the link behaves the same for
 * everyone. Times are shifted when it is copied, so that "40 minutes ago" is always 40 minutes ago.
 */

/** Raise this when prompts, models or samples change: the desk is then prepared again from scratch. */
export const TEMPLATE_VERSION = 6;
export const TEMPLATE = `template-${TEMPLATE_VERSION}`;
/** Raise this to score the agents again without preparing the desk again. */
const SCORING_VERSION = 9;
const SCORING = `scoring-${SCORING_VERSION}`;
/** The desk the scoring runs on. Its name starts with "template" so that it is never cleaned up as a visitor's. */
const EVALUATION = `template-${SCORING}`;
/** The same for what happens after a broker replies. */
const REPLIES = "replies-2";

/** What Tarnfield's people had already done before the visitor arrived, in minutes after the email came in. */
const SCRIPT: Record<string, { after: number; act: (ws: string, ref: number) => Promise<void> }> = {
  orrin: {
    after: 34,
    act: async (ws, ref) => {
      const s = (await getSubmission(ws, ref))!;
      const owen = person("owen")!;
      await decide(ws, ref, owen, {
        decision: "decline",
        reason: "Both warehouses are built from polyurethane foam-core panels. The guide is clear on these, and the ammonia system and value at Omaha do not make a case for an exception.",
        againstReason: "Agreed with the guide.",
        email: decisionEmail(s.file!, owen, "decline"),
      });
    },
  },
  kessler: {
    after: 21,
    act: async (ws, ref) => {
      const s = (await getSubmission(ws, ref))!;
      if (s.file?.draft) await sendQuestions(ws, ref, person("maya")!, s.file.draft);
    },
  },
};

export interface SetupStatus {
  version: number;
  ready: boolean;
  desk: { ref: number; sample: string; state: string }[];
  scored: number;
  of: number;
  replies: boolean;
}

export async function setupStatus(): Promise<SetupStatus> {
  const [w] = await query<{ ready: boolean }>("select ready from first_read.workspaces where id = $1", [TEMPLATE]);
  const desk = await query<{ ref: number; sample: string; state: string }>("select ref, sample, state from first_read.submissions where ws = $1 order by ref", [TEMPLATE]);
  const [e] = await query<{ results: { scores: Score[] } }>("select results from first_read.evaluations where id = $1", [SCORING]);
  const [r] = await query("select id from first_read.evaluations where id = $1", [REPLIES]);
  return { version: TEMPLATE_VERSION, ready: w?.ready ?? false, desk, scored: e?.results.scores.length ?? 0, of: SAMPLES.length, replies: Boolean(r) };
}

/** Take the job of building, unless someone else has it and has been seen in the last few minutes. */
async function claim(ws: string): Promise<boolean> {
  const made = await query("insert into first_read.workspaces (id, seen_at) values ($1, now()) on conflict do nothing returning id", [ws]);
  if (made.length) return true;
  const got = await query("update first_read.workspaces set seen_at = now() where id = $1 and not ready and seen_at < now() - interval '4 minutes' returning id", [ws]);
  return got.length > 0;
}

/**
 * Prepare the sample desk with the real agents. Does nothing once it is ready, and carries on
 * from where it stopped if it was interrupted, so it is safe to expose without a password.
 */
export async function buildTemplate(call: CallAgent = callAgent, today?: string): Promise<void> {
  if (!(await claim(TEMPLATE))) return;
  await query("insert into first_read.guides (ws, version, body, note, author) values ($1, 1, $2::jsonb, 'Our first draft. Tarnfield''s own written guide would replace it.', 'ruth') on conflict do nothing", [TEMPLATE, JSON.stringify(FIRST_GUIDE)]);
  const anchor = new Date();
  await query("update first_read.workspaces set anchor_at = $2 where id = $1", [TEMPLATE, anchor]);
  await eachOf(SAMPLES.filter((c) => c.group === "desk"), 3, async (c) => {
    await deliverOnce(TEMPLATE, c, anchor);
    await prepareUntilDone(TEMPLATE, c, call, today);
    await query("update first_read.workspaces set seen_at = now() where id = $1", [TEMPLATE]);
  });
  for (const c of SAMPLES) {
    const act = SCRIPT[c.key];
    const s = act && (await getSubmission(TEMPLATE, c.ref));
    if (s && (s.state === "underwriter" || s.state === "assistant")) await act.act(TEMPLATE, c.ref);
  }
  const bad = await query("select ref from first_read.submissions where ws = $1 and state in ('reading', 'failed')", [TEMPLATE]);
  if (!bad.length) await query("update first_read.workspaces set ready = true where id = $1", [TEMPLATE]);
}

async function deliverOnce(ws: string, c: SampleCase, anchor: Date) {
  if (await getSubmission(ws, c.ref)) return;
  await deliver(ws, c.ref, await sampleEmail(c, new Date(anchor.getTime() - c.minutes_ago * 60_000)), brokerOf(c).name);
}

async function prepareUntilDone(ws: string, c: SampleCase, call: CallAgent, today?: string) {
  for (let i = 0; i < 3; i++) {
    const s = await getSubmission(ws, c.ref);
    if (s && s.state !== "reading" && s.state !== "failed") return;
    if (s?.state === "failed") await query("update first_read.submissions set state = 'reading', rev = rev + 1 where ws = $1 and ref = $2", [ws, c.ref]);
    await prepare(ws, c.ref, "new", { call, today });
  }
}

/** Run every labelled sample through the agents and score them against answers fixed beforehand. */
export async function runEvaluation(call: CallAgent = callAgent, today?: string): Promise<void> {
  const [have] = await query("select id from first_read.evaluations where id = $1", [SCORING]);
  if (have || !(await claim(EVALUATION))) return;
  await query("insert into first_read.guides (ws, version, body, author) values ($1, 1, $2::jsonb, 'ruth') on conflict do nothing", [EVALUATION, JSON.stringify(FIRST_GUIDE)]);
  const anchor = new Date();
  // Kessler must be on the desk before its twin from the second broker arrives.
  // The stand-in used in tests only knows the first set.
  const set = SAMPLES.filter((c) => c.group !== "unseen" || call === callAgent);
  const first = set.filter((c) => !c.truth.duplicate), then = set.filter((c) => c.truth.duplicate);
  for (const group of [first, then]) {
    await eachOf(group, 4, async (c) => {
      await deliverOnce(EVALUATION, c, anchor);
      await prepareUntilDone(EVALUATION, c, call, today);
      await query("update first_read.workspaces set seen_at = now() where id = $1", [EVALUATION]);
    });
  }
  const scores: Score[] = [];
  for (const c of set) {
    const r = await finished(EVALUATION, c.ref);
    if (r) scores.push(score(c, r.file, r.run));
  }
  const results = { scoring: SCORING_VERSION, models: MODELS, scores };
  await query("insert into first_read.evaluations (id, at, results) values ($1, now(), $2::jsonb) on conflict do nothing", [SCORING, JSON.stringify(results)]);
}

/** Lets the brokers on a copy of the sample desk reply, and scores what the agents make of it. */
export async function runReplies(call: CallAgent = callAgent, today?: string): Promise<void> {
  const ws = `template-${REPLIES}`;
  const [have] = await query("select id from first_read.evaluations where id = $1", [REPLIES]);
  if (have || !(await claim(ws))) return;
  if (!(await getSubmission(ws, SAMPLES[0].ref))) await copyTemplate(ws);
  const set = SAMPLES.filter((c) => c.reply && c.group === "desk");
  await eachOf(set, 3, async (c) => {
    const s = (await getSubmission(ws, c.ref))!;
    if (s.state === "assistant" && s.file?.draft) await sendQuestions(ws, c.ref, person("maya")!, s.file.draft);
    if (s.state !== "reading") await deliverReply(ws, c.ref, (await sampleReply(c, new Date()))!);
    await prepare(ws, c.ref, "reply", { call, today });
  });
  const scores: ReplyScore[] = [];
  for (const c of set) {
    const r = await finished(ws, c.ref);
    if (r) scores.push(scoreReply(c, r.file, r.run));
  }
  await query("insert into first_read.evaluations (id, at, results) values ($1, now(), $2::jsonb) on conflict do nothing", [REPLIES, JSON.stringify({ scores })]);
}

/** The file a run left behind, with how long it took and what it cost. */
async function finished(ws: string, ref: number) {
  const [s, run] = [await getSubmission(ws, ref), await latestRun(ws, ref)];
  if (!s?.file || !run?.finished_at) return null;
  const steps = await listSteps(ws, ref, run.id);
  return { file: s.file, run: { seconds: Math.round((run.finished_at.getTime() - run.started_at.getTime()) / 1000), cost: steps.reduce((a, x) => a + x.cost, 0) } };
}

export async function latestEvaluation(): Promise<{ at: Date; results: { scoring: number; models: typeof MODELS; scores: Score[] }; replies: ReplyScore[] } | null> {
  const [e] = await query("select at, results from first_read.evaluations where id like 'scoring-%' order by at desc limit 1");
  const [r] = await query<{ results: { scores: ReplyScore[] } }>("select results from first_read.evaluations where id = $1", [REPLIES]);
  return e ? ({ ...e, replies: r?.results.scores ?? [] } as never) : null;
}

async function eachOf<T>(items: T[], width: number, fn: (x: T) => Promise<void>) {
  const queue = [...items];
  await Promise.all(Array.from({ length: width }, async () => {
    for (let x = queue.shift(); x; x = queue.shift()) await fn(x);
  }));
}

// ---------------------------------------------------------------------------------------- Copies

export async function createWorkspace(): Promise<string> {
  const id = randomBytes(9).toString("base64url");
  await copyTemplate(id);
  return id;
}

/** Give a visitor a fresh desk under the same id. */
export async function resetWorkspace(id: string): Promise<void> {
  if (id.startsWith("template")) return;
  await query("select first_read.purge_workspaces($1)", [id]);
  await copyTemplate(id);
}

const ISO_TIME = /\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|\+00:00)/g;

/**
 * Copies the template, moving every time so the desk looks as if it had just been worked on.
 * Because times are part of what the record seals, each copy's record is sealed afresh.
 */
async function copyTemplate(ws: string): Promise<void> {
  const now = Date.now();
  const all = async (table: string) => (await query<{ r: Row }>(`select to_jsonb(t) as r from first_read.${table} t where ws = $1`, [TEMPLATE])).map((x) => x.r);
  const [guides, subs, messages, documents, runs, steps, decisions, events, policy] = await Promise.all(["guides", "submissions", "messages", "documents", "runs", "steps", "decisions", "events", "policy_records"].map(all));

  const out: Record<string, Row[]> = { guides, submissions: [], messages: [], documents: [], runs: [], steps: [], decisions: [], events: [], policy_records: [] };
  for (const s of subs) {
    const ref = s.ref as number;
    const own = (rows: Row[]) => rows.filter((r) => r.ref === ref);
    const c = SAMPLES.find((x) => x.key === s.sample);
    const received = now - (c?.minutes_ago ?? 60) * 60_000;
    const oldReceived = Date.parse(s.received_at as string);
    const run = own(runs).sort((a, b) => String(a.started_at).localeCompare(String(b.started_at)))[0];
    const runStart = run ? Date.parse(run.started_at as string) : oldReceived;
    const runEnd = run?.finished_at ? Date.parse(run.finished_at as string) : runStart;
    const person = received + (SCRIPT[c?.key ?? ""]?.after ?? 0) * 60_000;
    // The email keeps its age, the agents start seconds later, and people act when the script says.
    const move = (iso: string) => {
      const t = Date.parse(iso);
      const to = t <= oldReceived + 60_000 && t < runStart ? received + (t - oldReceived) : t <= runEnd + 2_000 ? received + 9_000 + (t - runStart) : person;
      return new Date(to).toISOString();
    };
    const shift = <T,>(rows: T): T => JSON.parse(JSON.stringify(rows).replace(ISO_TIME, move)) as T;

    out.submissions.push(...shift([s]));
    out.messages.push(...shift(own(messages)));
    out.documents.push(...shift(own(documents)));
    out.runs.push(...shift(own(runs)));
    out.steps.push(...shift(own(steps)));
    out.policy_records.push(...shift(own(policy)));
    const newHash = new Map<string, string>();
    for (const d of shift(own(decisions))) {
      const hash = sha256(canonical(d.snapshot));
      newHash.set(d.snapshot_sha256 as string, hash);
      out.decisions.push({ ...d, snapshot_sha256: hash });
    }
    let text = JSON.stringify(shift(own(events)));
    for (const [a, b] of newHash) text = text.replaceAll(a, b);
    const list = (JSON.parse(text) as (RecordEvent & Row)[]).sort((a, b) => a.seq - b.seq).map((e) => ({ seq: e.seq, at: new Date(e.at).toISOString(), actor: e.actor, kind: e.kind, action: e.action, detail: e.detail }));
    out.events.push(...chain(ref, list).map((e) => ({ ...e, ref })));
  }

  await tx(async (q: Q) => {
    await q("insert into first_read.workspaces (id, ready) values ($1, true) on conflict (id) do update set seen_at = now()", [ws]);
    for (const [table, rows] of Object.entries(out)) if (rows.length) await insertRows(q, table, rows.map((r) => ({ ...r, ws })));
  });
}

/** Is this desk still there? Also notes that it is in use, at most once an hour, so that it is not cleaned up. */
export async function workspaceExists(id: string): Promise<boolean> {
  const [w] = await query<{ stale: boolean }>("select seen_at < now() - interval '1 hour' as stale from first_read.workspaces where id = $1 and ready", [id]);
  if (w?.stale) await query("update first_read.workspaces set seen_at = now() where id = $1", [id]);
  return Boolean(w);
}

/** The next free submission number in a workspace. */
export async function nextRef(ws: string): Promise<number> {
  const [r] = await query<{ n: number | null }>("select max(ref) as n from first_read.submissions where ws = $1", [ws]);
  return Math.max(48217, r?.n ?? 0) + 1;
}
