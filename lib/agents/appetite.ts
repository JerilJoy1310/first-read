import { z } from "zod";
import { verify, type DocText } from "../domain/evidence";
import type { Guide } from "../domain/guide";
import type { DocKind, Reading } from "../domain/merge";
import type { Business, FileDoc, Source, Trust } from "../domain/types";
import { asPrompt, DATA_NOT_ORDERS, isScan } from "./documents";
import type { CallAgent } from "./model";
import { factTable } from "./view";

const Feature = z.object({
  answer: z.enum(["yes", "no", "not_stated"]).describe("no: only if a document says so or the materials and activities it describes clearly rule it out. not_stated: nothing in the documents bears on it"),
  why: z.string().describe("One plain sentence for the underwriter, stating what the document says. No reference to this question"),
  doc: z.string().nullable(),
  page: z.number().nullable(),
  quote: z.string().nullable().describe("Exact words, copied character for character. Required for yes"),
});

/**
 * The part of the appetite check that needs reading rather than arithmetic: which of the guide's
 * types of business this is, and whether the documents describe two things the guide cares about.
 * It is not told which types are open or closed, so it has no reason to lean either way.
 */
export async function appetiteAgent(call: CallAgent, input: { file: Pick<FileDoc, "facts">; readings: Reading[]; docs: { text: DocText; kind: DocKind }[]; guide: Guide }): Promise<Omit<Awaited<ReturnType<typeof run>>, "output"> & { output: Business | null }> {
  const r = await run(call, input);
  const { docs, guide } = input;
  const o = r.output;
  const byId = new Map(docs.map((d) => [d.text.id, d.text]));
  const cite = (doc: string | null, page: number | null, quote: string | null): { source: Source | null; trust: Trust } => {
    const d = doc ? byId.get(doc) : null;
    if (!d || !quote) return { source: null, trust: "unfound" };
    const v = verify(d, "text", { value: quote, quote, page });
    return { source: v.source, trust: v.trust };
  };
  const feature = (f: z.infer<typeof Feature>) => {
    const c = cite(f.doc, f.page, f.quote);
    // A yes sends the file down a different path, so it counts only if the words are really there.
    const answer = f.answer === "yes" && c.trust === "unfound" ? ("not_stated" as const) : f.answer;
    return { answer, why: f.why, source: c.trust === "unfound" ? null : c.source, trust: c.trust };
  };
  if (!o.stated) return { ...r, output: null };
  const c = cite(o.doc, o.page, o.quote);
  return {
    ...r,
    output: {
      classCode: o.class_code,
      className: guide.classes.find((x) => x.code === o.class_code)?.name ?? "Not in the guide",
      why: o.why,
      source: c.trust === "unfound" ? null : c.source,
      trust: c.trust,
      features: { combustible_panels: feature(o.combustible_panels), special_products: feature(o.special_products) },
    },
  };
}

function run(call: CallAgent, { file, readings, docs, guide }: { file: Pick<FileDoc, "facts">; readings: Reading[]; docs: { text: DocText; kind: DocKind }[]; guide: Guide }) {
  const Schema = z.object({
    stated: z.boolean().describe("False only if nothing in the documents says or shows what the business does"),
    class_code: z.enum(guide.classes.map((c) => c.code) as [string, ...string[]]),
    why: z.string().describe("One plain sentence: what the business does that puts it in this type"),
    doc: z.string().nullable(),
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
${prose.map((d) => asPrompt(d.text, d.kind)).join("\n\n")}`,
  });
}
