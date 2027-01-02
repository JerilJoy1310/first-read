import "server-only";
import { randomUUID } from "node:crypto";
import { agentsHeld } from "./approval";
import { lookAgainAgent } from "./agents/again";
import { applyGuide, carryOver, gatherFacts, ownSystems, sameName } from "./agents/assemble";
import { appetiteAgent } from "./agents/appetite";
import { briefAgent } from "./agents/brief";
import { crossCheckAgent } from "./agents/crosscheck";
import { emailAgent, outstanding } from "./agents/email";
import { intakeAgent, type Intake, type OpenSubmission } from "./agents/intake";
import { callAgent, type CallAgent } from "./agents/model";
import { readerAgent } from "./agents/reader";
import { replyAgent } from "./agents/reply";
import { mediaTypeOf, readDocument } from "./documents/parse";
import { locate, refusedRenewal, type DocText } from "./domain/evidence";
import { field } from "./domain/fields";
import { str, totals } from "./domain/file";
import type { Guide } from "./domain/guide";
import { KIND_NAME, toCheck, type DocKind, type Reading } from "./domain/merge";
import { list, longDate, plural, tidy } from "./domain/format";
import { personName } from "./domain/people";
import { sha256, type RecordEvent } from "./domain/record";
import { findMissing } from "./domain/rules";
import type { Fact, FileDoc, Finding, State } from "./domain/types";
import { currentGuide, getBlob, getSubmission, latestRun, listDocs, listMessages, listSteps, query, record, save, tx, type Doc, type Run, type Submission } from "./db/store";

export interface Incoming {
  sample?: string | null;
  fromName: string;
  fromEmail: string;
  subject: string;
  body: string;
  files: { name: string; mediaType?: string; data: Uint8Array }[];
  at?: Date;
}

const EMAIL_TYPE = "text/plain";

/** An email arrives. It is stored whole before anything tries to understand it. */
export async function deliver(ws: string, ref: number, m: Incoming, broker: string): Promise<void> {
  const at = m.at ?? new Date();
  await tx(async (q) => {
    await q("insert into first_read.submissions (ws, ref, sample, state, broker, subject, received_at) values ($1,$2,$3,'reading',$4,$5,$6)", [ws, ref, m.sample ?? null, broker, m.subject, at]);
    await storeMessage(q, ws, ref, "m1", "submission", m, at);
    await record(q, ws, ref, [{ actor: m.fromName, kind: "broker", action: "sent this email", detail: { from: m.fromEmail, subject: m.subject, documents: fingerprints(m) } }], at.toISOString());
  });
}

/** The broker's answer to our questions. */
export async function deliverReply(ws: string, ref: number, m: Incoming): Promise<void> {
  const at = m.at ?? new Date();
  await tx(async (q) => {
    const s = await getSubmission(ws, ref, q);
    if (!s) throw new Error("No such submission");
    const [{ n }] = await q<{ n: number }>("select count(*)::int as n from first_read.messages where ws = $1 and ref = $2", [ws, ref]);
    await storeMessage(q, ws, ref, `m${n + 1}`, "reply", m, at);
    await save(q, ws, ref, s.rev, { state: "reading" });
    await record(q, ws, ref, [{ actor: m.fromName, kind: "broker", action: "replied", detail: { from: m.fromEmail, subject: m.subject, documents: fingerprints(m) } }], at.toISOString());
  });
}

const bytes = (s: string) => new TextEncoder().encode(s);
const fingerprints = (m: Incoming) => [{ name: "Email", sha256: sha256(bytes(m.body)) }, ...m.files.map((f) => ({ name: f.name, sha256: sha256(f.data) }))];

