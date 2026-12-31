import type { FieldType } from "./fields";
import type { Value } from "./types";

/**
 * Turns what a document says into a typed value. Used on every value an agent or a
 * spreadsheet gives us, so that "$31.5M", "31,500,000" and 31500000 are the same number.
 * Returns null when the text does not hold a value of that type.
 */
export function parseValue(type: FieldType, raw: unknown): Value {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === "string") {
    const t = raw.trim();
    if (!t || /^(n\/?a|tbc|tbd|tba|unknown|not (stated|given|provided|known)|none given|\?+|-+|—|null)$/i.test(t)) return null;
    raw = t;
  }
  switch (type) {
    case "money":
    case "number":
    case "percent":
    case "miles":
      return parseNumber(raw);
    case "year": {
      const m = /(1[6-9]\d{2}|20\d{2})/.exec(String(raw));
      return m ? Number(m[1]) : null;
    }
    case "date":
      return parseDate(raw);
    case "yesno":
      return parseYesNo(raw);
    default:
      return String(raw);
  }
}

export function parseNumber(raw: unknown): number | null {
  if (typeof raw === "number") return Number.isFinite(raw) ? raw : null;
  const s = String(raw).replace(/,/g, "").replace(/US\$|USD|\$/gi, "").trim();
  const m = /(-?\d+(?:\.\d+)?)\s*(thousand|million|billion|mm|k|m|bn)?\b/i.exec(s);
  if (!m) return null;
  const mult = { thousand: 1e3, k: 1e3, million: 1e6, mm: 1e6, m: 1e6, billion: 1e9, bn: 1e9 }[(m[2] ?? "").toLowerCase()] ?? 1;
  return Math.round(Number(m[1]) * mult * 100) / 100;
}

const MONTH = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 } as Record<string, number>;
const iso = (y: number, m: number, d: number) => (m >= 1 && m <= 12 && d >= 1 && d <= 31 ? `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}` : null);

/** US order for slashed dates, because the brokers are American. */
export function parseDate(raw: unknown): string | null {
  if (raw instanceof Date) return raw.toISOString().slice(0, 10);
  const s = String(raw);
  let m = /(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s);
  if (m) return iso(+m[1], +m[2], +m[3]);
  m = /(\d{1,2})[/.-](\d{1,2})[/.-](\d{4}|\d{2})\b/.exec(s);
  if (m) return iso(m[3].length === 2 ? 2000 + +m[3] : +m[3], +m[1], +m[2]);
  m = /([A-Za-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})/.exec(s);
  if (m && MONTH[m[1].slice(0, 3).toLowerCase()]) return iso(+m[3], MONTH[m[1].slice(0, 3).toLowerCase()], +m[2]);
  m = /(\d{1,2})\s+([A-Za-z]{3,9})\.?,?\s+(\d{4})/.exec(s);
  if (m && MONTH[m[2].slice(0, 3).toLowerCase()]) return iso(+m[3], MONTH[m[2].slice(0, 3).toLowerCase()], +m[1]);
  return null;
}

