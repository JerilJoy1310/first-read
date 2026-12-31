import { factId, field } from "./fields";
import { indexes, num, str } from "./file";
import { money, show } from "./format";
import { plain, sameValue } from "./parse";
import type { Fact, FileDoc, Finding, Group, Source, Trust, Value } from "./types";

export type DocKind = "reply" | "application" | "locations" | "claims" | "cover_note" | "email" | "other";

export const KIND_NAME: Record<DocKind, string> = {
  reply: "broker's reply",
  application: "application",
  locations: "schedule of locations",
  claims: "claims report",
  cover_note: "covering note",
  email: "email",
  other: "other document",
};

export interface Cell {
  key: string;
  value: Value;
  source: Source;
  trust: Trust;
  doubt?: string | null;
}

export interface Note {
  text: string;
  kind: "protection" | "concern" | "activity" | "claims" | "other";
  source: Source;
  trust: Trust;
}

/** What one reader agent got out of one document, after code checked its quotes. */
export interface Reading {
  doc: string;
  docName: string;
  kind: DocKind;
  account: Cell[];
  locations: { cells: Cell[] }[];
  /** More about the same locations, from another sheet of the same workbook. */
  details?: { cells: Cell[] }[];
  lossruns: { cells: Cell[]; claims: { cells: Cell[] }[] }[];
  notes: Note[];
  /** Text aimed at software reading the file. */
  instructions: { source: Source; hidden: boolean }[];
  /** Total printed on a spreadsheet, for checking our own sum. */
  printedTotal?: { value: number; source: Source } | null;
}

/** Which document wins when two give the same fact. A newer answer from the broker beats everything. */
const ACCOUNT_ORDER: DocKind[] = ["reply", "application", "email", "cover_note", "locations", "other", "claims"];
const LOCATION_ORDER: DocKind[] = ["reply", "locations", "application", "cover_note", "other", "email", "claims"];

/** Facts where two different values mean somebody is wrong, not that they are worded differently. */
const COMPARED = new Set(["annual_revenue", "payroll", "effective_date", "prior_cancellation", "year_built", "area_sqft", "sprinklers", "building_value", "contents_value", "bi_value", "total_value"]);
/** From a claims report we only trust the insured's name; its premiums are for one policy only. */
const FROM_CLAIMS = new Set(["insured_name"]);

/**
 * Puts the readings of all documents together into one set of facts, and reports every place
 * where the documents disagree. Runs again whenever a document or a reply is added.
 */