async function storeMessage(q: typeof query, ws: string, ref: number, id: string, kind: string, m: Incoming, at: Date) {
  await q("insert into first_read.messages (ws, ref, id, direction, kind, from_name, from_email, to_email, subject, body, at) values ($1,$2,$3,'in',$4,$5,$6,$7,$8,$9,$10)", [ws, ref, id, kind, m.fromName, m.fromEmail, "submissions@tarnfield.example", m.subject, m.body, at]);
  const [{ n }] = await q<{ n: number }>("select count(*)::int as n from first_read.documents where ws = $1 and ref = $2 and id like 'd%'", [ws, ref]);
  const items = [{ id, name: kind === "reply" ? `Reply from ${m.fromName}` : `Email from ${m.fromName}`, mediaType: EMAIL_TYPE, data: bytes(m.body), kind: (kind === "reply" ? "reply" : "email") as DocKind }, ...m.files.map((f, i) => ({ id: `d${n + i + 1}`, name: f.name, mediaType: mediaTypeOf(f.name, f.mediaType) ?? "application/octet-stream", data: f.data, kind: "other" as DocKind }))];
  for (const [i, d] of items.entries()) {
    const sha = sha256(d.data);
    await q("insert into first_read.blobs (sha256, media_type, data) values ($1,$2,$3) on conflict do nothing", [sha, d.mediaType, Buffer.from(d.data)]);
    await q("insert into first_read.documents (ws, ref, id, message_id, name, media_type, kind, sha256, size, added_at) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)", [ws, ref, d.id, id, d.name, d.mediaType, d.kind, sha, d.data.length, new Date(at.getTime() + i)]);
  }
}

// ---------------------------------------------------------------------------------------- Runs

export type Trigger = "new" | "reply" | "update";
/** A run that has not shown a sign of life for this long is taken to have died, and is picked up again. */
export const STALE_MS = 150_000;

/** What to pick up again when a run has gone quiet or never began. Nothing while the agents are stopped. */
export async function toResume(ws: string, sub: Submission, run: Run | null, now = Date.now()): Promise<Trigger | null> {
  const quiet = run?.state === "running" && now - run.beat_at.getTime() > STALE_MS;
  const never = sub.state === "reading" && run?.state !== "running" && now - sub.received_at.getTime() > 20_000;
  if (!(quiet || never) || (await agentsHeld(ws))) return null;
  return quiet ? (run.trigger as Trigger) : sub.file ? "reply" : "new";
}

interface Ctx {
  ws: string;
  ref: number;
  run: Run;
  call: CallAgent;
  done: Map<string, unknown>;
  seq: number;
}
interface StepOut<T> {
  output: T;
  note: string;
  model?: string;
  tokensIn?: number;
  tokensOut?: number;
  cost?: number;
}

/**
 * One unit of work, saved when it finishes. If the run is interrupted and started again,
 * finished steps are read back instead of being paid for twice.
 */
async function step<T>(c: Ctx, key: string, agent: string, title: string, fn: () => Promise<StepOut<T>>): Promise<T> {
  if (c.done.has(key)) return c.done.get(key) as T;
  const seq = ++c.seq;
  const id = [c.ws, c.ref, c.run.id, key];
  await query(
    `insert into first_read.steps (ws, ref, run_id, key, seq, agent, title, state, started_at) values ($1,$2,$3,$4,$5,$6,$7,'running',now())
     on conflict (ws, ref, run_id, key) do update set state = 'running', started_at = now(), note = ''`,
    [...id, seq, agent, title],
  );
  await beat(c);
  try {
    const r = await fn();
    await query("update first_read.steps set state = 'done', finished_at = now(), note = $5, model = $6, tokens_in = $7, tokens_out = $8, cost = $9, output = $10::jsonb where ws = $1 and ref = $2 and run_id = $3 and key = $4", [...id, r.note, r.model ?? null, r.tokensIn ?? 0, r.tokensOut ?? 0, r.cost ?? 0, JSON.stringify(r.output ?? null)]);
    await beat(c);
    return r.output;
  } catch (e) {
    const why = e instanceof Error ? e.message : String(e);
    console.error(`[agents] ${c.ref} ${key} failed: ${why}`);
    await query("update first_read.steps set state = 'failed', finished_at = now(), note = $5 where ws = $1 and ref = $2 and run_id = $3 and key = $4", [...id, why.slice(0, 300)]);
    throw e;
  }
}
/** The same record found twice is one match. */
const union = (...found: Intake["same_business"][]) => [...new Map(found.flat().map((m) => [`${m.source}${m.id.replace(/\D/g, "")}`, m])).values()];
const beat = (c: Ctx) => query("update first_read.runs set beat_at = now() where ws = $1 and ref = $2 and id = $3", [c.ws, c.ref, c.run.id]);

