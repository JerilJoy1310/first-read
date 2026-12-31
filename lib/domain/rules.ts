import { factId, field } from "./fields";
import { indexes, isFire, locationName, locationNames, num, str, totals } from "./file";
import { paramText, type Guide, type Rule, type RuleId } from "./guide";
import { daysBetween, list, longDate, money, plural } from "./format";
import { atLevel } from "./people";
import type { Check, CheckStatus, Decision, FileDoc, Missing, Triage } from "./types";

/**
 * The rules engine. Plain code, no model.
 *
 * Agents turn documents into facts. This turns facts into what the guide says about them.
 * The same facts and the same guide always give the same answer, which is what makes it
 * possible to show a regulator why a file was treated the way it was.
 */

type Input = Pick<FileDoc, "facts" | "business" | "findings">;
type Result = { status: CheckStatus; found: string; refs?: string[]; outcome?: Check["outcome"] };

const COASTAL = new Set(["TX", "LA", "MS", "AL", "FL", "GA", "SC", "NC", "VA", "MD", "DE", "NJ", "NY", "CT", "RI", "MA", "NH", "ME"]);
const f = (i: number, key: string) => factId("location", i, key);

const RULES: Record<RuleId, (file: Input, rule: Rule, guide: Guide, today: string) => Result> = {
  A1: (file, _r, guide) => {
    const b = file.business;
    const c = b && guide.classes.find((x) => x.code === b.classCode);
    if (!b || !c) return { status: "unknown", found: "The documents do not say what the business does." };
    const refs = ["account.operations"];
    if (c.appetite === "write") return { status: "pass", found: `${c.name} is open.`, refs };
    if (c.appetite === "decline") return { status: "hit", outcome: "decline", found: `${c.name} is closed.`, refs };
    return { status: "hit", outcome: "refer", found: c.code === "not_listed" ? "This type of business is not in the guide." : `${c.name} needs a senior underwriter.`, refs };
  },

  A2: (file, r) => {
    const closed = r.params.closed as string[];
    const locs = indexes(file, "location");
    const known = locs.filter((i) => str(file, f(i, "state")));
    const bad = known.filter((i) => closed.includes(str(file, f(i, "state"))!.toUpperCase()));
    const refs = known.map((i) => f(i, "state"));
    if (bad.length) return { status: "hit", found: `${locationNames(file, bad)} ${bad.length > 1 ? "are" : "is"} in a closed state (${[...new Set(bad.map((i) => str(file, f(i, "state"))))].join(", ")}).`, refs: bad.map((i) => f(i, "state")) };
    if (!known.length) return { status: "unknown", found: "No location gives a state." };
    return { status: "pass", found: `Every location is in an open state (${[...new Set(known.map((i) => str(file, f(i, "state"))))].join(", ")}).`, refs };
  },

  A3: (file, r) => {
    const t = totals(file).insuredValue;
    if (t === null) return { status: "unknown", found: "No insured values given." };
    const max = r.params.maxTotal as number;
    return { status: t > max ? "hit" : "pass", found: `${money(t)} in total.`, refs: indexes(file, "location").map((i) => f(i, "total_value")) };
  },

  P1: (file, r, _g, today) => {
    const before = r.params.builtBefore as number, within = r.params.roofYears as number, year = Number(today.slice(0, 4));
    const locs = indexes(file, "location");
    if (!locs.length) return { status: "unknown", found: "No locations given." };
    const old = locs.filter((i) => (num(file, f(i, "year_built")) ?? 9999) < before);
    const bad = old.filter((i) => (num(file, f(i, "roof_year")) ?? 0) < year - within);
    if (bad.length) return { status: "hit", refs: bad.flatMap((i) => [f(i, "year_built"), f(i, "roof_year")]), found: bad.map((i) => `${locationName(file, i)} was built in ${num(file, f(i, "year_built"))} and ${num(file, f(i, "roof_year")) ? `its roof dates from ${num(file, f(i, "roof_year"))}` : "the roof year is not given"}.`).join(" ") };
    const blank = locs.filter((i) => num(file, f(i, "year_built")) === null);
    if (blank.length) return { status: "unknown", refs: blank.map((i) => f(i, "year_built")), found: `Year built not given for ${locationNames(file, blank)}.` };
    if (old.length) return { status: "pass", refs: old.flatMap((i) => [f(i, "year_built"), f(i, "roof_year")]), found: old.map((i) => `${locationName(file, i)} was built in ${num(file, f(i, "year_built"))}, and its roof was replaced in ${num(file, f(i, "roof_year"))}.`).join(" ") };
    const oldest = Math.min(...locs.map((i) => num(file, f(i, "year_built"))!));
    return { status: "pass", refs: locs.map((i) => f(i, "year_built")), found: locs.length > 1 ? `The oldest building dates from ${oldest}.` : `Built in ${oldest}.` };
  },

  P2: (file, r) => {
    const over = r.params.overSqft as number;
    const locs = indexes(file, "location");
    if (!locs.length) return { status: "unknown", found: "No locations given." };
    const area = (i: number) => num(file, f(i, "area_sqft"));
    const spr = (i: number) => str(file, f(i, "sprinklers"));
    const bad = locs.filter((i) => (area(i) ?? 0) > over && spr(i) !== null && spr(i) !== "yes");
    if (bad.length) {
      const name = (i: number) => `${locationName(file, i)} (${area(i)!.toLocaleString("en-US")} sq ft)`;
      const none = bad.filter((i) => spr(i) === "no"), some = bad.filter((i) => spr(i) !== "no");
      const say = [none.length ? `${none.map(name).join(" and ")} ${none.length > 1 ? "have" : "has"} no sprinklers.` : "", some.length ? `${some.map(name).join(" and ")} ${some.length > 1 ? "have" : "has"} sprinklers in only part of the building.` : ""];
      return { status: "hit", refs: bad.flatMap((i) => [f(i, "sprinklers"), f(i, "area_sqft")]), found: say.filter(Boolean).join(" ") };
    }
    const blank = locs.filter((i) => spr(i) === null && (area(i) === null || area(i)! > over));
    if (blank.length) return { status: "unknown", refs: blank.map((i) => f(i, "sprinklers")), found: `Sprinklers not stated for ${locationNames(file, blank)}.` };
    const all = locs.every((i) => spr(i) === "yes");
    return { status: "pass", refs: locs.map((i) => f(i, "sprinklers")), found: all ? (locs.length > 1 ? "Every building has sprinklers." : "The building has sprinklers.") : `Every building over ${paramText("overSqft", over)} square feet has sprinklers.` };
  },

  P3: (file) => {
    const x = file.business?.features.combustible_panels;
    if (x?.answer === "yes") return { status: "hit", found: x.why, refs: ["feature.combustible_panels"] };
    if (file.business?.classCode === "cold_storage" && x?.answer !== "no") return { status: "unknown", found: "The documents do not say what the insulated panels are made of.", refs: [] };
    return { status: "pass", found: x?.answer === "no" ? x.why : "Nothing in the documents points to foam-core panels." };
  },

  P4: (file, r) => {
    const top = totals(file).largestLocation;
    if (!top) return { status: "unknown", found: "No insured values given." };
    return { status: top.value > (r.params.maxLocation as number) ? "hit" : "pass", found: `The largest location is ${top.name}, ${money(top.value)}.`, refs: indexes(file, "location").filter((i) => locationName(file, i) === top.name).map((i) => f(i, "total_value")) };
  },

  P5: (file, r) => {
    const miles = r.params.miles as number;
    const locs = indexes(file, "location");
    if (!locs.length) return { status: "unknown", found: "No locations given." };
    const coastal = locs.filter((i) => COASTAL.has((str(file, f(i, "state")) ?? "").toUpperCase()));
    const near = coastal.filter((i) => (num(file, f(i, "coast_miles")) ?? Infinity) <= miles);
    if (near.length) return { status: "hit", refs: near.map((i) => f(i, "coast_miles")), found: `${near.map((i) => `${locationName(file, i)} is ${num(file, f(i, "coast_miles"))} miles from the coast`).join(" and ")}.` };
    const blank = coastal.filter((i) => num(file, f(i, "coast_miles")) === null);
    if (blank.length) return { status: "unknown", refs: blank.map((i) => f(i, "coast_miles")), found: `Distance to the coast not known for ${locationNames(file, blank)}.` };
    if (!coastal.length) return { status: "pass", found: "No location is in a coastal state." };
    const closest = Math.min(...coastal.map((i) => num(file, f(i, "coast_miles"))!));
    return { status: "pass", refs: coastal.map((i) => f(i, "coast_miles")), found: `The closest building is ${closest} miles from the coast.` };
  },

  P6: (file) => {
    const locs = indexes(file, "location");
    const zone = (i: number) => str(file, f(i, "flood_zone"));
    const bad = locs.filter((i) => /^[AV]/i.test(zone(i) ?? ""));
    if (bad.length) return { status: "hit", refs: bad.map((i) => f(i, "flood_zone")), found: `${bad.map((i) => `${locationName(file, i)} is in zone ${zone(i)}`).join(" and ")}.` };
    const blank = locs.filter((i) => !zone(i));
    if (!locs.length || blank.length) return { status: "unknown", refs: blank.map((i) => f(i, "flood_zone")), found: blank.length ? `Flood zone not known for ${locationNames(file, blank)}.` : "No locations given." };
    return { status: "pass", refs: locs.map((i) => f(i, "flood_zone")), found: "No building is in a high-risk zone." };
  },

  P7: (file, r) => {
    const min = r.params.minPerSqft as number;
    const locs = indexes(file, "location");
    const rate = (i: number) => {
      const b = num(file, f(i, "building_value")), a = num(file, f(i, "area_sqft"));
      return b && a ? b / a : null;
    };
    const known = locs.filter((i) => rate(i) !== null);
    if (!known.length) return { status: "unknown", found: "Not enough to work out a value per square foot." };
    const low = known.filter((i) => rate(i)! < min);
    const refs = (is: number[]) => is.flatMap((i) => [f(i, "building_value"), f(i, "area_sqft")]);
    if (low.length) return { status: "hit", refs: refs(low), found: `${low.map((i) => `${locationName(file, i)} is insured for $${Math.round(rate(i)!)} per square foot`).join(" and ")}.` };
    return { status: "pass", refs: refs(known), found: known.length > 1 ? `The lowest is $${Math.round(Math.min(...known.map((i) => rate(i)!)))} per square foot.` : `$${Math.round(rate(known[0])!)} per square foot.` };
  },

  G1: (file) => {
    const x = file.business?.features.special_products;
    if (x?.answer === "yes") return { status: "hit", found: x.why, refs: ["feature.special_products"] };
    return { status: "pass", found: x?.answer === "no" ? x.why : "No special products are mentioned." };
  },

  G2: (file, r) => {
    const share = num(file, "account.alcohol_share");
    if (share !== null) return { status: share > (r.params.maxShare as number) ? "hit" : "pass", found: `Alcohol is ${share}% of revenue.`, refs: ["account.alcohol_share"] };
    if (["hotel", "restaurant", "nightclub"].includes(file.business?.classCode ?? "")) return { status: "unknown", found: "Alcohol sales are not stated." };
    return { status: "pass", found: "Not a business that sells alcohol." };
  },

  C1: (file, r) => {
    if (!indexes(file, "lossrun").length) return NO_CLAIMS;
    const t = totals(file);
    return { status: t.claimsInWindow >= (r.params.count as number) ? "hit" : "pass", refs: claimRefs(file, () => true), found: t.claimsInWindow ? `${plural(t.claimsInWindow, "claim")} in five years, ${money(t.incurredInWindow)} in all.` : "No claims in five years." };
  },

  C2: (file, r) => {
    if (!indexes(file, "lossrun").length) return NO_CLAIMS;
    const t = totals(file);
    const amount = r.params.amount as number;
    if (!t.claimsInWindow) return { status: "pass", found: "No claims in five years." };
    const over = t.largestClaim > amount;
    return { status: over ? "hit" : "pass", refs: claimRefs(file, (i) => (num(file, factId("claim", i, "incurred")) ?? 0) === t.largestClaim, "incurred"), found: over ? `One claim cost ${money(t.largestClaim)}.` : `The largest claim was ${money(t.largestClaim)}.` };
  },

  C3: (file, r) => {
    if (!indexes(file, "lossrun").length) return NO_CLAIMS;
    const t = totals(file);
    const fires = inWindow(file, t.windowFrom).filter((i) => isFire(file, i));
    const refs = fires.map((i) => factId("claim", i, "description"));
    if (!fires.length) return { status: "pass", found: "No fires in five years." };
    const say = list(fires.map((i) => `${longDate(str(file, factId("claim", i, "date")))} (${money(num(file, factId("claim", i, "incurred")))})`));
    return { status: fires.length >= (r.params.count as number) ? "hit" : "pass", refs, found: `${plural(fires.length, "fire")}: ${say}.` };
  },

  C4: (file) => {
    const v = str(file, "account.prior_cancellation");
    const refs = ["account.prior_cancellation"];
    if (v === null) return { status: "unknown", found: "Not stated.", refs };
    return { status: v === "yes" ? "hit" : "pass", found: v === "yes" ? "An insurer canceled or refused to renew." : "No insurer has canceled or refused to renew.", refs };
  },
};

