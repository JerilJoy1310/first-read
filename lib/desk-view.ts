import { list, plural } from "./domain/format";
import type { Guide } from "./domain/guide";
import { toCheck } from "./domain/merge";
import { atLevel } from "./domain/people";
import type { Person } from "./domain/types";
import type { Submission } from "./db/store";

/** Plain sentences for what a file needs next. */
export function nextStep(s: Submission, guide: Guide): string {
  const f = s.file;
  switch (s.state) {
    case "reading":
      return "The agents are reading it.";
    case "failed":
      return "The agents could not finish. Open it to try again.";
    case "not_submission":
      return s.decided_at ? "Moved off the desk." : (f?.otherAdvice ?? "This is not a submission.");
    case "decided":
      return "";
    case "broker": {
      const n = (f?.missing.filter((m) => m.state === "asked").length ?? 0) + (f?.findings.filter((x) => x.state === "asked").length ?? 0);
      return `Asked the broker ${plural(n, "question")}.`;
    }
    case "assistant": {
      const dup = f?.findings.find((x) => x.kind === "duplicate" && x.state !== "settled");
      if (dup) return `${dup.title}. Settle which broker it belongs to.`;
      const open = f?.missing.filter((m) => m.state === "open" || m.state === "asked") ?? [];
      const settle = f?.findings.filter((x) => x.blocking && x.state !== "settled") ?? [];
      const look = f ? toCheck(f, guide.required) : [];
      const parts: string[] = [];
      const names = open.map((m) => lower(m.label));
      if (open.length === 1) parts.push(`Ask for ${open[0].ask}.`);
      else if (open.length) parts.push(`Ask for ${open.length > 3 ? `${names.slice(0, 3).join(", ")} and ${open.length - 3} more` : list(names)}.`);
      if (settle.length) parts.push(`${settle[0].title}${settle.length > 1 ? `, and ${plural(settle.length - 1, "more thing")} to settle` : ""}.`);
      if (look.length) parts.push(`Check ${plural(look.length, "value")}.`);
      return parts.join(" ") || "Everything is answered. Pass it on.";
    }
    case "underwriter": {
      const t = f?.triage;
      if (!t) return "Waiting for an underwriter.";
      if (t.lane === "no") return `Outside the guide. ${t.because}`;
      if (t.lane === "refer") return `Needs ${atLevel(t.level).title === "Chief Underwriting Officer" ? "the Chief Underwriting Officer" : `a ${atLevel(t.level).title.toLowerCase()}`}. ${t.because}`;
      if (t.lane === "decide") return `${(f?.recommendation?.headline ?? "Complete and inside the guide").replace(/\.?$/, ".")}${t.level > 1 ? ` ${t.levelReasons[0]}` : ""}`;
      return `Passed on before everything was answered. ${t.because}`;
    }
  }
}
const lower = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);

export interface FileGroup {
  title: string;
  empty: string;
  items: Submission[];
}

/** Oldest first, in every list of open files. That is how Tarnfield works today. */
export function groupsFor(p: Person, all: Submission[]): FileGroup[] {
  const oldest = (a: Submission, b: Submission) => a.received_at.getTime() - b.received_at.getTime();
  const by = (...states: Submission["state"][]) => all.filter((s) => states.includes(s.state)).sort(oldest);
  const done = [...by("decided"), ...all.filter((s) => s.state === "not_submission" && s.decided_at)].sort((a, b) => (b.decided_at?.getTime() ?? 0) - (a.decided_at?.getTime() ?? 0));
  if (p.level > 0) {
    const mine = by("underwriter").filter((s) => s.owner === p.id);
    return [
      { title: "For you to decide", empty: "Nothing is waiting for you.", items: mine },
      { title: "With another underwriter", empty: "", items: by("underwriter").filter((s) => s.owner !== p.id) },
      { title: "Not ready yet", empty: "", items: by("reading", "failed", "assistant", "broker") },
      { title: "Decided", empty: "", items: done },
    ];
  }
  return [
    { title: p.role === "assistant" ? "Needs you" : "With an assistant", empty: p.role === "assistant" ? "Nothing needs you right now." : "Nothing here.", items: [...by("failed", "assistant"), ...all.filter((s) => s.state === "not_submission" && !s.decided_at)].sort(oldest) },
    { title: "Being read", empty: "", items: by("reading") },
    { title: "Waiting for a broker", empty: "", items: by("broker") },
    { title: "With an underwriter", empty: "", items: by("underwriter") },
    { title: "Decided", empty: "", items: done },
  ];
}
