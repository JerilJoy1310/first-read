import "server-only";
import { randomUUID } from "node:crypto";
import { applyGuide } from "./agents/assemble";
import { outstanding } from "./agents/email";
import { goesAgainst, mayDecide, referTo } from "./domain/authority";
import { fieldsOf, factId, FIELDS } from "./domain/fields";
import { correct, indexes, locationName, str } from "./domain/file";
import { clause, type Guide } from "./domain/guide";
import { longDate, show } from "./domain/format";
import { atLevel, personName } from "./domain/people";
import { canonical, sha256, type RecordEvent } from "./domain/record";
import type { Decision, Fact, FileDoc, Person, State } from "./domain/types";
import { currentGuide, getSubmission, guideAt, listDocs, listSteps, query, record, save, tx, type Submission } from "./db/store";
import type { Q } from "./db";

/** What people do to a submission. Every change here also writes to the record, in the same transaction. */

export class NotAllowed extends Error {}

const today = () => new Date().toISOString().slice(0, 10);
const nowIso = () => new Date().toISOString();

async function open(ws: string, ref: number, q: Q): Promise<Submission & { file: FileDoc }> {
  const s = await getSubmission(ws, ref, q);
  if (!s) throw new NotAllowed("This submission does not exist.");
  if (s.state === "reading") throw new NotAllowed("The agents are still reading this file. Give them a moment.");
  if (!s.file) throw new NotAllowed("This file has not been prepared yet.");
  return s as Submission & { file: FileDoc };
}
const needRole = (p: Person, roles: Person["role"][], what: string) => {
  if (!roles.includes(p.role)) throw new NotAllowed(`${p.title}s cannot ${what}.`);
};
const WORKERS: Person["role"][] = ["assistant", "underwriter", "cuo"];

type Ev = Omit<RecordEvent, "seq" | "at">;

/** Change the file, run the guide over it again, save and record, or do none of it. */
async function change(ws: string, ref: number, fn: (s: Submission & { file: FileDoc }, guide: Guide) => { file: FileDoc; events: Ev[]; state?: State; owner?: string | null; firstResponse?: boolean }): Promise<void> {
  await tx(async (q) => {
    const s = await open(ws, ref, q);
    if (s.state === "decided") throw new NotAllowed("This submission has been decided. The record is closed.");
    const g = await currentGuide(ws, q);
    const r = fn(s, g.body);
    const file = r.file.kind === "submission" ? { ...applyGuide(r.file, g.body, today()), guideVersion: g.version } : r.file;
    await save(q, ws, ref, s.rev, { file, state: r.state, owner: r.owner, first_response_at: r.firstResponse ? nowIso() : undefined });
    await record(q, ws, ref, r.events);
  });
}

const RELATED: Record<string, string> = { "account.total_value_stated": "conflict.total_value", "account.locations_count": "conflict.locations_count" };

/** A person confirms what the agent read, corrects it, or fills a gap. */
export async function setFact(ws: string, ref: number, p: Person, id: string, raw: string, note?: string): Promise<void> {
  needRole(p, WORKERS, "change facts");
  await change(ws, ref, ({ file }) => {
    const [group, a, b] = id.split(".");
    const def = FIELDS.find((f) => f.group === group && f.key === (b ?? a));
    if (!def) throw new NotAllowed("Unknown field.");
    const old = file.facts.find((f) => f.id === id) ?? ({ id, group: def.group, index: b ? Number(a) : null, key: def.key, value: null, source: null, trust: "person" } satisfies Fact);
    const at = nowIso();
    let next: Fact;
    try {
      next = correct(old, raw, p.id, at, note);
    } catch (e) {
      throw new NotAllowed(e instanceof Error ? e.message : "That value does not fit this field.");
    }
    const facts = file.facts.some((f) => f.id === id) ? file.facts.map((f) => (f.id === id ? next : f)) : [...file.facts, next];
    const settles = [`conflict.${id}`, RELATED[id]].filter(Boolean);
    const findings = file.findings.map((f) => (settles.includes(f.id) && f.state !== "settled" ? { ...f, state: "settled" as const, settled: { by: p.id, at, note: `${show(def, next.value)} is right.` } } : f));
    const where = old.index !== null ? ` for ${locationName(file, old.index)}` : "";
    return {
      file: { ...file, facts, findings },
      events: [{ actor: p.id, kind: "person", action: `${next.person!.action} ${def.label.toLowerCase()}${where}`, detail: { field: id, now: show(def, next.value), ...(next.person!.action === "corrected" ? { was: show(def, old.value) } : {}), ...(note ? { note } : {}) } }],
    };
  });
}