/** An agent that fails should cost its own contribution, not the whole file. */
async function optional<T>(p: Promise<T>): Promise<T | null> {
  try {
    return await p;
  } catch {
    return null;
  }
}

/** Start a run, or pick up one that died. Returns null when another instance is already on it. */
async function openRun(ws: string, ref: number, trigger: Trigger, guideVersion: number): Promise<Run | null> {
  const last = await latestRun(ws, ref);
  if (last?.state === "running") {
    if (Date.now() - last.beat_at.getTime() < STALE_MS) return null;
    const got = await query<Run>("update first_read.runs set beat_at = now() where ws = $1 and ref = $2 and id = $3 and beat_at = $4 returning *", [ws, ref, last.id, last.beat_at]);
    return got[0] ?? null;
  }
  const got = await query<Run>("insert into first_read.runs (ws, ref, id, trigger, state, guide_version, started_at, beat_at) values ($1,$2,$3,$4,'running',$5,now(),now()) returning *", [ws, ref, randomUUID().slice(0, 8), trigger, guideVersion]);
  return got[0];
}

/** Put the agents to work on a submission. Safe to call twice; the second call finds nothing to do. */
export async function prepare(ws: string, ref: number, trigger: Trigger, opts: { call?: CallAgent; today?: string } = {}): Promise<void> {
  const guide = await currentGuide(ws);
  const run = await openRun(ws, ref, trigger, guide.version);
  if (!run) return;
  const steps = await listSteps(ws, ref, run.id);
  const c: Ctx = { ws, ref, run, call: opts.call ?? callAgent, done: new Map(steps.filter((s) => s.state === "done").map((s) => [s.key, s.output])), seq: steps.length };
  const today = opts.today ?? new Date().toISOString().slice(0, 10);
  try {
    if (run.trigger === "update") await updateRun(c, guide.body, today);
    else await readRun(c, guide.body, guide.version, today);
    await query("update first_read.runs set state = 'done', finished_at = now() where ws = $1 and ref = $2 and id = $3", [ws, ref, run.id]);
  } catch (e) {
    const why = e instanceof Error ? e.message : String(e);
    console.error(`[agents] run ${run.id} on ${ref} failed: ${why}`);
    await query("update first_read.runs set state = 'failed', finished_at = now(), error = $4 where ws = $1 and ref = $2 and id = $3", [ws, ref, run.id, why.slice(0, 500)]);
    if (run.trigger !== "update") await query("update first_read.submissions set state = 'failed', rev = rev + 1 where ws = $1 and ref = $2 and state = 'reading'", [ws, ref]);
  }
}

