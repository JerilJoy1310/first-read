import { after } from "next/server";
import { agentsHeld } from "@/lib/approval";
import { lookupBroker } from "@/lib/standins/brokers";
import { useRun as countRun } from "@/lib/limits";
import { deliver, prepare, type Incoming } from "@/lib/pipeline";
import { brokerOf, sample, sampleEmail } from "@/lib/samples";
import { getSession } from "@/lib/session";
import { BadUpload, filesFrom, textField } from "@/lib/upload";
import { nextRef } from "@/lib/workspace";

export const maxDuration = 300;

/**
 * STAND-IN for the shared inbox. In production a mailbox subscription would call the same
 * deliver() with the real message. Here the visitor sends one of the samples or their own.
 */
export async function POST(req: Request) {
  const s = await getSession();
  if (!s) return Response.json({ error: "Your session has ended. Go back to the start." }, { status: 401 });
  let mail: Incoming, broker: string;
  try {
    const form = await req.formData();
    const c = sample(String(form.get("sample") ?? ""));
    if (c) {
      mail = await sampleEmail(c, new Date());
      broker = brokerOf(c).name;
    } else {
      const fromEmail = textField(form, "fromEmail", 200), body = textField(form, "body", 20_000);
      if (!/^\S+@\S+\.\S+$/.test(fromEmail)) throw new BadUpload("Give the sender's email address.");
      const files = await filesFrom(form);
      if (body.length < 10 && !files.length) throw new BadUpload("Write a message or attach a document.");
      const known = lookupBroker(fromEmail);
      mail = { fromName: textField(form, "fromName", 100) || known?.contact || fromEmail.split("@")[0], fromEmail, subject: textField(form, "subject", 200) || "(no subject)", body: body || "(no message)", files, at: new Date() };
      broker = known?.name ?? mail.fromName;
    }
  } catch (e) {
    if (e instanceof BadUpload) return Response.json({ error: e.message }, { status: 400 });
    throw e;
  }
  const held = await agentsHeld(s.ws);
  if (held) return Response.json({ error: held }, { status: 409 });
  const over = await countRun(s.ws);
  if (over) return Response.json({ error: over }, { status: 429 });
  const ref = await nextRef(s.ws);
  await deliver(s.ws, ref, mail, broker);
  after(() => prepare(s.ws, ref, "new"));
  return Response.json({ ref });
}