export async function settle(ws: string, ref: number, p: Person, findingId: string, note: string): Promise<void> {
  needRole(p, WORKERS, "settle findings");
  if (note.trim().length < 5) throw new NotAllowed("Say in a few words how this was settled.");
  await change(ws, ref, ({ file }) => {
    const f = file.findings.find((x) => x.id === findingId);
    if (!f) throw new NotAllowed("That finding is no longer on the file.");
    return {
      file: { ...file, findings: file.findings.map((x) => (x.id === findingId ? { ...x, state: "settled" as const, settled: { by: p.id, at: nowIso(), note: note.trim() } } : x)) },
      events: [{ actor: p.id, kind: "person", action: `settled "${f.title}"`, detail: { finding: findingId, note: note.trim() } }],
    };
  });
}

export async function waive(ws: string, ref: number, p: Person, missingId: string, note: string): Promise<void> {
  needRole(p, WORKERS, "go ahead without required information");
  if (note.trim().length < 5) throw new NotAllowed("Say in a few words why this is not needed.");
  await change(ws, ref, ({ file }) => {
    const m = file.missing.find((x) => x.id === missingId);
    if (!m) throw new NotAllowed("That item is no longer missing.");
    return {
      file: { ...file, missing: file.missing.map((x) => (x.id === missingId ? { ...x, state: "waived" as const } : x)) },
      events: [{ actor: p.id, kind: "person", action: `went ahead without ${m.label.toLowerCase()}`, detail: { item: missingId, note: note.trim() } }],
    };
  });
}

/** Send the questions. The agent drafted; the person sends, and the record says whether they changed it. */
export async function sendQuestions(ws: string, ref: number, p: Person, m: { subject: string; body: string }): Promise<void> {
  needRole(p, WORKERS, "write to brokers");
  if (m.body.trim().length < 20) throw new NotAllowed("The email is empty.");
  await tx(async (q) => {
    const s = await open(ws, ref, q);
    const { file } = s;
    if (s.state === "decided") throw new NotAllowed("This submission has been decided.");
    const items = outstanding(file).map((i) => i.id);
    await addOutgoing(q, s, p, "question", m);
    const edited = file.draft ? file.draft.body.trim() !== m.body.trim() || file.draft.subject !== m.subject : true;
    const next: FileDoc = {
      ...file,
      missing: file.missing.map((x) => (items.includes(x.id) ? { ...x, state: "asked" as const } : x)),
      findings: file.findings.map((x) => (items.includes(x.id) ? { ...x, state: "asked" as const } : x)),
      draft: null,
    };
    await save(q, ws, ref, s.rev, { file: next, state: "broker", owner: "maya", first_response_at: nowIso() });
    await record(q, ws, ref, [{ actor: p.id, kind: "person", action: "asked the broker", detail: { questions: items.length, items, changed_the_draft: edited } }]);
  });
}

async function addOutgoing(q: Q, s: Submission & { file: FileDoc }, p: Person, kind: string, m: { subject: string; body: string }) {
  const [{ n }] = await q<{ n: number }>("select count(*)::int as n from first_read.messages where ws = $1 and ref = $2", [s.ws, s.ref]);
  await q("insert into first_read.messages (ws, ref, id, direction, kind, from_name, from_email, to_email, subject, body, at, by_person) values ($1,$2,$3,'out',$4,$5,$6,$7,$8,$9,now(),$10)", [s.ws, s.ref, `m${n + 1}`, kind, p.name, `${p.name.toLowerCase().replace(/\s+/g, ".")}@tarnfield.example`, s.file.broker.email, m.subject, m.body, p.id]);
}

/** The assistant has done their part. The file goes on to an underwriter who may quote this much. */
export async function passOn(ws: string, ref: number, p: Person): Promise<void> {
  needRole(p, WORKERS, "pass files on");
  await tx(async (q) => {
    const s = await open(ws, ref, q);
    if (!s.file.triage) throw new NotAllowed("There is nothing to pass on.");
    if (s.file.findings.some((f) => f.kind === "duplicate" && f.state !== "settled")) throw new NotAllowed("Settle which broker this business belongs to first.");
    const level = s.file.triage.lane === "no" ? 1 : s.file.triage.level;
    const to = atLevel(level);
    await save(q, ws, ref, s.rev, { state: "underwriter", owner: to.id });
    await record(q, ws, ref, [{ actor: p.id, kind: "person", action: `passed the file to ${to.name}`, detail: { to: to.id, still_missing: s.file.missing.filter((m) => m.state === "open" || m.state === "asked").map((m) => m.label) } }]);
  });
}

