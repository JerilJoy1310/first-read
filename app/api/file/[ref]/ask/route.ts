import { askAgent } from "@/lib/agents/ask";
import { agentsHeld } from "@/lib/approval";
import { callAgent } from "@/lib/agents/model";
import { getSubmission, listDocs, record, tx } from "@/lib/db/store";
import { useRun as countRun } from "@/lib/limits";
import { getSession } from "@/lib/session";

export const maxDuration = 120;

/** A question about this file, answered from this file. The question and the answer go on the record. */
export async function POST(req: Request, { params }: { params: Promise<{ ref: string }> }) {
  const s = await getSession();
  if (!s) return Response.json({ error: "Your session has ended." }, { status: 401 });
  const ref = Number((await params).ref);
  const question = String((await req.json().catch(() => ({})))?.question ?? "").trim().slice(0, 500);
  if (question.length < 4) return Response.json({ error: "Type a question." }, { status: 400 });
  const sub = await getSubmission(s.ws, ref);
  if (!sub?.file) return Response.json({ error: "This file has not been prepared yet." }, { status: 404 });
  const held = await agentsHeld(s.ws);
  if (held) return Response.json({ error: held }, { status: 409 });
  const over = await countRun(s.ws);
  if (over) return Response.json({ error: over }, { status: 429 });
  try {
    const docs = await listDocs(s.ws, ref);
    const r = await askAgent(callAgent, { question, file: sub.file, readings: docs.flatMap((d) => (d.reading ? [d.reading] : [])), docs: docs.flatMap((d) => (d.content ? [{ text: d.content, kind: d.kind }] : [])) });
    await tx((q) => record(q, s.ws, ref, [{ actor: s.person.id, kind: "person", action: "asked a question about the file", detail: { question, answer: r.output.answer, answered_from_the_file: r.output.inFile, model: r.model } }]));
    return Response.json(r.output);
  } catch (e) {
    console.error("[ask]", e);
    return Response.json({ error: "The agent could not answer just now. Try again in a moment." }, { status: 502 });
  }
}
