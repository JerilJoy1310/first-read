import type { Guide } from "./guide";
import { money } from "./format";
import { atLevel } from "./people";
import type { Decision, FileDoc, Person, Triage } from "./types";

export type Permission = { ok: boolean; why?: string };

/**
 * What this person may do with this file. The server checks this again when a decision
 * arrives: hiding a button is not a control.
 */
export function mayDecide(p: Person, file: Pick<FileDoc, "totals" | "checks" | "findings">, guide: Guide): Record<Decision, Permission> {
  if (p.level === 0) {
    const no = { ok: false, why: "Only an underwriter can decide." };
    return { quote: no, decline: no, refer: no };
  }
  return { quote: mayQuote(p, file, guide), decline: { ok: true }, refer: p.level < 3 ? { ok: true } : { ok: false, why: "There is no higher authority." } };
}

function mayQuote(p: Person, file: Pick<FileDoc, "totals" | "checks" | "findings">, guide: Guide): Permission {
  const a = guide.authority.find((x) => x.level === p.level)!;
  if (file.findings.some((x) => x.kind === "duplicate" && x.state !== "settled")) return { ok: false, why: "Settle which broker this business belongs to first." };
  const hit = (o: string) => file.checks.find((c) => c.status === "hit" && c.outcome === o);
  const decline = hit("decline"), refer = hit("refer");
  if (decline && !a.makesExceptions) return { ok: false, why: `The guide says decline (${decline.title.toLowerCase()}). Only the Chief Underwriting Officer can make an exception.` };
  if (a.maxTotal !== null && (file.totals.insuredValue ?? 0) > a.maxTotal) return { ok: false, why: `This file totals ${money(file.totals.insuredValue)}. Your limit is ${money(a.maxTotal)}.` };
  if (a.maxLocation !== null && (file.totals.largestLocation?.value ?? 0) > a.maxLocation) return { ok: false, why: `${file.totals.largestLocation!.name} is ${money(file.totals.largestLocation!.value)}. Your limit for one location is ${money(a.maxLocation)}.` };
  if (refer && !a.clearsReferrals) return { ok: false, why: `The guide says refer (${refer.title.toLowerCase()}).` };
  return { ok: true };
}

/** Does this decision go against what the agents recommended to someone with this authority? */
export function goesAgainst(file: Pick<FileDoc, "recommendation" | "triage">, p: Person, d: Decision): boolean {
  const r = file.recommendation;
  if (!r || !file.triage) return false;
  if (r.decision === null || onMerits(file, p)) return r.leaning !== "unclear" && d !== "refer" && d !== r.leaning;
  return d !== r.decision;
}

/** A referral that has reached the right person is judged on its merits, not on whether to refer it again. */
export const onMerits = (file: Pick<FileDoc, "recommendation" | "triage">, p: Person) => file.recommendation?.decision === "refer" && file.triage !== null && p.level >= file.triage.level;

/** Who gets the file when this person refers it. An exception to the guide always goes to the top. */
export const referTo = (p: Person, t: Triage): Person => atLevel(Math.min(3, Math.max(p.level + 1, t.lane === "no" ? 3 : t.level)));