/** Only the fields the policy system knows, under its own names. */
export function policyFields(file: FileDoc): Record<string, string | number | boolean> {
  const out: Record<string, string | number | boolean> = {};
  for (const f of fieldsOf("account")) {
    const v = file.facts.find((x) => x.id === factId("account", null, f.key))?.value;
    if (f.policyField && v !== null && v !== undefined) out[f.policyField] = v;
  }
  for (const i of indexes(file, "location")) {
    for (const f of fieldsOf("location")) {
      const v = file.facts.find((x) => x.id === factId("location", i, f.key))?.value;
      if (f.policyField && v !== null && v !== undefined) out[`${f.policyField}_${String(i).padStart(2, "0")}`] = v;
    }
  }
  if (file.business) out.CLASS_CD = file.business.classCode.toUpperCase();
  return out;
}

/** Tarnfield's policy system can create records and read them, not change them. So each submission gets one, once it is decided. */
async function createPolicyRecord(q: Q, s: Submission & { file: FileDoc }, status: string, by: string) {
  await q("insert into first_read.policy_records (ws, ref, id, fields, status, created_by, created_at, updated_at) values ($1,$2,$3,$4::jsonb,$5,$6,now(),now())", [s.ws, s.ref, `PS-${790000 + (s.ref % 10000)}`, JSON.stringify(policyFields(s.file)), status, by]);
}

export interface DecisionInput {
  decision: Decision;
  reason: string;
  /** Needed when the person decides differently from the recommendation. */
  againstReason?: string;
  email?: { subject: string; body: string } | null;
}

/** The only way a submission is ever quoted, declined or referred: a named person, with authority, giving a reason. */
export async function decide(ws: string, ref: number, p: Person, input: DecisionInput): Promise<void> {
  const reason = input.reason.trim();
  if (reason.length < 10) throw new NotAllowed("Give your reason in a sentence. It goes on the record.");
  if (input.decision !== "refer" && input.email?.body.includes(BLANK)) throw new NotAllowed(`Replace ${BLANK} in the email, or choose not to send one.`);
  await tx(async (q) => {
    const s = await open(ws, ref, q);
    const { file } = s;
    if (s.state === "decided") throw new NotAllowed("This submission has already been decided.");
    if (file.kind !== "submission" || !file.triage) throw new NotAllowed("There is nothing to decide here.");
    const guide = await currentGuide(ws, q);
    const may = mayDecide(p, file, guide.body)[input.decision];
    if (!may.ok) throw new NotAllowed(may.why ?? "You cannot make this decision.");
    const against = goesAgainst(file, p, input.decision);
    if (against && (input.againstReason?.trim().length ?? 0) < 10) throw new NotAllowed("You are deciding differently from the recommendation. Say what it missed.");

    const [docs, steps, used] = [await listDocs(ws, ref, q), await listSteps(ws, ref, undefined, q), (await guideAt(ws, file.guideVersion, q)) ?? guide];
    const [signed] = await q<{ release: number; by_person: string; at: Date }>("select release, by_person, at from first_read.approvals where ws = $1 and action = 'approved' order by n desc limit 1", [ws]);
    const at = nowIso();
    const snapshot = JSON.parse(JSON.stringify({
      submission: { ref, broker: s.broker, subject: s.subject, received_at: s.received_at },
      documents: docs.map((d) => ({ name: d.name, kind: d.kind, sha256: d.sha256, bytes: d.size })),
      guide: { version: used.version, rules: used.body.rules.filter((r) => r.on).map((r) => ({ id: r.id, title: r.title, clause: clause(r), outcome: r.outcome })), authority: used.body.authority },
      agents: [...new Map(steps.filter((x) => x.model && x.state === "done").map((x) => [`${x.agent}|${x.model}`, { agent: x.agent, model: x.model }])).values()],
      ...(signed ? { agents_approved: { release: signed.release, by: signed.by_person, at: signed.at } } : {}),
      file,
      decision: { decision: input.decision, by: p.id, name: p.name, title: p.title, level: p.level, reason, against_recommendation: against, against_reason: against ? input.againstReason!.trim() : null, at },
    }));
    const hash = sha256(canonical(snapshot));
    await q("insert into first_read.decisions (ws, ref, id, decision, by_person, level, reason, against, against_reason, snapshot, snapshot_sha256, at) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb,$11,$12)", [ws, ref, randomUUID().slice(0, 8), input.decision, p.id, p.level, reason, against, against ? input.againstReason!.trim() : null, JSON.stringify(snapshot), hash, at]);

    const events: Ev[] = [{ actor: p.id, kind: "person", action: WORD[input.decision], detail: { reason, recommendation: file.recommendation?.decision ?? null, leaning: file.recommendation?.leaning ?? null, against_recommendation: against, ...(against ? { why_differently: input.againstReason!.trim() } : {}), authority: p.title, guide_version: file.guideVersion, snapshot_sha256: hash } }];
    if (input.decision === "refer") {
      const to = referTo(p, file.triage);
      events[0].detail = { ...(events[0].detail as object), to: to.id };
      await save(q, ws, ref, s.rev, { state: "underwriter", owner: to.id });
    } else {
      if (input.email && input.email.body.trim()) {
        await addOutgoing(q, s, p, input.decision, input.email);
        events.push({ actor: p.id, kind: "person", action: "told the broker", detail: { subject: input.email.subject } });
      }
      await createPolicyRecord(q, s, input.decision === "quote" ? "Ready to rate" : "Declined", p.id);
      await save(q, ws, ref, s.rev, { state: "decided", owner: p.id, decided_at: at, first_response_at: at });
    }
    await record(q, ws, ref, events, at);
  });
}

