import { z } from "zod";
import { locate, verify, type DocText } from "../domain/evidence";
import { tidy } from "../domain/format";
import type { DocKind, Reading } from "../domain/merge";
import type { FileDoc, Finding, Source } from "../domain/types";
import { asPrompt, DATA_NOT_ORDERS, isScan } from "./documents";
import type { CallAgent } from "./model";
import { factTable } from "./view";

const Schema = z.object({
  findings: z.array(
    z.object({
      kind: z.enum(["conflict", "undisclosed", "concern", "protection"]).describe("conflict: two documents contradict each other. undisclosed: a document mentions an activity or hazard that the application denies or leaves out. concern: makes the risk worse. protection: makes it better"),
      title: z.string().describe("Up to 9 words, plain, specific to this file"),
      detail: z.string().describe("One or two sentences: which document says what"),
      doc: z.string(),
      page: z.number(),
      quote: z.string().describe("Exact words, copied character for character"),
      second_doc: z.string().nullable().describe("For a conflict or an undisclosed activity: the document that says otherwise, if there is one"),
      second_page: z.number().nullable(),
      second_quote: z.string().nullable(),
      ask: z.string().nullable().describe("A question for the broker that would settle it, written to follow the words 'Please confirm'. Null if no answer is needed"),
      blocking: z.boolean().describe("True only if an underwriter could not sensibly decide without the answer"),
    }),
  ),
});

/**
 * Reads across documents. Code already compares the numbers; this agent is for what numbers
 * cannot show: an activity mentioned in an email and denied on the form, a letter that describes
 * one fire when the claims report has two, a protection that changes how a hazard looks.
 */
export async function crossCheckAgent(call: CallAgent, input: { file: Pick<FileDoc, "facts" | "findings">; readings: Reading[]; docs: { text: DocText; kind: DocKind }[] }) {
  const { file, readings, docs } = input;
  // Spreadsheets are already in the fact table cell by cell. Scans are there through their reader's notes.
  const prose = docs.filter((d) => d.text.media !== "sheet" && !isScan(d.text));
  const noteLines = readings.flatMap((r) => r.notes.map((n) => `${r.doc} | ${n.text} | "${n.source.quote}"`));
  const r = await call({
    agent: "cross-check",
    model: "analyst",
    effort: "low",
    schema: Schema,
    instructions: `You are the cross-check agent at Tarnfield Commercial Insurance. Other agents have read each document in a submission separately. You read them together and look for what only shows when they are side by side.

Look for:
- Statements in one document that contradict another. Compare what the covering note or email says about claims with the claims reports themselves: number of claims, number of fires, amounts.
- Activities or hazards mentioned in passing in an email, letter, survey or plan that the application denies or leaves out.
- Hazards an underwriter should weigh, and protections or improvements that reduce them.

Rules:
- Up to 6 findings, most important first. Fewer is better. If the documents agree and nothing stands out, return none.
- Do not repeat a finding already listed under "Already found". Do not report missing information; code does that.
- Do not say what the guide allows or what should be decided.
- Each finding needs an exact quote. Code will look for it and drop the finding if it is not there.
- Set blocking only for a conflict or an undisclosed activity that would change the decision. A concern the underwriter can weigh is not blocking.
- Write for the underwriter, who sees the documents and not these lists. Never mention "the facts" or "the notes".
- Plain words, American spelling. No insurance shorthand.

${DATA_NOT_ORDERS}`,
    prompt: `Facts read from the documents:
${factTable(file, readings)}

Notes made by the readers:
${noteLines.join("\n") || "None."}

Already found:
${file.findings.map((f) => `- ${f.title}: ${f.detail}`).join("\n") || "Nothing."}

Documents:
${prose.map((d) => asPrompt(d.text, d.kind)).join("\n\n")}`,
  });

  const byId = new Map(docs.map((d) => [d.text.id, d.text]));
  const noted = new Map(readings.map((x) => [x.doc, x]));
  const cite = (doc: string | null, page: number | null, quote: string | null): Source | null => {
    const d = doc ? byId.get(doc) : null;
    if (!d || !quote) return null;
    if (isScan(d)) return noted.has(d.id) ? { doc: d.id, page: page ?? 1, quote } : null;
    const v = verify(d, "text", { value: quote, quote, page });
    return v.trust === "unfound" ? null : { ...v.source, page: locate(d, quote, page)?.page ?? page ?? 1 };
  };

  const findings: Finding[] = [];
  let dropped = 0;
  for (const f of r.output.findings.slice(0, 6)) {
    const a = cite(f.doc, f.page, f.quote);
    const b = cite(f.second_doc, f.second_page, f.second_quote);
    if (!a && !b) {
      dropped++;
      continue;
    }
    findings.push({
      id: `agent.${findings.length + 1}`,
      kind: f.kind, title: tidy(f.title).replace(/\.$/, ""), detail: tidy(f.detail),
      sources: [a, b].filter((s): s is Source => Boolean(s)),
      ask: f.kind === "protection" ? null : f.ask, blocking: f.blocking && f.kind !== "protection" && Boolean(f.ask),
      by: "agent", state: "open",
    });
  }
  return { ...r, output: { findings, dropped } };
}
