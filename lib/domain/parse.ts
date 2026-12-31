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

export function parseYesNo(raw: unknown): "yes" | "no" | null {
  if (typeof raw === "boolean") return raw ? "yes" : "no";
  const s = String(raw).trim().toLowerCase();
  if (/^(y|yes|true|full|fully|100%|wet|dry)\b/.test(s)) return "yes";
  if (/^(n|no|none|false|0%|nil|not)\b/.test(s)) return "no";
  return null;
}

const STATES = "Alabama AL,Alaska AK,Arizona AZ,Arkansas AR,California CA,Colorado CO,Connecticut CT,Delaware DE,District of Columbia DC,Florida FL,Georgia GA,Hawaii HI,Idaho ID,Illinois IL,Indiana IN,Iowa IA,Kansas KS,Kentucky KY,Louisiana LA,Maine ME,Maryland MD,Massachusetts MA,Michigan MI,Minnesota MN,Mississippi MS,Missouri MO,Montana MT,Nebraska NE,Nevada NV,New Hampshire NH,New Jersey NJ,New Mexico NM,New York NY,North Carolina NC,North Dakota ND,Ohio OH,Oklahoma OK,Oregon OR,Pennsylvania PA,Rhode Island RI,South Carolina SC,South Dakota SD,Tennessee TN,Texas TX,Utah UT,Vermont VT,Virginia VA,Washington WA,West Virginia WV,Wisconsin WI,Wyoming WY";
const CODE = new Map(STATES.split(",").flatMap((s) => [[s.slice(0, -3).toLowerCase(), s.slice(-2)], [s.slice(-2).toLowerCase(), s.slice(-2)]] as [string, string][]));

/** "Ohio", "ohio" and "OH" are all OH. The guide's list of closed states is useless otherwise. */
export const stateCode = (v: unknown): string | null => CODE.get(String(v).replace(/\./g, "").trim().toLowerCase()) ?? null;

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