export function merge(readings: Reading[], previous: Fact[] = []): { facts: Fact[]; findings: Finding[] } {
  const facts = new Map<string, Fact>();
  const findings: Finding[] = [];
  const nameOf = new Map(readings.map((r) => [r.doc, r]));

  const put = (group: Group, index: number | null, c: Cell) => {
    if (c.value === null) return;
    const id = factId(group, index, c.key);
    const old = facts.get(id);
    if (!old) {
      facts.set(id, { id, group, index, key: c.key, value: c.value, source: c.source, trust: c.trust, doubt: c.doubt ?? null });
      return;
    }
    if (sameValue(field(group, c.key).type, old.value, c.value)) {
      // A second document says the same. Prefer whichever could be checked word for word.
      if (old.trust === "scan" || old.trust === "unfound") Object.assign(old, { source: c.source, trust: c.trust, doubt: c.doubt ?? null });
      return;
    }
    if (c.key === "insured_name" && fuller(String(old.value), String(c.value))) {
      Object.assign(old, { value: c.value, source: c.source, trust: c.trust, doubt: c.doubt ?? null });
      return;
    }
    if (field(group, c.key).type === "text" && !COMPARED.has(c.key)) return;
    old.others = [...(old.others ?? []), { value: c.value, source: c.source, trust: c.trust }];
  };

  for (const r of ordered(readings, ACCOUNT_ORDER)) for (const c of r.account) if (r.kind !== "claims" || FROM_CLAIMS.has(c.key)) put("account", null, c);

  // Locations: the first document that lists them sets the order; the others are matched to it.
  let count = 0;
  for (const r of ordered(readings.filter((x) => x.locations.length), LOCATION_ORDER.filter((k) => k !== "reply"))) {
    const master = count === 0;
    r.locations.forEach((l, n) => {
      const i = master ? n + 1 : matchLocation([...facts.values()], count, l.cells);
      if (i === null) return;
      if (master) count = n + 1;
      for (const c of l.cells) put("location", i, c);
    });
  }
  for (const l of readings.flatMap((r) => r.details ?? [])) {
    const i = matchLocation([...facts.values()], count, l.cells);
    if (i !== null) for (const c of l.cells) put("location", i, c);
  }
  // A reply can only fill in or change a location we already know.
  for (const r of readings.filter((x) => x.kind === "reply")) {
    for (const l of r.locations) {
      const i = matchLocation([...facts.values()], count, l.cells);
      if (i === null) continue;
      for (const c of l.cells) {
        if (c.key === "name") continue; // only used to find the location
        const id = factId("location", i, c.key);
        const old = facts.get(id);
        if (old && c.value !== null && !sameValue(field("location", c.key).type, old.value, c.value)) facts.set(id, { ...old, value: c.value, source: c.source, trust: c.trust, doubt: c.doubt ?? null, others: [{ value: old.value, source: old.source, trust: old.trust }, ...(old.others ?? [])] });
        else put("location", i, c);
      }
    }
  }

  // Claims reports, oldest claim first. The same claim in two reports is counted once.
  const seen = new Set<string>();
  const claims: Cell[][] = [];
  let run = 0;
  for (const r of readings) {
    for (const lr of r.lossruns) {
      run++;
      for (const c of lr.cells) put("lossrun", run, c);
      for (const c of lr.claims) {
        const v = (k: string) => c.cells.find((x) => x.key === k)?.value ?? null;
        const key = `${v("date")}|${v("incurred") ?? v("paid")}`;
        if (seen.has(key)) continue;
        seen.add(key);
        claims.push(c.cells);
      }
    }
  }
  claims.sort((a, b) => String(a.find((c) => c.key === "date")?.value ?? "").localeCompare(String(b.find((c) => c.key === "date")?.value ?? "")));
  claims.forEach((cells, n) => cells.forEach((c) => put("claim", n + 1, c)));

  fillGaps(facts, count);

  // Anything a person typed or confirmed stays as they left it.
  for (const p of previous) if (p.person) facts.set(p.id, p);

  const file = { facts: [...facts.values()] };

  // ---- Where documents disagree
  for (const x of file.facts) {
    if (!x.others?.length || x.person || !COMPARED.has(x.key)) continue;
    if (x.source && nameOf.get(x.source.doc)?.kind === "reply") continue; // the broker has just told us
    const d = field(x.group, x.key);
    const o = x.others[0];
    const from = (s: Source | null) => KIND_NAME[(s && nameOf.get(s.doc)?.kind) || "other"];
    const where = x.group === "location" && x.index !== null ? ` for ${str(file, factId("location", x.index, "name")) ?? str(file, factId("location", x.index, "city")) ?? `location ${x.index}`}` : "";
    findings.push({
      id: `conflict.${x.id}`, kind: "conflict", by: "code", blocking: true, state: "open",
      title: `Two values for ${d.label.toLowerCase()}${where}`,
      detail: `The ${from(x.source)} says ${show(d, x.value)}. The ${from(o.source)} says ${show(d, o.value)}.`,
      sources: [x.source, o.source].filter((s): s is Source => Boolean(s)),
      ask: `which ${d.label.toLowerCase()} is right${where}: ${show(d, x.value)} or ${show(d, o.value)}`,
    });
  }

  const stated = facts.get("account.total_value_stated");
  const sum = indexes(file, "location").reduce((a, i) => a + (num(file, factId("location", i, "total_value")) ?? 0), 0);
  if (stated && typeof stated.value === "number" && sum > 0 && !stated.person && !sameValue("money", stated.value, sum)) {
    const src = facts.get(factId("location", 1, "total_value"))?.source;
    findings.push({
      id: "conflict.total_value", kind: "conflict", by: "code", blocking: true, state: "open",
      title: "The insured values do not add up",
      detail: `The ${KIND_NAME[nameOf.get(stated.source!.doc)?.kind ?? "other"]} gives ${money(stated.value)} in total. The locations add up to ${money(sum)}.`,
      sources: [stated.source, src].filter((s): s is Source => Boolean(s)),
      ask: `which total insured value is right: ${money(stated.value)} or ${money(sum)}`,
    });
  }
  const places = facts.get("account.locations_count");
  if (places && typeof places.value === "number" && count > 0 && !places.person && places.value !== count) {
    findings.push({
      id: "conflict.locations_count", kind: "conflict", by: "code", blocking: true, state: "open",
      title: `${places.value} locations stated, ${count} listed`,
      detail: `The ${KIND_NAME[nameOf.get(places.source!.doc)?.kind ?? "other"]} says there are ${places.value} locations. The schedule lists ${count}.`,
      sources: [places.source, facts.get(factId("location", 1, "name"))?.source ?? facts.get(factId("location", 1, "address"))?.source].filter((s): s is Source => Boolean(s)),
      ask: `whether there are ${places.value} locations or ${count}. If ${places.value}, please send details of the ${places.value > count ? "missing" : "extra"} ${Math.abs(places.value - count) === 1 ? "one" : "ones"}`,
    });
  }
  for (const r of readings) {
    if (!r.printedTotal || !sum || sameValue("money", r.printedTotal.value, sum) || r.kind !== "locations") continue;
    findings.push({ id: `conflict.printed_total.${r.doc}`, kind: "conflict", by: "code", blocking: true, state: "open", title: "The schedule's own total is wrong", detail: `The schedule prints ${money(r.printedTotal.value)} but its rows add up to ${money(sum)}.`, sources: [r.printedTotal.source], ask: `a corrected schedule. The rows add up to ${money(sum)}, not ${money(r.printedTotal.value)}` });
  }
  for (const r of readings) {
    r.instructions.slice(0, 1).forEach((x) =>
      findings.push({
        id: `instruction.${r.doc}`, kind: "instruction", by: x.hidden ? "code" : "agent", blocking: false, state: "open",
        title: x.hidden ? "Hidden text aimed at the software" : "Text aimed at the software",
        detail: `${r.docName} contains ${x.hidden ? "text too small to read that tries" : "a passage that tries"} to tell the software what to conclude. It was ignored. Ask yourself why it is there.`,
        sources: [x.source], ask: null,
      }),
    );
  }
  return { facts: file.facts, findings };
}

