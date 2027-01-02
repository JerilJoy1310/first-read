import type { FieldType } from "./fields";
import { parseNumber, parseValue } from "./parse";
import type { Source, Trust, Value } from "./types";

/** The text of one document, as code extracted it. Agents are given this same text. */
export interface DocText {
  id: string;
  name: string;
  media: "pdf" | "sheet" | "text" | "image";
  pages: { n: number; text: string; scanned: boolean; tiny?: string }[];
  sheets?: { name: string; rows: (string | number | boolean | null)[][] }[];
}

/**
 * Compare without spaces, case or typographic variants. PDF extraction breaks lines and
 * splits words in ways a person would not notice, so an exact match would be too strict.
 */
export function squash(s: string): string {
  return s
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[\u2018\u2019\u201a\u2032]/g, "'")
    .replace(/[\u201c\u201d\u201e\u2033]/g, '"')
    .replace(/[\u2010-\u2015\u2212]/g, "-")
    .replace(/[\s\u00a0\u200b]+/g, "");
}

/** Find the agent's quote in the document. Returns the page it is on, or null. */
export function locate(doc: DocText, quote: string | undefined | null, page?: number | null): { page: number } | null {
  const q = squash(quote ?? "");
  if (q.length < 1) return null;
  const pages = [...doc.pages].sort((a, b) => Number(b.n === page) - Number(a.n === page));
  for (const p of pages) if (squash(p.text).includes(q)) return { page: p.n };
  return null;
}

export interface Claimed {
  value: Value;
  quote?: string | null;
  page?: number | null;
}

/**
 * The check every reading goes through before anyone sees it.
 * An agent may only state a value if it can point at the words, and code goes and looks.
 */
export function verify(doc: DocText, type: FieldType, c: Claimed): { source: Source; trust: Trust; doubt: string | null } {
  const said = Math.max(1, Math.round(c.page ?? 1));
  const source: Source = { doc: doc.id, page: said, ...(c.quote ? { quote: c.quote } : {}) };
  const page = doc.pages.find((p) => p.n === said) ?? doc.pages[0];
  if (doc.media === "image" || page?.scanned) return { source, trust: "scan", doubt: null };

  const at = locate(doc, c.quote, said);
  if (!at) return { source, trust: "unfound", doubt: "The words the agent quoted are not in this document." };
  source.page = at.page;
  if (!supports(type, c.quote!, c.value)) {
    // On a form an agent may quote the label and forget the answer. If the answer is right under it, take both.
    const more = withAnswer(doc.pages.find((p) => p.n === at.page)!.text, c.quote!);
    if (more && supports(type, more, c.value)) return { source: { ...source, quote: more }, trust: "found", doubt: null };
    return { source, trust: "unfound", doubt: "The words the agent quoted do not contain this value." };
  }
  return { source, trust: "found", doubt: null };
}

/** The quote plus the rest of its line, or the next line if the quote ends one. */
function withAnswer(text: string, quote: string): string | null {
  const words = quote.trim().split(/\s+/).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const m = new RegExp(`${words.join("\\s+")}[^\\S\\n]*(?:\\S[^\\n]*|\\n\\s*[^\\n]+)`, "i").exec(text);
  return m ? m[0].trim() : null;
}

/** Does the quote actually contain the value? Only numbers, dates and years can be tested this way. */
export function supports(type: FieldType, quote: string, value: Value): boolean {
  if (value === null) return true;
  switch (type) {
    case "money":
    case "number":
    case "percent":
    case "miles": {
      const target = Number(value);
      return numbersIn(quote).some((n) => n === target || Math.abs(n - target) <= Math.abs(target) * 0.005) || wordNumber(quote) === target;
    }
    case "year":
      return quote.includes(String(value));
    case "date":
      return parseValue("date", quote) === value || datesIn(quote).includes(String(value)) || looseDate(quote, String(value));
    default:
      return true;
  }
}

export function numbersIn(s: string): number[] {
  const out: number[] = [];
  for (const m of s.replace(/(\d),(?=\d{3}\b)/g, "$1").matchAll(/\d+(?:\.\d+)?\s*(?:thousand|million|billion|mm|bn|k|m)?\b/gi)) {
    const n = parseNumber(m[0]);
    if (n !== null) out.push(n);
  }
  return out;
}

const WORDS = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve"];
const wordNumber = (s: string) => {
  const i = WORDS.findIndex((w) => new RegExp(`\\b${w}\\b`, "i").test(s));
  return i < 0 ? null : i;
};

function datesIn(s: string): string[] {
  return [...s.matchAll(/\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}|[A-Za-z]{3,9}\.?\s+\d{1,2}(?:st|nd|rd|th)?,?\s+\d{4}|\d{4}-\d{2}-\d{2}/g)].map((m) => parseValue("date", m[0])).filter((d): d is string => typeof d === "string");
}

/** "March 1" or "Feb 1" with no year: brokers write emails this way. The year is inferred, the day is checked. */
function looseDate(quote: string, isoDate: string): boolean {
  const m = /([A-Za-z]{3,9})\.?\s+(\d{1,2})\b/.exec(quote);
  if (!m) return false;
  return parseValue("date", `${m[1]} ${m[2]}, ${isoDate.slice(0, 4)}`) === isoDate;
}

const REFUSED = /\b(?:(?:will|would|did|does|is|are|has|have) not (?:be )?(?:renew|renewing|renewed|offer(?:ed)? renewal)|won't renew|(?:declined|refused|chose not) to renew|notice of (?:non-?renewal|cancell?ation)|(?:was|were|been) (?:non-?renewed|cancell?ed by))\b/gi;
const VERB = /\b(?:will|would|did|does|is|are|has|have|won't|declined|refused|chose|notice|was|were|been)\b/i;
const NEGATIVE = /\b(?:no|not|never|any)\b/i;
const INSURER = /\b(?:insurer|carrier|company|policy)\b/i;
/** Where a sentence may stop. */
const ENDS = new Set([".", "?", "!", "\n"]);

/**
 * A statement that an insurer would not renew. An agent may read it as the insurer's business and
 * answer "no" to "was cover refused?", so code looks for the words and has a person check.
 *
 * The words are found first and the sentence is taken from around them, so the time this takes
 * grows with the length of the document and no faster, whatever a broker sends.
 */
export function refusedRenewal(doc: DocText): Source | null {
  for (const p of doc.pages) {
    const text = p.text;
    let done = 0;
    for (const m of text.matchAll(REFUSED)) {
      if (m.index < done) continue; // the same sentence again
      let from = m.index, to = m.index + m[0].length;
      while (from > done && !ENDS.has(text[from - 1])) from--;
      while (to < text.length && !ENDS.has(text[to])) to++;
      if (text[to] === "\n") for (to++; to < text.length && !ENDS.has(text[to]); ) to++; // a sentence can run on to the next line
      done = to;
      const said = text.slice(from, to);
      let next = to;
      while (next < text.length && /\s/.test(text[next])) next++;
      const before = said.slice(0, VERB.exec(said)?.index ?? said.length), no = NEGATIVE.exec(before);
      // a question on a form, or "no insurer has refused to renew"
      if (text[next] === "?" || /\bnever\b/i.test(said) || (no && INSURER.test(before.slice(no.index + no[0].length)))) continue;
      return { doc: doc.id, page: p.n, quote: said.trim() };
    }
  }
  return null;
}
