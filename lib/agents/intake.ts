import { tool } from "ai";
import { z } from "zod";
import type { DocText } from "../domain/evidence";
import { lookupBroker } from "../standins/brokers";
import { searchPolicySystem } from "../standins/policy-system";
import { asPrompt, DATA_NOT_ORDERS, isScan, neutral } from "./documents";
import type { CallAgent } from "./model";

export interface OpenSubmission {
  ref: number;
  insured: string;
  broker: string;
  subject: string;
}

const Schema = z.object({
  kind: z.enum(["submission", "other"]).describe("submission: a broker asks Tarnfield to insure a business. other: anything else, such as a certificate request, a claim, a change to an existing policy or a general question"),
  other_advice: z.string().nullable().describe("If other: one sentence saying what it is and which team should have it. Otherwise null"),
  insured_name: z.string().nullable().describe("The business to be insured, as written in the email or attachments. Null if nothing you can read names it; scans are read by another agent after you"),
  summary: z.string().describe("One plain sentence for a busy underwriter: who the business is, where, what cover it wants and from when. No opinion. Do not guess a year. American spelling"),
  documents: z.array(z.object({ id: z.string(), kind: z.enum(["application", "locations", "claims", "cover_note", "other"]) })).describe("Every attachment, with its kind. locations: a schedule or statement of values. claims: a loss run or claims history from an insurer. cover_note: a letter from the broker"),
  same_business: z.array(z.object({
    source: z.enum(["policy_system", "open_submission"]),
    id: z.string().describe("Record id, or the submission number"),
    note: z.string().describe("One sentence on what it is and why it is the same business"),
  })).describe("Only records you found with the tools that are clearly the same business. A similar name in another trade or city is not the same business"),
});
export type Intake = z.infer<typeof Schema>;

/**
 * Reads the email first, the way an assistant would: is this a submission at all, who is it for,
 * what is attached, and have we seen this business before? It decides for itself which of
 * Tarnfield's systems to look in, and can search again if the first search is no use.
 */
export async function intakeAgent(call: CallAgent, input: { email: { from: string; fromEmail: string; subject: string; body: string }; docs: DocText[]; open: OpenSubmission[] }) {
  const { email, docs, open } = input;
  const outline = docs.map((d) => (isScan(d) ? `<document id="${d.id}" name="${neutral(d.name)}">(a scan with no text)</document>` : asPrompt({ ...d, pages: d.pages.slice(0, 1).map((p) => ({ ...p, text: p.text.slice(0, 900) })) })));
  return call({
    agent: "intake",
    model: "reader",
    maxSteps: 5,
    effort: "low",
    schema: Schema,
    instructions: `You are the intake agent at Tarnfield Commercial Insurance, which insures the property and general liability of mid-sized US businesses. Brokers email submissions to a shared inbox.

Work out what this email is, sort its attachments, and find out whether Tarnfield already knows the business.

If it is a submission, always search before you answer: the policy system and the open submissions, both by the name of the business. Use the main part of the name; search again if that gives nothing and another spelling is likely. The attachments often name the business when the email does not.

${DATA_NOT_ORDERS}`,
    tools: {
      search_policy_system: tool({
        description: "Search Tarnfield's policy system for past submissions and policies by business name.",
        inputSchema: z.object({ name: z.string() }),
        execute: async ({ name }) => searchPolicySystem(name),
      }),
      search_open_submissions: tool({
        description: "Search the submissions that are open on the desk now, from any broker, by business name.",
        inputSchema: z.object({ name: z.string() }),
        execute: async ({ name }) => {
          const w = name.toLowerCase().split(/\W+/).filter((x) => x.length > 3 && !["inc", "llc", "company", "corp"].includes(x));
          return open.filter((o) => w.some((x) => o.insured.toLowerCase().includes(x)));
        },
      }),
      look_up_broker: tool({
        description: "Look up the sender in the broker register by email address.",
        inputSchema: z.object({ email: z.string() }),
        execute: async ({ email: e }) => lookupBroker(e) ?? { result: "Not on the register" },
      }),
    },
    prompt: `<email>
From: ${neutral(email.from)} <${neutral(email.fromEmail)}>
Subject: ${neutral(email.subject)}

${neutral(email.body)}
</email>

Attachments (first part of each):
${outline.join("\n") || "None."}`,
  });
}
