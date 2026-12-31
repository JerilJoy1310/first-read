import { factId } from "../domain/fields";
import { indexes, str, totals } from "../domain/file";
import { clause, ruleOf, type Guide } from "../domain/guide";
import { list, shortDate } from "../domain/format";
import { bareName, plain } from "../domain/parse";
import { merge, type Reading } from "../domain/merge";
import { decideLane, findMissing, runChecks } from "../domain/rules";
import type { Fact, FileDoc, Finding } from "../domain/types";
import { lookupBroker } from "../standins/brokers";
import { lookUpLocation } from "../standins/location-data";
import { searchPolicySystem } from "../standins/policy-system";
import type { Intake, OpenSubmission } from "./intake";

/**
 * The parts of preparing a file that are plain code. Kept apart from the agents and the
 * database so the whole path from readings to triage can be tested without either.
 */

/** Facts from the documents, plus what Tarnfield can look up itself. */
export function gatherFacts(readings: Reading[], previous: Fact[] = []): { facts: Fact[]; findings: Finding[] } {
  const { facts, findings } = merge(readings, previous);
  const file = { facts };
  for (const i of indexes(file, "location")) {
    const data = lookUpLocation(str(file, factId("location", i, "zip")));
    if (!data) continue;
    for (const key of ["flood_zone", "coast_miles"] as const) {
      const id = factId("location", i, key);
      if (data[key] === null || facts.some((f) => f.id === id)) continue;
      facts.push({ id, group: "location", index: i, key, value: data[key], source: null, trust: "lookup" });
    }
  }
  return { facts, findings };
}

/** The agent looks for near matches. This makes sure that a business with the same name is never missed, whatever the agent did. */
export function sameName(insured: string | null, open: OpenSubmission[]): Intake["same_business"] {
  const name = bareName(insured ?? "");
  if (name.length < 4) return [];
  const note = "The same name.";
  return [
    ...searchPolicySystem(insured!).filter((r) => bareName(r.insured) === name).map((r) => ({ source: "policy_system" as const, id: r.id, note })),
    // An email that is still being read is known only by its subject line.
    ...open.filter((o) => bareName(o.insured) === name || (name.includes(" ") && plain(o.insured).includes(name))).map((o) => ({ source: "open_submission" as const, id: String(o.ref), note })),
  ];
}

/** What Tarnfield's own systems say. The agent finds the match; the words come from the system, not the agent. */
export function ownSystems(intake: Intake | null, file: Pick<FileDoc, "facts">, from: { email: string; name: string }, open: OpenSubmission[], self: number): { broker: FileDoc["broker"]; findings: Finding[] } {
  const b = lookupBroker(from.email);
  const findings: Finding[] = [];
  const base = { by: "code" as const, state: "open" as const, sources: [] };
  if (!b) {
    findings.push({ ...base, id: "broker.unknown", kind: "concern", blocking: true, title: "Broker not on the register", detail: `${from.email} does not belong to a broker appointed by Tarnfield. Check the appointment before replying.`, ask: null });
  } else {
    const states = [...new Set(indexes(file, "location").map((i) => str(file, factId("location", i, "state"))).filter((s): s is string => Boolean(s)))];
    const outside = states.filter((s) => !b.states.includes(s));
    if (outside.length) findings.push({ ...base, id: "broker.states", kind: "concern", blocking: false, title: "Broker not registered for every state", detail: `${b.name} is on the register for ${list(b.states)}. This submission has locations in ${list(outside)}.`, ask: null });
  }
  for (const m of intake?.same_business ?? []) {
    if (m.source === "open_submission") {
      const o = open.find((x) => String(x.ref) === m.id.replace(/\D/g, "") && x.ref !== self);
      if (!o) continue;
      findings.push({
        ...base, id: `duplicate.${o.ref}`, kind: "duplicate", blocking: true, ask: null,
        title: o.broker === b?.name ? `${b.name} has already sent this` : `Already here from ${o.broker}`,
        detail: o.broker === b?.name ? `Submission ${o.ref} is for the same business from the same broker. Decide which one to keep.` : `Submission ${o.ref} is for the same business from another broker. Keep the two files apart, and do not tell either broker about the other, until the client confirms in writing who acts for it.`,
      });
    } else {
      const r = searchPolicySystem(str(file, "account.insured_name") ?? intake?.insured_name ?? "").find((x) => x.id === m.id);
      if (!r) continue;
      findings.push({ ...base, id: `history.${r.id}`, kind: "history", blocking: false, ask: null, title: `${r.status} in ${shortDate(r.date).replace(/ \d+,/, "")}`, detail: `Policy system ${r.id}. ${r.detail}` });
    }
  }
  return {
    broker: { name: b?.name ?? from.name, contact: b?.contact ?? from.name, email: from.email, standing: b ? `Appointed ${b.appointed}` : "Not on the register", known: Boolean(b) },
    findings,
  };
}

/** Run the guide over the facts and work out where the file goes next. No model is involved. */
export function applyGuide<T extends Pick<FileDoc, "facts" | "business" | "findings" | "missing">>(file: T, guide: Guide, today: string): T & Pick<FileDoc, "checks" | "missing" | "totals" | "triage" | "findings"> {
  const checks = runChecks(file, guide, today);
  // A check whose outcome is "ask the broker" becomes a question like any other.
  const asks: Finding[] = checks
    .filter((c) => c.status === "hit" && c.outcome === "ask")
    .map((c) => {
      const old = file.findings.find((f) => f.id === `ask.${c.rule}`);
      return {
        id: `ask.${c.rule}`, kind: "concern", by: "code", blocking: true, state: old?.state ?? "open", settled: old?.settled, ...(old?.heard ? { heard: old.heard } : {}), sources: file.facts.filter((f) => c.refs.includes(f.id) && f.source).slice(0, 2).map((f) => f.source!),
        title: c.rule === "P7" ? "Building values look low" : c.title,
        detail: `${c.found} ${clause(ruleOf(guide, c.rule)!)}`,
        ask: c.rule === "P7" ? "how the building values were set, and what it would cost to rebuild today" : c.found,
      } satisfies Finding;
    });
  const findings = [...file.findings.filter((f) => !f.id.startsWith("ask.")), ...asks];
  const missing = findMissing(file, guide, today, file.missing);
  const next = { ...file, findings, missing, checks, totals: totals(file) };
  return { ...next, triage: decideLane(next, guide, checks, missing) };
}

/** Keep what people have already settled when findings are worked out again. */
export function carryOver(now: Finding[], before: Finding[]): Finding[] {
  return now.map((f) => {
    const old = before.find((b) => b.id === f.id);
    return old && old.state !== "open" ? { ...f, state: old.state, ...(old.settled ? { settled: old.settled } : {}), ...(old.heard ? { heard: old.heard } : {}) } : f;
  });
}
