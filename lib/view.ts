import "server-only";
import type { FileView } from "@/components/file/context";
import { currentGuide, guideAt, latestRun, listDecisions, listDocs, listEvents, listMessages, listSteps, type Submission } from "./db/store";
import { decisionEmail } from "./desk";
import { mayDecide } from "./domain/authority";
import type { Person } from "./domain/types";
import { sample } from "./samples";

/** Gathers everything the file page shows. One round of queries, run side by side. */
export async function fileView(ws: string, s: Submission, person: Person, stamp: string): Promise<FileView> {
  const file = s.file!;
  const [docs, messages, events, decisions, steps, run, now, used] = await Promise.all([
    listDocs(ws, s.ref), listMessages(ws, s.ref), listEvents(ws, s.ref), listDecisions(ws, s.ref), listSteps(ws, s.ref), latestRun(ws, s.ref), currentGuide(ws), guideAt(ws, file.guideVersion),
  ]);
  const c = s.sample ? sample(s.sample) : null;
  const replied = messages.some((m) => m.kind === "reply");
  const none = { subject: "", body: "" };
  return {
    ref: s.ref, state: s.state, lane: s.lane, owner: s.owner, insured: s.insured, broker: s.broker, subject: s.subject, receivedAt: s.received_at.toISOString(), file,
    docs: docs.map((d) => ({
      id: d.id, name: d.name, kind: d.kind, mediaType: d.media_type, size: d.size, pages: d.content?.pages.length ?? 1, scanned: d.content?.pages.every((p) => p.scanned) ?? false, print: d.sha256.slice(0, 12),
      ...(d.content?.sheets ? { sheets: d.content.sheets } : {}), ...(d.content?.media === "text" ? { text: d.content.pages.map((p) => p.text).join("\n\n") } : {}),
    })),
    messages: messages.map((m) => ({ id: m.id, direction: m.direction, kind: m.kind, from: m.from_name, to: m.to_email, subject: m.subject, body: m.body, at: m.at.toISOString(), by: m.by_person })),
    events,
    decisions: decisions.map((d) => ({ decision: d.decision, by: d.by_person, reason: d.reason, against: d.against, againstReason: d.against_reason, at: d.at.toISOString() })),
    steps: steps.filter((x) => x.state !== "running").map((x) => ({ key: x.key, title: x.title, agent: x.agent, state: x.state, note: x.note, model: x.model, cost: x.cost, ms: x.finished_at ? x.finished_at.getTime() - x.started_at.getTime() : 0 })),
    rewriting: run?.state === "running" && run.trigger === "update",
    guide: used?.body ?? now.body, guideNow: now.version, person, stamp,
    may: mayDecide(person, file, now.body),
    emails: { quote: decisionEmail(file, person, "quote") ?? none, decline: decisionEmail(file, person, "decline") ?? none },
    reply: c?.reply && !replied ? { body: c.reply.body, files: (c.reply.files ?? []).map((f) => f.name) } : null,
  };
}
