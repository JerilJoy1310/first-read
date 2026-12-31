import type { Field, FieldType } from "./fields";
import type { Value } from "./types";

/** $18.4m, $84,300, $5,000. The client writes millions this way in its own brief. */
export function money(n: number | null | undefined): string {
  if (n === null || n === undefined || Number.isNaN(n)) return "";
  const a = Math.abs(n);
  if (a >= 1_000_000) {
    const m = n / 1_000_000;
    return `$${trimZero(m.toFixed(a >= 100_000_000 ? 0 : a % 100_000 === 0 ? 1 : 2))}m`;
  }
  return `$${Math.round(n).toLocaleString("en-US")}`;
}

export const moneyExact = (n: number | null | undefined) => (n === null || n === undefined ? "" : `$${Math.round(n).toLocaleString("en-US")}`);

function trimZero(s: string) {
  return s.includes(".") ? s.replace(/0+$/, "").replace(/\.$/, "") : s;
}

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** March 1, 2027 from 2027-03-01. Dates in this product are calendar dates, never instants. */
export function longDate(iso: string | null | undefined): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso ?? "");
  if (!m) return iso ?? "";
  return `${MONTHS[Number(m[2]) - 1]} ${Number(m[3])}, ${m[1]}`;
}

export function shortDate(iso: string | null | undefined): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso ?? "");
  if (!m) return iso ?? "";
  return `${MONTHS[Number(m[2]) - 1].slice(0, 3)} ${Number(m[3])}, ${m[1]}`;
}

/** Moments are shown in Tarnfield's own time on every page. What is sealed, and what is downloaded, keeps UTC. */
const eastern = (parts: Intl.DateTimeFormatOptions) => {
  const f = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", ...parts });
  return (at: string | Date) => f.format(new Date(at)).replace(/\u202f/g, " ");
};
const minute = eastern({ month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
const second = eastern({ hour: "numeric", minute: "2-digit", second: "2-digit" });
/** "Dec 31, 7:49 AM ET" */
export const clock = (at: string | Date) => `${minute(at)} ET`;
/** "7:49:05 AM ET", never split over two lines */
export const timeOf = (at: string | Date) => `${second(at)} ET`.replaceAll(" ", "\u00a0");
/** "December 31, 2026" */
export const dayOf = eastern({ month: "long", day: "numeric", year: "numeric" });

export function show(field: Pick<Field, "type">, value: Value): string {
  if (value === null || value === undefined || value === "") return "";
  switch (field.type as FieldType) {
    case "money":
      return typeof value === "number" ? money(value) : String(value);
    case "date":
      return longDate(String(value));
    case "yesno":
      return value === true || value === "yes" ? "Yes" : value === false || value === "no" ? "No" : value === "partly" ? "Partly" : String(value);
    case "percent":
      return `${value}%`;
    case "miles":
      return `${value} mi`;
    case "number":
      return typeof value === "number" ? value.toLocaleString("en-US") : String(value);
    default:
      return String(value);
  }
}

export function list(items: string[], word = "and"): string {
  if (items.length <= 1) return items[0] ?? "";
  return `${items.slice(0, -1).join(", ")} ${word} ${items[items.length - 1]}`;
}

/** Small slips in what an agent writes: long dashes, doubled spaces, "a owner". */
export const tidy = (s: string) => s.replace(/\s*[\u2014\u2013]\s*/g, ", ").replace(/ {2,}/g, " ").replace(/\ba (?=[aeiou])(?!(?:uni|us[eu]|util|eu|one\b|once|ou))/g, "an ").trim();

export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export function daysBetween(fromIso: string, toIso: string): number {
  return Math.round((Date.parse(`${toIso.slice(0, 10)}T00:00:00Z`) - Date.parse(`${fromIso.slice(0, 10)}T00:00:00Z`)) / 86_400_000);
}

export function addYears(iso: string, years: number): string {
  return `${Number(iso.slice(0, 4)) + years}${iso.slice(4, 10)}`;
}

/** "40 min", "3 h", "2 days": how long something has been waiting. */
export function waiting(ms: number): string {
  const min = Math.max(0, Math.round(ms / 60_000));
  if (min < 1) return "just now";
  if (min < 60) return `${min} min`;
  const h = Math.round(min / 60);
  if (h < 24) return `${h} h`;
  const d = Math.round(h / 24);
  return plural(d, "day");
}