const NO_CLAIMS: Result = { status: "unknown", found: "No claims history was sent." };

function inWindow(file: Input, from: string | null) {
  return indexes(file, "claim").filter((i) => !from || (str(file, factId("claim", i, "date")) ?? "9999") >= from);
}
function claimRefs(file: Input, pick: (i: number) => boolean, key = "description") {
  return inWindow(file, totals(file).windowFrom).filter(pick).map((i) => factId("claim", i, key));
}

export function runChecks(file: Input, guide: Guide, today: string): Check[] {
  return guide.rules
    .filter((r) => r.on)
    .map((r) => {
      const res = RULES[r.id](file, r, guide, today);
      return { rule: r.id, title: r.title, status: res.status, outcome: res.outcome ?? r.outcome, found: res.found, refs: res.refs ?? [] };
    });
}

/** What the guide says must be there before an underwriter decides, and is not. */
export function findMissing(file: Input, guide: Guide, today: string, before: Missing[] = []): Missing[] {
  const out: Omit<Missing, "state">[] = [];
  for (const key of guide.required.account) {
    if (str(file, factId("account", null, key)) !== null) continue;
    const d = field("account", key);
    out.push({ id: `missing.${key}`, label: d.label, where: [], factIds: [factId("account", null, key)], ask: d.ask ?? d.label.toLowerCase() });
  }
  const locs = indexes(file, "location");
  if (!locs.length) {
    out.push({ id: "missing.locations", label: "Schedule of locations and values", where: [], factIds: [], ask: "a schedule of locations with construction, year built, floor area, sprinklers and insured values" });
  } else {
    for (const key of guide.required.location) {
      const blank = locs.filter((i) => str(file, f(i, key)) === null);
      if (!blank.length) continue;
      const d = field("location", key);
      out.push({ id: `missing.${key}`, label: d.label, where: blank.map((i) => locationName(file, i)), factIds: blank.map((i) => f(i, key)), ask: `${d.ask ?? d.label.toLowerCase()} for ${locationNames(file, blank)}` });
    }
  }

  const { claimsYears, claimsValuedWithinDays } = guide.required;
  const runs = indexes(file, "lossrun");
  const t = totals(file);
  if (!runs.length) {
    out.push({ id: "missing.claims_history", label: "Claims history", where: [], factIds: [], ask: `claims reports from the current and previous insurers for the last ${claimsYears} years` });
  } else {
    if (t.yearsOfClaims < claimsYears - 0.1) out.push({ id: "missing.claims_years", label: `Claims history for all ${claimsYears} years`, where: [], factIds: runs.map((i) => factId("lossrun", i, "period_from")), ask: `claims reports for the full ${claimsYears} years. What we have covers ${t.yearsOfClaims} years` });
    const stale = runs.filter((i) => {
      const d = str(file, factId("lossrun", i, "valued_on"));
      return !d || daysBetween(d, today) > claimsValuedWithinDays;
    });
    if (stale.length) {
      const who = list(stale.map((i) => str(file, factId("lossrun", i, "insurer")) ?? "the insurer"));
      out.push({ id: "missing.claims_current", label: "Up-to-date claims report", where: stale.map((i) => str(file, factId("lossrun", i, "insurer")) ?? "Insurer"), factIds: stale.map((i) => factId("lossrun", i, "valued_on")), ask: `a claims report from ${who} valued within the last ${claimsValuedWithinDays} days` });
    }
  }
  return out.map((m) => {
    const old = before.find((b) => b.id === m.id);
    return { ...m, state: old && old.state !== "answered" ? old.state : "open" };
  });
}