/** "February 20", "20 Feb" or "2/20": a day the writer gave without a year. Null when there is a year. */
export function dayWithoutYear(raw: unknown): { month: number; day: number } | null {
  const s = String(raw);
  const month = (w: string) => MONTH[w.slice(0, 3).toLowerCase()];
  for (const m of s.matchAll(/([A-Za-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?\b(,?\s+'?\d{2,4}\b)?/g)) if (month(m[1]) && MONTH_NAME.test(m[1])) return m[3] ? null : { month: month(m[1]), day: +m[2] };
  for (const m of s.matchAll(/\b(\d{1,2})(?:st|nd|rd|th)?\s+(?:of\s+)?([A-Za-z]{3,9})\b\.?(,?\s+'?\d{2,4}\b)?/g)) if (month(m[2]) && MONTH_NAME.test(m[2])) return m[3] ? null : { month: month(m[2]), day: +m[1] };
  const m = /(?<![\d/.-])(\d{1,2})\/(\d{1,2})(\/\d{2,4})?(?![\d/])/.exec(s);
  return m && !m[3] && +m[1] <= 12 && +m[2] <= 31 ? { month: +m[1], day: +m[2] } : null;
}
const MONTH_NAME = /^(jan(uary)?|feb(ruary)?|mar(ch)?|apr(il)?|may|june?|july?|aug(ust)?|sept?(ember)?|oct(ober)?|nov(ember)?|dec(ember)?)$/i;

/** The next time that day comes round after the email arrived. A start date up to a month back is taken as this year's. */
export function nextDay(d: { month: number; day: number }, received: string): string | null {
  const earliest = new Date(Date.parse(`${received.slice(0, 10)}T00:00:00Z`) - 31 * 86_400_000).toISOString().slice(0, 10);
  const y = Number(earliest.slice(0, 4));
  const real = (x: string | null) => x !== null && !Number.isNaN(Date.parse(x)) && new Date(x).toISOString().startsWith(x);
  return [y, y + 1, y + 2, y + 3].map((x) => iso(x, d.month, d.day)).find((x) => real(x) && x! >= earliest) ?? null;
}

/** "partly" is for sprinklers that protect only some of a building. A percentage, as text or as a cell, counts too. */
export function parseYesNo(raw: unknown): "yes" | "no" | "partly" | null {
  if (typeof raw === "boolean") return raw ? "yes" : "no";
  const s = String(raw).trim().toLowerCase();
  const share = /^(\d+(?:\.\d+)?)\s*(%?)$/.exec(s);
  if (share) {
    const n = share[2] || Number(share[1]) > 1 ? Number(share[1]) / 100 : Number(share[1]);
    return n <= 0 ? "no" : n >= 0.995 ? "yes" : "partly";
  }
  if (/^(part|partly|partial|partially|some)\b/.test(s)) return "partly";
  if (/^(y|yes|true|full|fully|wet|dry)\b/.test(s)) return "yes";
  if (/^(n|no|none|false|nil|not)\b/.test(s)) return "no";
  return null;
}

const STATES = "Alabama AL,Alaska AK,Arizona AZ,Arkansas AR,California CA,Colorado CO,Connecticut CT,Delaware DE,District of Columbia DC,Florida FL,Georgia GA,Hawaii HI,Idaho ID,Illinois IL,Indiana IN,Iowa IA,Kansas KS,Kentucky KY,Louisiana LA,Maine ME,Maryland MD,Massachusetts MA,Michigan MI,Minnesota MN,Mississippi MS,Missouri MO,Montana MT,Nebraska NE,Nevada NV,New Hampshire NH,New Jersey NJ,New Mexico NM,New York NY,North Carolina NC,North Dakota ND,Ohio OH,Oklahoma OK,Oregon OR,Pennsylvania PA,Rhode Island RI,South Carolina SC,South Dakota SD,Tennessee TN,Texas TX,Utah UT,Vermont VT,Virginia VA,Washington WA,West Virginia WV,Wisconsin WI,Wyoming WY";
const CODE = new Map(STATES.split(",").flatMap((s) => [[s.slice(0, -3).toLowerCase(), s.slice(-2)], [s.slice(-2).toLowerCase(), s.slice(-2)]] as [string, string][]));

/** "Ohio", "ohio" and "OH" are all OH. The guide's list of closed states is useless otherwise. */
export const stateCode = (v: unknown): string | null => CODE.get(String(v).replace(/\./g, "").trim().toLowerCase()) ?? null;

/**
 * Limits outside which a value is a misreading, whatever the quote says: a letter's date taken for
 * the age of the business, a zip code for a floor area. Better a gap a person can see than nonsense.
 */
export function plausible(key: string, type: FieldType, v: Value, year: number): boolean {
  if (type === "year") return Number(v) >= 1700 && Number(v) <= year + 3;
  if (type === "percent") return Number(v) >= 0 && Number(v) <= 100;
  if (type === "miles") return Number(v) >= 0 && Number(v) <= 1500;
  if (type === "money") return Number(v) >= 0 && Number(v) < 1e11;
  if (key === "years_in_business") return Number(v) >= 0 && Number(v) <= 300;
  if (key === "stories") return Number(v) >= 1 && Number(v) <= 110;
  if (key === "locations_count") return Number(v) >= 1 && Number(v) <= 2000;
  if (type === "number") return Number(v) >= 0;
  return true;
}

const SMALL = new Set(["and", "of", "the", "for", "at", "in", "on", "de"]);
const KEEP = new Set(["LLC", "LLP", "LP", "PLC", "USA", "US", "NA", "II", "III", "IV", "NE", "NW", "SE", "SW", "RV", "HVAC", "CNC", "DC", "PO"]);

/** Forms and claims reports are often typed in capitals. Easier to read in ordinary letters; the quote keeps the original. */
export function calm(s: string, as: "name" | "sentence"): string {
  if (/[a-z]/.test(s) || !/[A-Z]{4}|[A-Z]{2}.*\s.*[A-Z]{2}/.test(s)) return s;
  if (as === "sentence") return /[A-Z]{4}/.test(s) ? s.charAt(0) + s.slice(1).toLowerCase() : s;
  return s.replace(/[A-Z]+/g, (w, at: number) => {
    const before = s[at - 1] ?? " ";
    if (/\d/.test(before)) return w.toLowerCase(); // 12TH
    if (KEEP.has(w) || (w.length === 2 && /,\s*$/.test(s.slice(0, at)))) return w; // a state code after a comma
    if (at > 0 && SMALL.has(w.toLowerCase())) return w.toLowerCase();
    return before === "'" && w.length === 1 ? w.toLowerCase() : w.charAt(0) + w.slice(1).toLowerCase();
  });
}

/** Same meaning, allowing for rounding in money and case and punctuation in text. */
export function sameValue(type: FieldType, a: Value, b: Value): boolean {
  if (a === null || b === null) return a === b;
  if (type === "money" || type === "number" || type === "percent" || type === "miles") {
    const x = Number(a), y = Number(b);
    return x === y || Math.abs(x - y) <= Math.max(Math.abs(x), Math.abs(y)) * 0.005;
  }
  if (type === "text") return plain(String(a)) === plain(String(b));
  return String(a) === String(b);
}

const SHORT: [RegExp, string][] = [
  [/\bstreet\b/g, "st"], [/\bavenue\b/g, "ave"], [/\broad\b/g, "rd"], [/\bdrive\b/g, "dr"], [/\bboulevard\b/g, "blvd"], [/\bplace\b/g, "pl"], [/\bwest\b/g, "w"], [/\beast\b/g, "e"], [/\bnorth\b/g, "n"], [/\bsouth\b/g, "s"],
];

/** Lower case, no punctuation, common address words shortened. For comparing, never for showing. */
export function plain(s: string): string {
  let t = s.toLowerCase().replace(/&/g, " and ").replace(/[^a-z0-9 ]+/g, " ");
  for (const [re, to] of SHORT) t = t.replace(re, to);
  return t.replace(/\s+/g, " ").trim();
}

/** Company name without its legal ending, for matching the same business from two brokers. */
export function bareName(s: string): string {
  return plain(s).replace(/\b(inc|llc|ltd|corp|corporation|company|co|lp|llp|group|holdings|the)\b/g, "").replace(/\s+/g, " ").trim();
}