/** Left in the draft when code has no reason it can fairly give a broker. The email cannot go out with it. */
const BLANK = "[Reason for the broker]";

const WORD: Record<Decision, string> = { quote: "decided to quote", decline: "declined", refer: "referred it" };

/** "Ridgeway Foods, Inc." already ends in a full stop. */
const stop = (name: string) => (name.endsWith(".") ? name : `${name}.`);

/** A first draft of the note to the broker, in the underwriter's name. Written by code from the facts, not by an agent. */
export function decisionEmail(file: FileDoc, p: Person, d: Decision): { subject: string; body: string } | null {
  if (d === "refer") return null;
  const insured = str(file, "account.insured_name") ?? "your client";
  const first = file.broker.contact.split(" ")[0] || "there";
  const start = str(file, "account.effective_date");
  const sign = `Kind regards,\n${p.name}\n${p.title}, Tarnfield Commercial Insurance`;
  if (d === "quote") {
    return { subject: `${insured}: we would like to quote`, body: `Hi ${first},\n\nThank you for sending us ${stop(insured)} We would like to quote for this one, and I am working on terms now. I will send them to you as soon as they are ready.\n\nIf anything changes${start ? ` before ${longDate(start)}` : ""}, or you hear that the client has a deadline, let me know and I will plan around it.\n\n${sign}` };
  }
  const why = file.checks.filter((c) => c.status === "hit" && c.outcome === "decline");
  const reasons = why.map((c) => brokerWords(c.rule, c.found)).filter(Boolean);
  return {
    subject: `${insured}: not one for us`,
    body: `Hi ${first},\n\nThank you for sending us ${stop(insured)} We are not able to offer terms on this one.${reasons.length ? ` ${reasons.join(" ")}` : ` ${BLANK}`}\n\nI wanted to tell you early, so that you have time to place it elsewhere${start ? ` before ${longDate(start)}` : ""}.\n\n${sign}`,
  };
}

/** What we can fairly tell a broker about a decline: the fact about the business, not our internal rule. */
function brokerWords(rule: string, found: string): string {
  switch (rule) {
    case "P3":
      return "The buildings have foam-core insulated panels, which we do not insure.";
    case "C3":
      return "There have been two or more fires in the last five years, and that is more than we can take on.";
    case "A2":
      return "We do not write in one of the states where the business has a location.";
    case "A3":
      return "The total value is more than we can insure for one business.";
    case "A1":
      return "This is not a type of business we insure.";
    default:
      return found;
  }
}

/** An email that is not a submission: a person agrees and it leaves the desk. */
export async function closeOther(ws: string, ref: number, p: Person): Promise<void> {
  needRole(p, WORKERS, "close emails");
  await tx(async (q) => {
    const s = await open(ws, ref, q);
    if (s.state !== "not_submission") throw new NotAllowed("This is a submission.");
    await save(q, ws, ref, s.rev, { owner: p.id, decided_at: nowIso() });
    await record(q, ws, ref, [{ actor: p.id, kind: "person", action: "moved the email off the desk", detail: { advice: s.file.otherAdvice ?? null } }]);
  });
}

/** Put a file whose run failed back to "reading". Returns whether it was a reply that failed. */
export async function reopen(ws: string, ref: number): Promise<boolean> {
  const got = await query<{ file: FileDoc | null }>("update first_read.submissions set state = 'reading', rev = rev + 1 where ws = $1 and ref = $2 and state = 'failed' returning file", [ws, ref]);
  if (!got.length) throw new NotAllowed("This file is not waiting to be tried again.");
  return got[0].file !== null;
}

/** Take a file from someone else's list onto your own. */
export async function take(ws: string, ref: number, p: Person): Promise<void> {
  if (p.level === 0) throw new NotAllowed("Only an underwriter can take a file.");
  await tx(async (q) => {
    const s = await open(ws, ref, q);
    if (s.state !== "underwriter") throw new NotAllowed("This file is not waiting for an underwriter.");
    await save(q, ws, ref, s.rev, { owner: p.id });
    await record(q, ws, ref, [{ actor: p.id, kind: "person", action: "took the file", detail: { from: personName(s.owner) } }]);
  });
}
