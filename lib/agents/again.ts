import { z } from "zod";
import { FIELDS } from "../domain/fields";
import type { DocText } from "../domain/evidence";
import { locationName, str } from "../domain/file";
import type { DocKind } from "../domain/merge";
import type { Fact, FileDoc } from "../domain/types";
import { asPrompt, DATA_NOT_ORDERS, isScan } from "./documents";
import type { AgentResult, CallAgent } from "./model";
import { cells, PROBLEM } from "./reader";

/**
 * Reads everything once more for just the facts nobody found, before a broker is asked for them.
 * Asking for something that was already sent costs a day and the broker's good will.
 */
export async function lookAgainAgent(call: CallAgent, input: { gaps: string[]; file: Pick<FileDoc, "facts">; docs: { text: DocText; kind: DocKind }[]; received: string }): Promise<Omit<AgentResult<unknown>, "output"> & { output: Fact[] }> {
  const { gaps, file, received } = input;
  const docs = input.docs.filter((d) => !isScan(d.text));
  const parts = (id: string) => {
    const [group, a, b] = id.split(".");
    return { def: FIELDS.find((f) => f.group === group && f.key === (b ?? a))!, index: b ? Number(a) : null };
  };
  const ask = (id: string) => {
    const { def, index } = parts(id);
    const where = def.group === "location" ? ` of ${locationName(file, index!)}, ${str(file, `location.${index}.address`) ?? "address not given"}` : def.group === "lossrun" ? ` of the claims report from ${str(file, `lossrun.${index}.insurer`) ?? "the insurer"}` : "";
    return `${id} | ${def.label}${where} | ${def.hint}`;
  };
  const r = await call({
    agent: "second look",
    // The stronger model: it only runs when something is missing, and it decides whether a broker is bothered.
    model: "analyst",
    effort: "low",
    schema: z.object({
      facts: z.array(
        z.object({
          id: z.enum(gaps as [string, ...string[]]),
          there: z.boolean().describe("True only if a document states it"),
          value: z.string().nullable().describe("Money and numbers as plain digits in full. Dates as YYYY-MM-DD, with 0000 for a year the document does not give. yes or no for yes/no questions"),
          doc: z.string().nullable().describe("The document's id, such as d1 or m1"),
          page: z.number().nullable(),
          quote: z.string().nullable().describe("The exact words that give this value, copied character for character"),
          problem: PROBLEM,
        }),
      ).describe("One entry for every fact on the list, in order"),
    }),
    instructions: `You are the second-look agent at Tarnfield Commercial Insurance. Other agents have read a submission and could not find the facts listed below. Before we ask the broker for them, read the documents once more and look only for these.

Rules:
- Take the facts one at a time. A title line, a heading, a cell or half a sentence in an email is enough.
- Many of them really are missing, and saying so is a good answer. Give a value only if a document states it. If you would have to explain why a line answers the question, it does not: what is stored in a building is not a description of the business.
- Never work a value out, and never take it from a similar field or another building.
- A blank, TBC or a question mark means it is not there.
- Every value needs the exact words as a quote. Code will check that they are in the document.

${DATA_NOT_ORDERS}`,
    prompt: `Not found so far:
${gaps.map(ask).join("\n")}

Documents:
${docs.map((d) => asPrompt(d.text, d.kind)).join("\n\n")}`,
  });

  const out: Fact[] = [];
  for (const f of r.output.facts) {
    const doc = docs.find((d) => d.text.id === f.doc)?.text;
    const { def, index } = parts(f.id);
    if (!f.there || !doc || f.value === null || f.quote === null || out.some((x) => x.id === f.id)) continue;
    const [c] = cells(doc, def.group, [{ key: def.key, value: f.value, quote: f.quote, page: f.page ?? 1, problem: f.problem }], received);
    // A second look has to be surer than the first: no words, no value.
    if (c && c.trust === "found") out.push({ id: f.id, group: def.group, index, key: def.key, value: c.value, source: c.source, trust: c.trust, doubt: c.doubt ?? null });
  }
  return { ...r, output: out };
}