async function readRun(c: Ctx, guide: Guide, version: number, today: string) {
  const { ws, ref, call } = c;
  const s = (await getSubmission(ws, ref))!;
  const messages = await listMessages(ws, ref);
  const isReply = c.run.trigger === "reply";
  const latest = messages.filter((m) => m.direction === "in").at(-1)!;
  const first = messages[0];
  const before = isReply ? s.file : null;
  const events: Omit<RecordEvent, "seq" | "at">[] = [];

  // 1. Open every attachment that has not been opened yet.
  const texts = await step(c, "open", "code", "Open the attachments", async () => {
    const docs = await listDocs(ws, ref);
    const out: Record<string, DocText> = {};
    const failed: string[] = [];
    for (const d of docs) {
      if (d.content) {
        out[d.id] = d.content;
        continue;
      }
      try {
        const blob = (await getBlob(ws, ref, d.id))!;
        out[d.id] = await readDocument(d.id, d.name, d.media_type, blob.data);
        await query("update first_read.documents set content = $4::jsonb where ws = $1 and ref = $2 and id = $3", [ws, ref, d.id, JSON.stringify(out[d.id])]);
      } catch (e) {
        failed.push(d.name);
        console.error(`[agents] could not open ${d.name}: ${e instanceof Error ? e.message : e}`);
      }
    }
    const opened = docs.filter((d) => d.message_id === latest.id && d.id.startsWith("d"));
    const scans = opened.filter((d) => out[d.id]?.pages.every((p) => p.scanned)).length;
    return { output: out, note: `${opened.length ? plural(opened.length, "attachment") : "No attachments"}${scans ? `, ${scans === 1 ? "one is a scan" : `${scans} are scans`}` : ""}${failed.length ? `. Could not open ${list(failed)}` : ""}` };
  });
  const docs = await listDocs(ws, ref);
  const fresh = docs.filter((d) => d.message_id === latest.id);
  const attachments = fresh.filter((d) => d.id.startsWith("d") && texts[d.id]);

  // 2. Intake: what is this, what is attached, do we know this business?
  let intake: Intake | null = null;
  let open: OpenSubmission[] = [];
  if (!isReply) {
    open = await query<OpenSubmission>("select ref, coalesce(insured, subject) as insured, broker, subject from first_read.submissions where ws = $1 and ref <> $2 and state not in ('decided', 'not_submission') order by received_at desc", [ws, ref]);
    intake = await optional(
      step(c, "intake", "intake", "Sort the email and look for the business in our systems", async () => {
        const r = await intakeAgent(call, { email: { from: first.from_name, fromEmail: first.from_email, subject: first.subject, body: first.body }, docs: attachments.map((d) => texts[d.id]), open });
        const o = r.output;
        o.summary = tidy(o.summary);
        o.same_business = union(sameName(o.insured_name, open), o.same_business);
        return { ...r, note: o.kind === "other" ? (o.other_advice ?? "Not a submission") : `${(o.insured_name ?? "Business not named").replace(/\.$/, "")}. ${o.documents.length ? `Sorted ${plural(o.documents.length, "document")}. ` : ""}${o.same_business.length ? `Found ${plural(o.same_business.length, "match", "matches")} in our systems` : "Not seen before"}` };
      }),
    );
    if (intake?.kind === "other") {
      const file = emptyFile(intake.summary, { name: s.broker, contact: first.from_name, email: first.from_email, standing: "", known: true }, version, intake.other_advice ?? undefined);
      await finish(c, s.rev, file, "not_submission", null, [{ actor: "intake agent", kind: "agent", action: "found this is not a submission", detail: { model: modelOf(await listSteps(ws, ref, c.run.id), "intake"), advice: intake.other_advice } }]);
      return;
    }
    for (const d of attachments) {
      const kind = intake?.documents.find((x) => x.id === d.id)?.kind ?? guessKind(d.name);
      d.kind = kind;
      await query("update first_read.documents set kind = $4 where ws = $1 and ref = $2 and id = $3", [ws, ref, d.id, kind]);
    }
  } else {
    for (const d of attachments) {
      d.kind = guessKind(d.name);
      await query("update first_read.documents set kind = $4 where ws = $1 and ref = $2 and id = $3", [ws, ref, d.id, d.kind]);
    }
  }

  // 3. One reader per document, side by side.
  const oldReadings = docs.filter((d) => d.reading && !fresh.some((x) => x.id === d.id)).map((d) => d.reading!);
  const toRead: Doc[] = isReply ? attachments : [...fresh.filter((d) => d.id === latest.id), ...attachments];
  const unread: string[] = [];
  const newReadings = (
    await Promise.all(
      toRead.map(async (d) => {
        const r = await optional(
          step(c, `read:${d.id}`, "reader", `Read ${d.id === latest.id ? "the email" : d.name}`, async () => {
            const scan = texts[d.id].pages.every((p) => p.scanned);
            const file = scan ? { mediaType: d.media_type, data: new Uint8Array((await getBlob(ws, ref, d.id))!.data) } : undefined;
            const out = await readerAgent(call, texts[d.id], d.kind, latest.at.toISOString(), file);
            await query("update first_read.documents set reading = $4::jsonb, kind = $5 where ws = $1 and ref = $2 and id = $3", [ws, ref, d.id, JSON.stringify(out.reading), out.reading.kind]);
            return { ...out, output: out.reading, note: readNote(out.reading, scan) };
          }),
        );
        if (!r) unread.push(d.name);
        return r;
      }),
    )
  ).filter((r): r is Reading => r !== null);
  if (!newReadings.length && !isReply) throw new Error("None of the documents could be read.");

  let answers: { id: string; answered: boolean; note: string }[] = [];
  if (isReply && before) {
    const items = outstanding(before);
    const r = await optional(
      step(c, `reply:${latest.id}`, "reply", "Match the reply to what we asked", async () => {
        const out = await replyAgent(call, { reply: texts[latest.id], received: latest.at.toISOString(), attachments: attachments.map((d) => `${d.name} (${KIND_NAME[d.kind]})`), items, file: before, readings: oldReadings });
        await query("update first_read.documents set reading = $4::jsonb where ws = $1 and ref = $2 and id = $3", [ws, ref, latest.id, JSON.stringify(out.output.reading)]);
        const yes = out.output.answers.filter((a) => a.answered).length;
        return { ...out, note: `${yes} of ${plural(items.length, "question")} answered` };
      }),
    );
    if (r) {
      newReadings.push(r.reading);
      answers = r.answers;
    }
  }
  const readings = [...oldReadings, ...newReadings];
  const kinds = docs.filter((d) => texts[d.id]).map((d) => ({ text: texts[d.id], kind: d.kind }));

  // 4. Put the facts together and note every disagreement.
  const sheet = await step(c, "merge", "code", "Put the facts together and compare them", async () => {
    const g = gatherFacts(readings, before?.facts);
    if (intake?.insured_name && !str(g, "account.insured_name")) {
      // The intake agent saw the name but no reader gave it. It counts if code can find it in the papers.
      const at = kinds.map((d) => ({ doc: d.text.id, page: locate(d.text, intake.insured_name)?.page })).find((x) => x.page);
      if (at) g.facts.push({ id: "account.insured_name", group: "account", index: null, key: "insured_name", value: intake.insured_name, source: { doc: at.doc, page: at.page, quote: intake.insured_name }, trust: "found" });
    }
    if (intake) intake.same_business = union(sameName(str(g, "account.insured_name"), open), intake.same_business); // a scan gives its name only now
    const refused = g.facts.find((f) => f.id === "account.prior_cancellation" && f.value === "no" && !f.person);
    const says = refused && kinds.map((d) => ({ kind: d.kind, at: refusedRenewal(d.text) })).find((x) => x.at);
    if (refused && says) refused.doubt = `The ${KIND_NAME[says.kind]} says: "${says.at!.quote!.replace(/\s+/g, " ")}". Check which is right.`;
    const own = ownSystems(intake, g, { email: first.from_email, name: first.from_name }, open, ref);
    const found = [...g.findings, ...(isReply ? before!.findings.filter((f) => /^(duplicate|history|broker)\./.test(f.id)) : own.findings)];
    for (const name of unread) found.push({ id: `unread.${name}`, kind: "concern", by: "code", blocking: true, state: "open", title: "One document could not be read", detail: `The agents could not read ${name}. Open it and enter what matters by hand.`, sources: [], ask: null });
    const checked = g.facts.filter((f) => f.trust === "found" || f.trust === "cell").length;
    return { output: { facts: g.facts, findings: found, broker: own.broker }, note: `${plural(g.facts.length, "fact")}, ${checked} matched to the documents word for word${g.findings.length ? `, ${plural(g.findings.length, "disagreement")}` : ""}` };
  });

  // Before anything is called missing, the papers are read once more for just that.
  const nowhere = isReply ? [] : findMissing({ facts: sheet.facts, business: null, findings: [] }, guide, today).flatMap((m) => m.factIds).filter((id) => !sheet.facts.some((f) => f.id === id));
  if (nowhere.length) {
    const more = await optional(
      step(c, "again", "second look", "Look again for what nobody found", async () => {
        const r = await lookAgainAgent(call, { gaps: nowhere, file: sheet, docs: kinds, received: latest.at.toISOString() });
        const name = (id: string) => field(id.split(".")[0] as Fact["group"], id.split(".").at(-1)!).label.toLowerCase();
        return { ...r, note: r.output.length ? `Found ${list([...new Set(r.output.map((f) => name(f.id)))])}` : `Not in the papers: ${list([...new Set(nowhere.map(name))])}` };
      }),
    );
    if (more) sheet.facts = [...sheet.facts, ...more];
  }

  // 5. Two agents that read across documents, side by side.
  let business = before?.business ?? null;
  let agentFindings: Finding[] = before?.findings.filter((f) => f.by === "agent" && !f.id.startsWith("instruction.")) ?? [];
  if (!isReply) {
    const [x, b] = await Promise.all([
      optional(
        step(c, "crosscheck", "cross-check", "Read the documents against each other", async () => {
          const r = await crossCheckAgent(call, { file: sheet, readings, docs: kinds });
          return { ...r, note: r.output.findings.length ? r.output.findings.map((f) => f.title).slice(0, 3).join("; ") : "Nothing stands out" };
        }),
      ),
      optional(
        step(c, "appetite", "appetite", "Find the type of business in the guide", async () => {
          const r = await appetiteAgent(call, { file: sheet, readings, docs: kinds, guide });
          return { ...r, note: `${r.output.business?.className ?? "The documents do not say"}${r.output.look.length ? ". One point needs a person to look" : ""}` };
        }),
      ),
    ]);
    agentFindings = [...(x?.findings ?? []), ...(b?.look ?? [])];
    business = b?.business ?? null;
  } else {
    // What the reply adds: protections and concerns the broker mentioned while answering.
    const extra = newReadings.flatMap((r) => r.notes.filter((n) => n.kind === "protection" || n.kind === "concern").slice(0, 3).map((n, i): Finding => ({ id: `reply.${r.doc}.${i + 1}`, kind: n.kind as "protection" | "concern", by: "agent", blocking: false, state: "open", title: n.text.replace(/\.$/, ""), detail: "From the broker's reply.", sources: [n.source], ask: null })));
    agentFindings = [...agentFindings, ...extra];
  }

  // 6. The guide. Code only.
  let findings = carryOver([...sheet.findings, ...agentFindings], before?.findings ?? []);
  const now = new Date().toISOString();
  const reply = new Map(answers.map((a) => [a.id, a]));
  const heard = (f: Finding): Finding => {
    const a = reply.get(f.id);
    if (!a || f.state === "settled") return f;
    return a.answered ? { ...f, state: "settled", settled: { by: "broker", at: now, note: a.note } } : { ...f, heard: a.note };
  };
  findings = findings.map(heard);
  const askedBefore = (before?.findings ?? []).filter((f) => f.id.startsWith("ask.")).map(heard);

  const base: FileDoc = { ...emptyFile((intake?.insured_name ? intake.summary : null) ?? before?.summary ?? inShort(sheet) ?? s.subject, isReply ? before!.broker : sheet.broker, version), facts: sheet.facts, business, findings: [...findings, ...askedBefore], missing: before?.missing ?? [] };
  const judged = await step(c, "rules", "code", `Check it against appetite guide ${version}`, async () => {
    const f = applyGuide(base, guide, today);
    const hits = f.checks.filter((x) => x.status === "hit");
    return { output: f as FileDoc, note: `${plural(f.checks.length, "rule")}, ${hits.length ? `${hits.length} hit: ${list(hits.map((h) => h.title.toLowerCase()))}` : "none hit"}` };
  });

  // 7. The brief and the email, side by side.
  const { brief, draft } = await write(c, judged, readings, guide);
  const file: FileDoc = { ...judged, recommendation: brief, draft };

  const model = async (k: string) => modelOf(await listSteps(ws, ref, c.run.id), k);
  if (!isReply) events.push({ actor: "intake agent", kind: "agent", action: "sorted the email", detail: { model: await model("intake"), documents: Object.fromEntries(attachments.map((d) => [d.name, KIND_NAME[d.kind]])), matches: file.findings.filter((f) => f.kind === "duplicate" || f.kind === "history").map((f) => f.title) } });
  const check = toCheck(file, guide.required);
  events.push({ actor: isReply ? "reply agent" : "reader agents", kind: "agent", action: isReply ? "read the reply" : "read the documents", detail: { model: await model(isReply ? "reply" : "read"), documents: newReadings.length, facts: file.facts.length, matched_word_for_word: file.facts.filter((f) => f.trust === "found" || f.trust === "cell").length, for_a_person_to_check: check.map((f) => f.id), ...(isReply ? { answers } : {}) } });
  if (!isReply) events.push({ actor: "cross-check agent", kind: "agent", action: "compared the documents", detail: { model: await model("crosscheck"), findings: file.findings.filter((f) => ["conflict", "undisclosed", "concern", "protection", "instruction"].includes(f.kind)).map((f) => f.title) } });
  events.push({ actor: "rules", kind: "system", action: `checked it against guide ${version}`, detail: { type_of_business: business?.className ?? null, hits: file.checks.filter((x) => x.status === "hit").map((x) => ({ rule: x.rule, outcome: x.outcome, found: x.found })), missing: file.missing.map((m) => m.label), result: file.triage?.lane } });
  if (brief) events.push({ actor: "briefing agent", kind: "agent", action: brief.decision ? `recommended: ${brief.decision}` : "wrote the brief, too early to recommend", detail: { model: brief.model, decision: brief.decision, leaning: brief.leaning, headline: brief.headline, statements_removed_by_code: brief.verified.dropped } });

  const needsPerson = check.length > 0 && file.triage!.lane !== "no";
  const lane = file.triage!.lane;
  const state: State = lane === "ask" || lane === "check" || needsPerson ? "assistant" : "underwriter";
  await finish(c, s.rev, file, state, state === "assistant" ? "maya" : file.triage!.route, events);
}

