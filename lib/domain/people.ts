import type { Person } from "./types";

/**
 * Sample staff. Dana Whitfield comes from the brief; the others are invented.
 * In production these would come from Tarnfield's single sign-on, with authority levels
 * read from its delegated authority register.
 */
export const PEOPLE: Person[] = [
  { id: "maya", name: "Maya Torres", role: "assistant", title: "Underwriting assistant", level: 0 },
  { id: "owen", name: "Owen Blake", role: "underwriter", title: "Underwriter", level: 1 },
  { id: "priya", name: "Priya Raman", role: "underwriter", title: "Senior underwriter", level: 2 },
  { id: "ruth", name: "Ruth Calloway", role: "cuo", title: "Chief Underwriting Officer", level: 3 },
  { id: "marcus", name: "Marcus Hale", role: "compliance", title: "Compliance lead", level: 0 },
  { id: "dana", name: "Dana Whitfield", role: "operations", title: "Head of Underwriting Operations", level: 0 },
];

export const person = (id: string | null | undefined) => PEOPLE.find((p) => p.id === id) ?? null;
export const personName = (id: string | null | undefined) => person(id)?.name ?? (id || "Someone");

/** The person at a given authority level. One of each is enough for the sample desk. */
export const atLevel = (level: number) => PEOPLE.find((p) => p.level === level)!;
