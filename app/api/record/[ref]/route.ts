import { getSubmission, listDecisions, listDocs, listEvents, listMessages } from "@/lib/db/store";
import { firstBreak } from "@/lib/domain/record";
import { getSession } from "@/lib/session";

/** The same record as data, for an auditor's own tools. */
export async function GET(_req: Request, { params }: { params: Promise<{ ref: string }> }) {
  const s = await getSession();
  if (!s) return new Response("Not signed in", { status: 401 });
  const ref = Number((await params).ref);
  const sub = Number.isInteger(ref) ? await getSubmission(s.ws, ref) : null;
  if (!sub) return new Response("Not found", { status: 404 });
  const [docs, events, decisions, messages] = await Promise.all([listDocs(s.ws, ref), listEvents(s.ws, ref), listDecisions(s.ws, ref), listMessages(s.ws, ref)]);
  const body = {
    submission: { ref, insured: sub.insured, broker: sub.broker, subject: sub.subject, received_at: sub.received_at, state: sub.state },
    record_is_whole: firstBreak(ref, events) === null,
    decisions, file: sub.file,
    documents: docs.map((d) => ({ name: d.name, kind: d.kind, media_type: d.media_type, bytes: d.size, sha256: d.sha256 })),
    messages, events,
  };
  return new Response(JSON.stringify(body, null, 2), { headers: { "content-type": "application/json", "content-disposition": `attachment; filename="record-${ref}.json"` } });
}