/** After a person changes a fact the rules have already been run again; this rewrites the words. */
async function updateRun(c: Ctx, guide: Guide, _today: string) {
  for (let i = 0; i < 2; i++) {
    const s = (await getSubmission(c.ws, c.ref))!;
    if (!s.file) return;
    const docs = await listDocs(c.ws, c.ref);
    const readings = docs.filter((d) => d.reading).map((d) => d.reading!);
    const { brief, draft } = await write(c, s.file, readings, guide);
    const now = (await getSubmission(c.ws, c.ref))!;
    if (JSON.stringify([now.file!.facts, now.file!.findings, now.file!.missing]) !== JSON.stringify([s.file.facts, s.file.findings, s.file.missing])) {
      c.done.clear(); // someone changed it again meanwhile: write it once more from what it says now
      continue;
    }
    await tx(async (q) => {
      await save(q, c.ws, c.ref, now.rev, { file: { ...now.file!, recommendation: brief ?? now.file!.recommendation, draft: now.state === "assistant" ? draft : now.file!.draft } });
      if (brief) await record(q, c.ws, c.ref, [{ actor: "briefing agent", kind: "agent", action: brief.decision ? `updated the brief: ${brief.decision}` : "updated the brief, too early to recommend", detail: { model: brief.model, decision: brief.decision, leaning: brief.leaning, headline: brief.headline } }]);
    });
    return;
  }
}

