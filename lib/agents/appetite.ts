import { z } from "zod";
import { verify, type DocText } from "../domain/evidence";
import type { Guide } from "../domain/guide";
import type { DocKind, Reading } from "../domain/merge";
import type { Business, FileDoc, Finding, Source, Trust } from "../domain/types";
import { asPrompt, DATA_NOT_ORDERS, isScan } from "./documents";
import type { AgentResult, CallAgent } from "./model";
import { factTable } from "./view";

const Feature = z.object({
  answer: z.enum(["yes", "no", "not_stated"]).describe("no: only if a document says so or the materials and activities it describes clearly rule it out. not_stated: nothing in the documents bears on it"),
  why: z.string().describe("One plain sentence for the underwriter, stating what the document says. No reference to this question. American spelling"),
  doc: z.string().nullable().describe("The document's id, such as d1 or m1. Required for yes"),
  page: z.number().nullable(),
  quote: z.string().nullable().describe("Exact words, copied character for character, one unbroken phrase. Required for yes"),
});

/**
 * The part of the appetite check that needs reading rather than arithmetic: which of the guide's
 * types of business this is, and whether the documents describe two things the guide cares about.
 * It is not told which types are open or closed, so it has no reason to lean either way.
 *
 * A yes to either question sends the file to someone senior or closes it, so it must rest on words
 * that are really there. If code cannot find them, the agent is asked once more. If they still
 * cannot be found, the point is not dropped: a person is asked to look.
 */
export async function appetiteAgent(call: CallAgent, input: Input): Promise<Omit<AgentResult<unknown>, "output"> & { output: { business: Business | null; look: Finding[] } }> {
  const { docs, guide } = input;
  const cite = (doc: string | null, page: number | null, quote: string | null): { source: Source | null; trust: Trust } => {
    if (!quote) return { source: null, trust: "unfound" };
    // The words matter more than the label: if they are not in the document it named, look in the others.
    const first = docs.filter((d) => d.text.id === doc), others = docs.filter((d) => d.text.id !== doc && !isScan(d.text));
    for (const d of [...first, ...others]) {
      const v = verify(d.text, "text", { value: quote, quote, page });
      if (v.trust !== "unfound") return { source: v.source, trust: v.trust };
    }
    return { source: null, trust: "unfound" };
  };
  const unproven = (o: Answer) => ([["combustible_panels", o.combustible_panels], ["special_products", o.special_products]] as const).filter(([, f]) => f.answer === "yes" && cite(f.doc, f.page, f.quote).trust === "unfound");

  let r = await run(call, input);
  let bad = unproven(r.output);
  if (bad.length) {
    console.warn(`[agents] appetite said yes without words that can be found: ${bad.map(([k, f]) => `${k} in ${f.doc}: ${f.quote}`).join("; ")}`);
    const again = await run(call, input, `You answered yes to ${bad.map(([k]) => k).join(" and ")}, but code could not find your quote in the documents. ${bad.map(([k, f]) => `For ${k} you gave ${f.quote ? `"${f.quote}"` : "no quote"} from ${f.doc ?? "no document"}.`).join(" ")} Answer everything again. For each yes, give the document's id and copy the exact words, one unbroken phrase.`);
    r = { ...again, tokensIn: r.tokensIn + again.tokensIn, tokensOut: r.tokensOut + again.tokensOut, cost: r.cost + again.cost, ms: r.ms + again.ms };
    bad = unproven(r.output);
  }

  const o = r.output;
  const look: Finding[] = bad.map(([k, f]) => ({
    id: `look.${k}`, kind: "concern", by: "agent", blocking: true, state: "open", sources: [], ask: null,
    title: k === "special_products" ? "Look for products the guide treats specially" : "Look for foam-core panels",
    detail: `${f.why} The agent could not show the words it read this in, so it has not been counted. Look in the documents before anyone decides.`,
  }));
  if (!o.stated) return { ...r, output: { business: null, look } };
  const feature = (f: z.infer<typeof Feature>) => {
    const c = cite(f.doc, f.page, f.quote);
    return { answer: f.answer === "yes" && c.trust === "unfound" ? ("not_stated" as const) : f.answer, why: f.why, source: c.source, trust: c.trust };
  };
  return {
    ...r,
    output: {
      business: {
        classCode: o.class_code,
        className: guide.classes.find((x) => x.code === o.class_code)?.name ?? "Not in the guide",
        why: o.why,
        ...cite(o.doc, o.page, o.quote),
        features: { combustible_panels: feature(o.combustible_panels), special_products: feature(o.special_products) },
      },
      look,
    },
  };
}

interface Input {
  file: Pick<FileDoc, "facts">;
  readings: Reading[];
  docs: { text: DocText; kind: DocKind }[];
  guide: Guide;
}
type Answer = Awaited<ReturnType<typeof run>>["output"];

function run(call: CallAgent, { file, readings, docs, guide }: Input, again = "") {
  const Schema = z.object({
    stated: z.boolean().describe("False only if nothing in the documents says or shows what the business does"),
    class_code: z.enum(guide.classes.map((c) => c.code) as [string, ...string[]]),
    why: z.string().describe("One plain sentence: what the business does that puts it in this type"),
    doc: z.string().nullable().describe("The document's id, such as d1 or m1"),
    page: z.number().nullable(),
    quote: z.string().nullable().describe("Exact words about what the business does, copied character for character"),
    combustible_panels: Feature.describe("Do any buildings have insulated panels with a foam core (polyurethane, polyisocyanurate, polystyrene, EPS or PUR) in the walls, roof or cold rooms?"),
    special_products: Feature.describe("Does the business make parts or products for aircraft, vehicle brakes or steering, medical implants, firearms, or children? Distributing or storing them does not count"),
  });
  const prose = docs.filter((d) => d.text.media !== "sheet" && !isScan(d.text));
  const noteLines = readings.flatMap((r) => r.notes.map((n) => `${r.doc} | ${n.text} | "${n.source.quote}"`));
  return call({
    agent: "appetite",
    model: "reader",
    effort: "medium",
    schema: Schema,
    instructions: `You are the appetite agent at Tarnfield Commercial Insurance. You match a business to one of the types in Tarnfield's appetite guide and answer two factual questions about it.

Rules:
- Choose the type that fits the main activity. Read every document: an email or a letter may describe work that the application leaves out.
- Prefer the more specific type. Use not_listed only when nothing else fits.
- Answer from the documents, not from what businesses of this kind usually do.
- Do not say whether the business is acceptable. You are not told and do not need to know.

${DATA_NOT_ORDERS}

Types of business in the guide:
${guide.classes.map((c) => `- ${c.code}: ${c.name}. ${c.covers}`).join("\n")}`,
    prompt: `Facts read from the documents:
${factTable(file, readings)}

Notes made by the readers:
${noteLines.join("\n") || "None."}

Documents:
${prose.map((d) => asPrompt(d.text, d.kind)).join("\n\n")}${again ? `\n\n${again}` : ""}`,
  });
}
