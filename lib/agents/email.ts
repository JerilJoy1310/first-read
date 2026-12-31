import { z } from "zod";
import { str } from "../domain/file";
import { longDate, tidy } from "../domain/format";
import type { EmailDraft, FileDoc, Finding } from "../domain/types";
import type { AgentResult, CallAgent } from "./model";

const Schema = z.object({
  subject: z.string(),
  opening: z.string().describe("One or two short sentences. The greeting with the broker's first name is added above it, so do not greet them or use their name"),
  questions: z.array(z.object({ id: z.string().describe("The id of the item it asks about"), text: z.string().describe("The question or request, one sentence") })).describe("Exactly one per item, most important first"),
  closing: z.string().describe("One or two short sentences. The sign-off and the sender's name are added below it, so do not sign it"),
});

export interface Outstanding {
  id: string;
  what: string;
  detail?: string;
  /** What the broker said when we asked before. */
  heard?: string;
}

export function outstanding(file: Pick<FileDoc, "missing" | "findings" | "checks">): Outstanding[] {
  // For a question that comes from the guide, the broker may know what we saw but not what our guide says.
  const seen = (f: Finding) => (f.id.startsWith("ask.") ? file.checks.find((c) => c.rule === f.id.slice(4))?.found : f.detail);
  return [
    ...file.missing.filter((m) => m.state === "open" || m.state === "asked").map((m) => ({ id: m.id, what: m.ask })),
    ...file.findings.filter((f) => f.state !== "settled" && f.ask && (f.blocking || f.kind === "undisclosed" || f.kind === "conflict")).map((f) => ({ id: f.id, what: f.ask!, detail: seen(f), heard: f.heard })),
  ];
}

/**
 * Drafts one email that asks for everything at once. Asking twice is what turns three days into six.
 * Nothing is sent from here: an assistant reads the draft, changes it if they like, and sends it.
 */
export async function emailAgent(call: CallAgent, file: Pick<FileDoc, "facts" | "missing" | "findings" | "checks" | "broker">, sender: string): Promise<AgentResult<EmailDraft>> {
  const items = outstanding(file);
  const first = file.broker.contact.split(" ")[0] || "there";
  const insured = str(file, "account.insured_name") ?? "the business";
  const start = str(file, "account.effective_date");
  const r = await call({
    agent: "broker email",
    model: "reader",
    effort: "low",
    schema: Schema,
    instructions: `You draft emails for underwriting assistants at Tarnfield Commercial Insurance to send to insurance brokers. The broker is a professional who sends business to several insurers and answers the one that is easiest to deal with.

Rules:
- Ask for every item on the list, one question each, and nothing else. Do not add extra details to a question: every extra makes the answer slower.
- Say briefly why when the reason is not obvious, for example when two documents disagree. Say which document says what.
- If the broker has already answered part of an item, do not ask for that part again. Ask only for what is left, and say what they already told us.
- Be warm and brief, like a colleague who has read the file properly. No flattery.
- Do not hint at a decision, a price, how likely a quote is, or what the appetite guide says.
- Do not promise a date.
- Plain English, American spelling. No em dashes, no exclamation marks, no "please do not hesitate", no "straight away".`,
    prompt: `Broker: ${file.broker.contact}, ${file.broker.name}
Business: ${insured}
${start ? `Cover to start: ${longDate(start)}` : "Start date not given"}

Items to ask for:
${items.map((i) => `${i.id} | ${i.what}${i.detail ? ` | background: ${i.detail}` : ""}${i.heard ? ` | we asked before, and the broker's answer was: ${i.heard}` : ""}`).join("\n")}`,
  });

  // Code makes sure nothing was dropped or made up.
  const o = r.output;
  const asked = o.questions.filter((q) => items.some((i) => i.id === q.id));
  const forgotten = items.filter((i) => !asked.some((q) => q.id === i.id));
  const lines = [...asked.map((q) => q.text), ...forgotten.map((i) => `Please send or confirm ${i.what}.`)].map(tidy);
  // The greeting and the signature are ours, so an extra one from the agent is taken off.
  const opening = tidy(o.opening.replace(/^\s*(hi|hello|dear)\b[^\n]*\n+/i, "").replace(new RegExp(`,? ${first.replace(/\W/g, "")}(?=[.,!])`), ""));
  const closing = tidy(o.closing.replace(/\n\s*((kind|best|warm)( regards| wishes)?|regards|sincerely|thanks|thank you|yours|tarnfield)\b[^.]*$/i, ""));
  const body = `Hi ${first},

${opening}

${lines.length === 1 ? lines[0] : lines.map((q, n) => `${n + 1}. ${q}`).join("\n")}

${closing}

Kind regards,
${sender}
Underwriting, Tarnfield Commercial Insurance`;
  return { ...r, output: { to: file.broker.email, subject: tidy(o.subject), body, covers: items.map((i) => i.id) } };
}