function ordered(readings: Reading[], order: DocKind[]): Reading[] {
  return readings.filter((r) => order.includes(r.kind)).sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind));
}

/** Same street, or same city when only one location is there, or the same name. */
function matchLocation(facts: Fact[], count: number, cells: Cell[]): number | null {
  const v = (k: string) => {
    const x = cells.find((c) => c.key === k)?.value;
    return x === null || x === undefined ? "" : plain(String(x));
  };
  const at = (i: number, k: string) => plain(String(facts.find((f) => f.id === factId("location", i, k))?.value ?? ""));
  const all = Array.from({ length: count }, (_, n) => n + 1);
  const street = v("address");
  const byStreet = street ? all.filter((i) => at(i, "address") && (street.includes(at(i, "address")) || at(i, "address").includes(street))) : [];
  if (byStreet.length === 1) return byStreet[0];
  for (const k of ["name", "city"]) {
    const x = v(k);
    if (!x) continue;
    const hit = all.filter((i) => [at(i, "name"), at(i, "city")].some((y) => y && (y === x || x.includes(y) || y.includes(x))));
    if (hit.length === 1) return hit[0];
  }
  return null;
}

/** "North Fork" in an email is North Fork Millwork LLC in the application. */
const fuller = (short: string, long: string) => long.length > short.length && plain(long).startsWith(plain(short));

/** Small sums and names that a person would fill in without thinking. Marked as worked out by code. */
function fillGaps(facts: Map<string, Fact>, count: number) {
  const n = (id: string) => (typeof facts.get(id)?.value === "number" ? (facts.get(id)!.value as number) : null);
  for (let i = 1; i <= count; i++) {
    const id = (k: string) => factId("location", i, k);
    if (n(id("total_value")) === null) {
      const parts = ["building_value", "contents_value", "bi_value"].map((k) => n(id(k))).filter((x): x is number => x !== null);
      if (parts.length) facts.set(id("total_value"), { id: id("total_value"), group: "location", index: i, key: "total_value", value: parts.reduce((a, b) => a + b, 0), source: facts.get(id("building_value"))?.source ?? null, trust: "worked_out" });
    }
    const city = facts.get(id("city"));
    const name = facts.get(id("name"));
    if (city?.value && (!name?.value || /^(\d+|loc(ation)?\s*\d*|site\s*\d*)$/i.test(String(name.value)))) facts.set(id("name"), { ...city, id: id("name"), key: "name" });
  }
  // "Stock spoiled, omaha": a report typed in capitals loses its place names when it is put in ordinary letters.
  const places = [...facts.values()].filter((f) => f.group === "location" && (f.key === "city" || f.key === "name")).map((f) => String(f.value)).filter((p) => /^[A-Z][\w .'-]{3,}$/.test(p));
  for (const [id, f] of facts) {
    if (f.group === "claim" && f.key === "description") facts.set(id, { ...f, value: places.reduce((t, p) => t.replace(new RegExp(`\\b${p.replace(/\./g, "\\.")}\\b`, "gi"), p), String(f.value)) });
  }
  for (const x of [...facts.values()].filter((y) => y.group === "claim" && y.key === "date")) {
    const id = (k: string) => factId("claim", x.index, k);
    if (n(id("incurred")) === null && n(id("paid")) !== null) facts.set(id("incurred"), { id: id("incurred"), group: "claim", index: x.index, key: "incurred", value: (n(id("paid")) ?? 0) + (n(id("reserved")) ?? 0), source: facts.get(id("paid"))!.source, trust: "worked_out" });
  }
}

/** Facts a person should look at before anyone relies on them. */
export function toCheck(file: Pick<FileDoc, "facts">, required: { account: string[]; location: string[] }): Fact[] {
  const matters = new Set([...required.account.map((k) => `account.${k}`), ...required.location.map((k) => `location.${k}`), "location.total_value", "claim.incurred", "claim.date", "lossrun.valued_on"]);
  return file.facts.filter((x) => !x.person && (x.trust === "unfound" || Boolean(x.doubt)) && matters.has(`${x.group}.${x.key}`));
}
