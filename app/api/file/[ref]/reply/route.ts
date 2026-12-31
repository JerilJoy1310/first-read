import { after } from "next/server";
import { agentsHeld } from "@/lib/approval";
import { getSubmission } from "@/lib/db/store";
import { useRun as countRun } from "@/lib/limits";
import { deliverReply, prepare, type Incoming } from "@/lib/pipeline";
import { sample, sampleReply } from "@/lib/samples";
import { getSession } from "@/lib/session";
import { BadUpload, filesFrom, textField } from "@/lib/upload";

export const maxDuration = 300;

/** The broker's reply arrives. For the samples a prepared reply is offered; any reply can be typed instead. */
export async function POST(req: Request, { params }: { params: Promise<{ ref: string }> }) {
  const s = await getSession();
  if (!s) return Response.json({ error: "Your session has ended. Go back to the start." }, { status: 401 });
  const ref = Number((await params).ref);
  const sub = await getSubmission(s.ws, ref);
  if (!sub?.file) return Response.json({ error: "This submission does not exist." }, { status: 404 });
  if (sub.state === "reading") return Response.json({ error: "The agents are still reading this file." }, { status: 409 });
  if (sub.state === "decided") return Response.json({ error: "This submission has been decided." }, { status: 409 });
  let mail: Incoming;
  try {
    const form = await req.formData();
    const body = textField(form, "body", 20_000), own = await filesFrom(form);
    const c = sub.sample ? sample(sub.sample) : null;
    const prepared = c && form.get("withSampleFiles") === "yes" ? await sampleReply(c, new Date()) : null;
    if (body.length < 5 && !own.length) throw new BadUpload("Write the reply or attach a document.");
    mail = { sample: sub.sample, fromName: sub.file.broker.contact, fromEmail: sub.file.broker.email, subject: `Re: ${sub.subject}`, body: body || "(no message)", files: [...(prepared?.files ?? []), ...own], at: new Date() };
  } catch (e) {
    if (e instanceof BadUpload) return Response.json({ error: e.message }, { status: 400 });
    throw e;
  }
  const held = await agentsHeld(s.ws);
  if (held) return Response.json({ error: held }, { status: 409 });
  const over = await countRun(s.ws);
  if (over) return Response.json({ error: over }, { status: 429 });
  await deliverReply(s.ws, ref, mail);
  after(() => prepare(s.ws, ref, "reply"));
  return Response.json({ ok: true });
}
