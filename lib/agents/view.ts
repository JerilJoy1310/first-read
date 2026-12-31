import { field } from "../domain/fields";
import { indexes, locationName, str } from "../domain/file";
import { money, moneyExact, plural, show } from "../domain/format";
import { KIND_NAME, type Reading } from "../domain/merge";
import type { Fact, FileDoc, Totals } from "../domain/types";

/** The facts as a compact table for the agents that reason over them. Each line starts with the fact's id. */
export function factTable(file: Pick<FileDoc, "facts">, readings: Pick<Reading, "doc" | "kind">[]): string {
  const kind = new Map(readings.map((r) => [r.doc, KIND_NAME[r.kind]]));
  const from = (f: Fact) => (f.person ? "confirmed by staff" : f.trust === "worked_out" ? "worked out" : f.trust === "lookup" ? "Tarnfield data" : f.source ? (kind.get(f.source.doc) ?? "document") : "");
  const line = (f: Fact) => {
    const d = field(f.group, f.key);
    const v = d.type === "money" && typeof f.value === "number" ? moneyExact(f.value) : show(d, f.value);
    const mark = f.trust === "unfound" ? " [not verified]" : f.trust === "scan" ? " [read from a scan]" : "";
    return `${f.id} | ${d.label}: ${v} | ${from(f)}${mark}`;
  };
  const out = ["Business", ...file.facts.filter((f) => f.group === "account").map(line)];
  for (const i of indexes(file, "location")) out.push("", `Location ${i}: ${locationName(file, i)}`, ...file.facts.filter((f) => f.group === "location" && f.index === i && f.key !== "name").map(line));
  for (const i of indexes(file, "lossrun")) out.push("", `Claims report ${i}`, ...file.facts.filter((f) => f.group === "lossrun" && f.index === i).map(line));
  for (const i of indexes(file, "claim")) out.push("", `Claim ${i}`, ...file.facts.filter((f) => f.group === "claim" && f.index === i).map(line));
  return out.join("\n");
}

export function totalsText(t: Totals): string {
  const out: string[] = [];
  if (t.insuredValue !== null) out.push(`Total insured value: ${money(t.insuredValue)}`);
  if (t.largestLocation) out.push(`Largest location: ${t.largestLocation.name}, ${money(t.largestLocation.value)}`);
  if (t.yearsOfClaims > 0) {
    out.push(`Claims history covers ${t.yearsOfClaims} of the last 5 years`);
    out.push(`${plural(t.claimsInWindow, "claim")} in five years${t.claimsInWindow ? `, ${money(t.incurredInWindow)} in all, largest ${money(t.largestClaim)}` : ""}`);
    if (t.firesInWindow) out.push(`${plural(t.firesInWindow, "fire")} in five years`);
  } else out.push("No claims history was sent");
  return out.join("\n");
}

export const businessLine = (file: Pick<FileDoc, "facts">) => `${str(file, "account.insured_name") ?? "Business not named"}: ${str(file, "account.operations") ?? "operations not stated"}`;
