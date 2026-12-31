import { z } from "zod";
import { verify, type DocText } from "../domain/evidence";
import type { DocKind, Reading } from "../domain/merge";
import type { FileDoc, Source, Trust } from "../domain/types";
import { asPrompt, DATA_NOT_ORDERS, isScan } from "./documents";
import type { CallAgent } from "./model";
import { factTable, totalsText } from "./view";

const Schema = z.object({
  answer: z.string().describe("One to three plain sentences that answer the question. If the documents do not say, say that and what would"),
  in_file: z.boolean().describe("False if the documents do not answer the question"),
  evidence: z.array(z.object({ doc: z.string(), page: z.number(), quote: z.string().describe("Exact words, copied character for character") })).describe("Up to 3, most direct first"),
  facts: z.array(z.string()).describe("Up to 3 ids from the list of facts that the answer also rests on, for what you cannot quote because it was read from a scan or worked out. Empty if the quotes cover it"),
});

/** Answers one question about one file, from that file only, and shows where the answer is. */
export async function askAgent(call: CallAgent, input: { question: string; file: FileDoc; readings: Reading[]; docs: { text: DocText; kind: DocKind }[] }) {
  const { question, file, readings, docs } = input;
  const r = await call({
    agent: "ask",
    model: "analyst",
    effort: "low",
    schema: Schema,
    instructions: `You answer an underwriter's question about one submission at Tarnfield Commercial Insurance.

Rules:
- Answer only from the material below. If it is not there, say so. Do not fill in from general knowledge.
- Give the exact words your answer rests on. A scan is not printed below, so for something read from one give the id of the fact instead.
- Do not say whether to quote, decline or refer. If asked, say that the brief sets out the case and the decision is theirs.
- Plain English, short, no em dashes.

${DATA_NOT_ORDERS}`,
    prompt: `Question: ${question}

Worked out by code:
${totalsText(file.totals)}

Facts read from the documents:
${factTable(file, readings)}

Checks: ${file.checks.map((c) => `${c.title}: ${c.found}`).join(" ")}

Documents:
${docs.filter((d) => !isScan(d.text)).map((d) => asPrompt(d.text, d.kind)).join("\n\n")}`,
  });
  const byId = new Map(docs.map((d) => [d.text.id, d.text]));
  const evidence: { source: Source; trust: Trust }[] = [];
  for (const e of r.output.evidence.slice(0, 3)) {
    const d = byId.get(e.doc);
    if (!d) continue;
    const v = verify(d, "text", { value: e.quote, quote: e.quote, page: e.page });
    if (v.trust !== "unfound") evidence.push({ source: v.source, trust: v.trust });
  }
  return { ...r, output: { answer: r.output.answer.replace(/\s*[—–]\s*/g, ", "), inFile: r.output.in_file, evidence, facts: r.output.facts.filter((id) => file.facts.some((f) => f.id === id)).slice(0, 3) } };
}