/** Where the file goes, what is still open to recommend, and whose authority it needs. */
export function decideLane(file: Input, guide: Guide, checks: Check[], missing: Missing[]): Triage {
  const hits = (o: Check["outcome"]) => checks.filter((c) => c.status === "hit" && c.outcome === o);
  const declines = hits("decline"), refers = hits("refer");
  const t = totals(file);
  const levelReasons: string[] = [];
  let level: 1 | 2 | 3 = 1;
  for (const a of guide.authority) {
    const overTotal = a.maxTotal !== null && (t.insuredValue ?? 0) > a.maxTotal;
    const overLoc = a.maxLocation !== null && (t.largestLocation?.value ?? 0) > a.maxLocation;
    if (!overTotal && !overLoc) {
      level = Math.max(level, a.level) as 1 | 2 | 3;
      break;
    }
    const who = a.level === 1 ? "an underwriter's" : `a ${a.title.toLowerCase()}'s`;
    if (overTotal) levelReasons.push(`${money(t.insuredValue)} in total is above ${who} limit of ${money(a.maxTotal)}.`);
    else levelReasons.push(`${t.largestLocation!.name}, at ${money(t.largestLocation!.value)}, is above ${who} limit of ${money(a.maxLocation)} for one location.`);
    level = Math.min(3, a.level + 1) as 1 | 2 | 3;
  }
  if (refers.length) {
    const clears = guide.authority.find((a) => a.clearsReferrals)?.level ?? 3;
    level = Math.max(level, clears) as 1 | 2 | 3;
    levelReasons.push(...refers.map((c) => c.found));
  }

  const settle = file.findings.filter((x) => x.blocking && x.state !== "settled");
  const duplicate = settle.find((x) => x.kind === "duplicate");
  const open = missing.filter((m) => m.state === "open" || m.state === "asked");

  if (duplicate) return { lane: "check", because: duplicate.title, allowed: ["refer", "decline"], level, levelReasons, route: "maya" };
  if (declines.length) {
    return { lane: "no", because: declines.map((c) => c.found).join(" "), allowed: ["decline"], level: 3, levelReasons: declines.map((c) => c.found), route: atLevel(1).id };
  }
  const allowed: Decision[] = level > 1 ? ["refer", "decline"] : ["quote", "refer", "decline"];
  if (open.length + settle.length) {
    const names = new Set(file.facts.filter((x) => ["insured_name", "name", "city"].includes(x.key)).flatMap((x) => String(x.value).split(/\W+/)));
    const parts = [...open.map((m) => (m.where.length ? `${m.label.toLowerCase()} for ${list(m.where)}` : m.label.toLowerCase())), ...settle.map((x) => lowerFirst(x.title, names))];
    return { lane: "ask", because: `Still open: ${parts.join("; ")}.`, allowed, level, levelReasons, route: "maya" };
  }
  if (level > 1) return { lane: "refer", because: levelReasons.join(" "), allowed, level, levelReasons, route: atLevel(level).id };
  return { lane: "decide", because: "Complete, inside the guide and inside an underwriter's authority.", allowed, level, levelReasons, route: atLevel(1).id };
}

/** Lower the first letter unless the word is a name or an abbreviation. */
function lowerFirst(s: string, names: Set<string>): string {
  const word = /^[A-Za-z']+/.exec(s)?.[0] ?? "";
  return !word || names.has(word) || /[A-Z]/.test(word.slice(1)) ? s : s.charAt(0).toLowerCase() + s.slice(1);
}
