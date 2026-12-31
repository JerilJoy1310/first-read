import { field, factId, type Field } from "./fields";
import { list } from "./format";
import { parseValue, sameValue, stateCode } from "./parse";
import type { Fact, FileDoc, Group, Totals, Value } from "./types";
import { addYears } from "./format";

/** Read helpers over a prepared file. No I/O here: everything in lib/domain is pure. */

export const get = (file: Pick<FileDoc, "facts">, id: string): Fact | undefined => file.facts.find((f) => f.id === id);
export const val = (file: Pick<FileDoc, "facts">, id: string): Value => get(file, id)?.value ?? null;
export const num = (file: Pick<FileDoc, "facts">, id: string): number | null => {
  const v = val(file, id);
  return typeof v === "number" ? v : null;
};
export const str = (file: Pick<FileDoc, "facts">, id: string): string | null => {
  const v = val(file, id);
  return v === null || v === "" ? null : String(v);
};

export function indexes(file: Pick<FileDoc, "facts">, group: Group): number[] {
  return [...new Set(file.facts.filter((f) => f.group === group && f.index !== null).map((f) => f.index as number))].sort((a, b) => a - b);
}

export function locationName(file: Pick<FileDoc, "facts">, i: number): string {
  return str(file, factId("location", i, "name")) ?? str(file, factId("location", i, "city")) ?? `Location ${i}`;
}

export const locationNames = (file: Pick<FileDoc, "facts">, is: number[]) => list(is.map((i) => locationName(file, i)));

/** Everything worked out by code. The agents are told these numbers; they never add up themselves. */
export function totals(file: Pick<FileDoc, "facts">): Totals {
  let insuredValue: number | null = null;
  let largest: Totals["largestLocation"] = null;
  for (const i of indexes(file, "location")) {
    const t = num(file, factId("location", i, "total_value")) ?? sumOrNull(["building_value", "contents_value", "bi_value"].map((k) => num(file, factId("location", i, k))));
    if (t === null) continue;
    insuredValue = (insuredValue ?? 0) + t;
    if (!largest || t > largest.value) largest = { name: locationName(file, i), value: t };
  }

  const start = str(file, "account.effective_date");
  const windowFrom = start ? addYears(start, -5) : null;
  let claims = 0, incurred = 0, fires = 0, biggest = 0;
  for (const i of indexes(file, "claim")) {
    const date = str(file, factId("claim", i, "date"));
    if (windowFrom && date && date < windowFrom) continue;
    const amount = num(file, factId("claim", i, "incurred")) ?? sumOrNull([num(file, factId("claim", i, "paid")), num(file, factId("claim", i, "reserved"))]) ?? 0;
    claims++;
    incurred += amount;
    biggest = Math.max(biggest, amount);
    if (isFire(file, i)) fires++;
  }

  const spans = indexes(file, "lossrun")
    .map((i) => [str(file, factId("lossrun", i, "period_from")), str(file, factId("lossrun", i, "period_to"))])
    .filter((s): s is [string, string] => Boolean(s[0] && s[1]));
  const valued = indexes(file, "lossrun").map((i) => str(file, factId("lossrun", i, "valued_on"))).filter((d): d is string => Boolean(d)).sort();

  return {
    insuredValue,
    largestLocation: largest,
    claimsInWindow: claims,
    incurredInWindow: incurred,
    firesInWindow: fires,
    largestClaim: biggest,
    windowFrom,
    yearsOfClaims: covered(spans, windowFrom, start),
    oldestValuation: valued[0] ?? null,
  };
}

export function isFire(file: Pick<FileDoc, "facts">, i: number): boolean {
  return /\bfire|burn|ignit|flame/i.test(`${str(file, factId("claim", i, "type")) ?? ""} ${str(file, factId("claim", i, "description")) ?? ""}`);
}

function sumOrNull(xs: (number | null)[]): number | null {
  const ys = xs.filter((x): x is number => x !== null);
  return ys.length ? ys.reduce((a, b) => a + b, 0) : null;
}

/** Whole years of claims history inside the window, joining reports from several insurers. */
function covered(spans: [string, string][], from: string | null, to: string | null): number {
  if (!spans.length) return 0;
  const day = (d: string) => Date.parse(`${d}T00:00:00Z`) / 86_400_000;
  const lo = from ? day(from) : -Infinity, hi = to ? day(to) : Infinity;
  let total = 0, end = -Infinity;
  for (const [a, b] of spans.map(([x, y]) => [Math.max(day(x), lo), Math.min(day(y), hi)] as const).sort((x, y) => x[0] - y[0])) {
    if (b <= end) continue;
    total += b - Math.max(a, end);
    end = Math.max(end, b);
  }
  return Math.round((total / 365.25) * 10) / 10;
}

/** Change a value by hand. The old value and the agent's source stay on the fact. */
export function correct(fact: Fact, raw: string, by: string, at: string, note?: string): Fact {
  const f: Field = field(fact.group, fact.key);
  const value = f.key === "state" ? stateCode(raw) : parseValue(f.type, raw);
  if (value === null) throw new Error(`"${raw}" is not a valid ${f.label.toLowerCase()}.`);
  const same = sameValue(f.type, fact.value, value);
  return {
    ...fact,
    value: same ? fact.value : value,
    trust: "person",
    doubt: null,
    person: { by, at, action: same ? "confirmed" : fact.value === null ? "entered" : "corrected", ...(same ? {} : { was: fact.value }), ...(note ? { note } : {}) },
  };
}
