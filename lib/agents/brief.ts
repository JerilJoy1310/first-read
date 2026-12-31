import { z } from "zod";
import { clause, ruleOf, type Guide } from "../domain/guide";
import { numbersIn } from "../domain/evidence";
import { tidy } from "../domain/format";
import type { Reading } from "../domain/merge";
import type { FileDoc, Point, Recommendation } from "../domain/types";
import { DATA_NOT_ORDERS } from "./documents";
import type { AgentResult, CallAgent } from "./model";
import { businessLine, factTable, totalsText } from "./view";

const Pt = z.object({
  text: z.string().describe("One sentence, up to 28 words, that an underwriter can use as it stands"),
  refs: z.array(z.string()).describe("1 to 4 ids this rests on: fact ids such as location.2.year_built, rule ids such as P5, or finding ids such as agent.1"),
});
const Schema = z.object({
  leaning: z.enum(["quote", "decline", "unclear"]).describe("On the merits alone, for whoever has the authority"),
  recommend: z.enum(["quote", "decline", "refer"]).describe("Must be one of the decisions listed as open"),
  headline: z.string().describe("Up to 20 words: the single most useful thing to know before opening the file"),
  reasons_for: z.array(Pt).describe("0 to 4 points in favor of insuring this business, strongest first"),
  reasons_against: z.array(Pt).describe("0 to 4 points against, strongest first"),
  conditions: z.array(z.string()).describe("0 to 3 terms worth considering if it is quoted, each under 16 words. Empty if you would decline"),
  would_change: z.string().describe("One sentence: the fact that would most change your view, and in which direction"),
  confidence: z.enum(["high", "medium", "low"]).describe("low if key facts are missing or not verified"),
});

export type BriefInput = Pick<FileDoc, "facts" | "business" | "findings" | "missing" | "checks" | "totals" | "triage" | "guideVersion">;

/**
 * Writes the one-page brief an underwriter reads first. It advises; it cannot decide.
 * The rules engine has already fixed which recommendations are open to it: the agent can be more
 * cautious than the guide, never less. Code then checks every number and every reference before
 * the brief is shown, sends it back once if something does not hold, and cuts what still fails.
 */