async function write(c: Ctx, file: FileDoc, readings: Reading[], guide: Guide) {
  const [brief, draft] = await Promise.all([
    optional(
      step(c, "brief", "brief", "Write the brief for the underwriter", async () => {
        const r = await briefAgent(c.call, file, readings, guide);
        const v = r.output.verified;
        return { ...r, note: `${r.output.headline}${v.dropped.length ? ` (${plural(v.dropped.length, "statement")} removed by code)` : ""}` };
      }),
    ),
    outstanding(file).length && file.triage?.lane !== "no" && file.triage?.lane !== "check"
      ? optional(
          step(c, "email", "broker email", "Draft one email with every question", async () => {
            const r = await emailAgent(c.call, file, personName("maya"));
            return { ...r, note: `${plural(r.output.covers.length, "question")} for ${file.broker.contact}` };
          }),
        )
      : Promise.resolve(null),
  ]);
  return { brief, draft };
}

async function finish(c: Ctx, rev: number, file: FileDoc, state: State, owner: string | null, events: Omit<RecordEvent, "seq" | "at">[]) {
  await tx(async (q) => {
    await save(q, c.ws, c.ref, rev, { file, state, owner, prepared_at: new Date().toISOString() });
    await record(q, c.ws, c.ref, events);
  });
}

function emptyFile(summary: string, broker: FileDoc["broker"], guideVersion: number, otherAdvice?: string): FileDoc {
  const none = { facts: [] };
  return { kind: otherAdvice ? "other" : "submission", summary, ...(otherAdvice ? { otherAdvice } : {}), broker, facts: [], business: null, findings: [], missing: [], checks: [], totals: totals(none), triage: null, recommendation: null, draft: null, guideVersion };
}

/** Used when the papers were scans, so that the intake agent could not say who the business is. */
function inShort(file: Pick<FileDoc, "facts">): string | null {
  const name = str(file, "account.insured_name");
  if (!name) return null;
  const does = str(file, "account.operations"), cover = str(file, "account.lines_requested"), start = str(file, "account.effective_date");
  return [`${name}.`, does ? `${does.replace(/\.$/, "")}.` : "", cover ? `Asks for ${cover.charAt(0).toLowerCase()}${cover.slice(1)}${start ? ` from ${longDate(start)}` : ""}.` : ""].filter(Boolean).join(" ").replace(/\.\./g, ".");
}

function readNote(r: Reading, scan: boolean): string {
  const parts: string[] = [];
  if (r.locations.length) parts.push(plural(r.locations.length, "location"));
  const claims = r.lossruns.reduce((a, l) => a + l.claims.length, 0);
  if (r.lossruns.length) parts.push(claims ? plural(claims, "claim") : "no claims");
  if (r.account.length) parts.push(plural(r.account.length, "fact"));
  if (r.notes.length) parts.push(plural(r.notes.length, "note"));
  if (r.instructions.length) parts.push("text aimed at the software, ignored");
  return `${parts.join(", ") || "Nothing to take from it"}${scan ? ". Read from the image" : ""}`;
}

/** Used only if the intake agent is unavailable, and for attachments to a reply. */
export function guessKind(name: string): DocKind {
  const n = name.toLowerCase();
  if (/loss|claim/.test(n)) return "claims";
  if (/appl/.test(n)) return "application";
  if (/sov|sched|value|location/.test(n)) return "locations";
  if (/letter|note|cover/.test(n)) return "cover_note";
  return "other";
}

const modelOf = (steps: { key: string; model: string | null }[], prefix: string) => steps.find((s) => s.key.startsWith(prefix) && s.model)?.model ?? null;