export async function briefAgent(call: CallAgent, file: BriefInput, readings: Reading[], guide: Guide): Promise<AgentResult<Recommendation>> {
  const t = file.triage!;
  const instructions = `You are the briefing agent at Tarnfield Commercial Insurance. An underwriter will read what you write before deciding whether to quote, decline or refer this submission. A person makes every decision. You set out the case.

Rules:
- Use only the facts, checks and findings given. Never add general knowledge about the trade as if it were a fact about this business.
- Every reason names the ids it rests on. Use only ids that appear below.
- Every number you write must appear below. Do not calculate new ones.
- Be specific: name the location, the year, the amount. "Good risk" is useless; "all three plants have sprinklers and the only claim was a burst pipe" is useful.
- Give both sides fairly, even when one is weak. If there is nothing to say on a side, leave it empty.
- Do not mention missing information as a reason. The underwriter sees that list separately.
- Do not explain the guide or authority levels back to an underwriter. Say what is unusual about this file.
- Write in plain English with American spelling, in full sentences. No insurance shorthand, no "TIV", no "risk profile", no em dashes.

${DATA_NOT_ORDERS}`;

  const known = `${businessLine(file)}

Worked out by code:
${totalsText(file.totals)}

Facts:
${factTable(file, readings)}

Appetite checks:
${file.checks.map((c) => `${c.rule} | ${c.title} | ${c.status === "hit" ? `guide says ${c.outcome}` : c.status === "pass" ? "fine" : "not known"} | ${c.found}${ruleOf(guide, c.rule) && c.status === "hit" ? ` | clause: ${clause(ruleOf(guide, c.rule)!)}` : ""}`).join("\n")}

Findings:
${file.findings.map((f) => `${f.id} | ${f.kind} | ${f.title}. ${f.detail}${f.state === "settled" ? ` | settled${f.settled?.by === "broker" ? " by the broker" : ""}: ${f.settled?.note}` : f.heard ? ` | the broker's answer so far: ${f.heard}` : ""}`).join("\n") || "None."}

Still missing: ${file.missing.filter((m) => m.state !== "waived" && m.state !== "answered").map((m) => m.label).join(", ") || "nothing"}

Decisions open to you: ${t.allowed.join(", ")}`;

  let r = await call({ agent: "brief", model: "analyst", effort: "low", schema: Schema, instructions, prompt: known });
  let problems = audit(r.output, file, known);
  let retried = false;
  if (problems.length) {
    console.warn(`[agents] brief sent back: ${problems.map((p) => p.why).join(" ")}`);
    retried = true;
    const again = await call({
      agent: "brief", model: "analyst", effort: "low", schema: Schema, instructions,
      prompt: `${known}\n\nYour first draft:\n${JSON.stringify(r.output)}\n\nCode checked it and found these problems. Write it again without them:\n${problems.map((p) => `- ${p.why}`).join("\n")}`,
    });
    r = { ...again, tokensIn: r.tokensIn + again.tokensIn, tokensOut: r.tokensOut + again.tokensOut, cost: r.cost + again.cost, ms: r.ms + again.ms };
    problems = audit(r.output, file, known);
  }

  const bad = new Set(problems.map((p) => p.text));
  const o = r.output;
  const keep = (ps: Point[]) => ps.filter((p) => !bad.has(p.text)).slice(0, 4);
  const decision = t.lane === "no" ? "decline" : t.lane === "ask" || t.lane === "check" ? null : t.lane === "refer" ? "refer" : t.allowed.includes(o.recommend) ? o.recommend : "refer";
  return {
    ...r,
    output: {
      decision,
      leaning: t.lane === "no" ? "decline" : o.leaning,
      headline: bad.has(o.headline) ? t.because : tidy(o.headline),
      reasonsFor: keep(o.reasons_for).map((p) => ({ ...p, text: tidy(p.text) })),
      reasonsAgainst: keep(o.reasons_against).map((p) => ({ ...p, text: tidy(p.text) })),
      conditions: o.conditions.filter((c) => !bad.has(c)).slice(0, 3).map(tidy),
      wouldChange: bad.has(o.would_change) ? "" : tidy(o.would_change),
      confidence: o.confidence,
      model: r.model,
      guideVersion: file.guideVersion,
      verified: { statements: o.reasons_for.length + o.reasons_against.length + o.conditions.length + 2, dropped: [...bad], retried },
    },
  };
}

/** Every reference must exist and every number must have been given to the agent. */
export function audit(o: z.infer<typeof Schema>, file: Pick<BriefInput, "facts" | "checks" | "findings" | "triage">, known: string): { text: string; why: string }[] {
  const out: { text: string; why: string }[] = [];
  const ids = new Set([...file.facts.map((f) => f.id), ...file.checks.map((c) => c.rule), ...file.findings.map((f) => f.id)]);
  const given = numbersIn(known);
  const strange = (s: string) => numbersIn(s).filter((n) => n > 12 && !given.some((g) => g === n || Math.abs(g - n) <= Math.abs(g) * 0.006));
  const look = (text: string) => {
    const n = strange(text);
    if (n.length) out.push({ text, why: `"${text}" uses ${n.map((x) => x.toLocaleString("en-US")).join(" and ")}, which is not in what you were given.` });
  };
  for (const p of [...o.reasons_for, ...o.reasons_against]) {
    const wrong = p.refs.filter((x) => !ids.has(x));
    if (wrong.length) out.push({ text: p.text, why: `"${p.text}" refers to ${wrong.join(", ")}, which does not exist.` });
    else if (!p.refs.length) out.push({ text: p.text, why: `"${p.text}" gives no reference.` });
    else look(p.text);
  }
  [o.headline, o.would_change, ...o.conditions].forEach(look);
  if (file.triage && !file.triage.allowed.includes(o.recommend)) out.push({ text: "", why: `You recommended ${o.recommend}. Only these are open: ${file.triage.allowed.join(", ")}.` });
  return out;
}
