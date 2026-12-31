/**
 * The shape of a prepared submission file.
 *
 * Two ideas run through everything here:
 *  1. Every value knows where it came from (Source) and how far it can be trusted (Trust).
 *  2. What an agent did and what a person did are never stored in the same field.
 */

export type Decision = "quote" | "decline" | "refer";

/** Who has the file now. */
export type State =
  | "reading" // agents are working on it
  | "assistant" // an underwriting assistant has something to check or ask
  | "broker" // waiting for the broker to reply
  | "underwriter" // an underwriter has to decide
  | "decided"
  | "not_submission" // the email was something else
  | "failed"; // agents could not finish; nothing is lost

/** The triage result. */
export type Lane =
  | "decide" // complete and inside the guide: ready for whoever may quote this much
  | "refer" // the guide says someone senior has to look at it
  | "ask" // the broker has to answer something first
  | "check" // a person has to settle something before work goes on
  | "no"; // outside the guide

export type Value = string | number | boolean | null;

export interface Source {
  /** Document id within the submission. */
  doc: string;
  page?: number;
  /** The exact words the value was read from. */
  quote?: string;
  /** For spreadsheets: the sheet and cell the value was copied from. */
  sheet?: string;
  cell?: string;
}

export type Trust =
  | "found" // code found the agent's quote word for word in the document
  | "cell" // code copied the value out of a spreadsheet cell
  | "scan" // read from an image, so there is no text to check the quote against
  | "unfound" // the quote is not in the document: a person must look
  | "worked_out" // calculated by code from other values
  | "lookup" // from one of Tarnfield's own systems
  | "person"; // typed or confirmed by a person

export type Group = "account" | "location" | "claim" | "lossrun";

export interface Fact {
  /** e.g. account.annual_revenue, location.2.year_built, claim.1.incurred */
  id: string;
  group: Group;
  index: number | null;
  key: string;
  value: Value;
  source: Source | null;
  trust: Trust;
  /** What the reader was unsure about, in its own words. */
  doubt?: string | null;
  /** Different values seen in other documents. */
  others?: { value: Value; source: Source | null; trust: Trust }[];
  person?: { by: string; at: string; action: "confirmed" | "corrected" | "entered"; was?: Value; note?: string };
}

export type FindingKind =
  | "conflict" // two documents disagree
  | "undisclosed" // something the application does not say
  | "protection" // something that makes the risk better
  | "concern" // something that makes the risk worse
  | "instruction" // text aimed at the software rather than the underwriter
  | "duplicate" // the same business is already here
  | "history"; // Tarnfield has seen this business before

export interface Finding {
  id: string;
  kind: FindingKind;
  title: string;
  detail: string;
  sources: Source[];
  /** Question for the broker, if one would settle it. */
  ask?: string | null;
  /** A person has to settle this before a decision. */
  blocking: boolean;
  by: "agent" | "code";
  state: "open" | "asked" | "settled";
  settled?: { by: string; at: string; note: string };
  /** What the broker said when asked, if that did not settle it. */
  heard?: string;
}

export interface Missing {
  id: string;
  label: string;
  /** Which locations it is missing for, if any. */
  where: string[];
  factIds: string[];
  ask: string;
  state: "open" | "asked" | "answered" | "waived";
}

export type CheckStatus = "pass" | "hit" | "unknown";

export interface Check {
  rule: string;
  title: string;
  status: CheckStatus;
  /** What the guide says happens when the rule is hit. */
  outcome: "decline" | "refer" | "ask";
  /** One sentence on what was found. */
  found: string;
  refs: string[];
}

export interface Business {
  classCode: string;
  className: string;
  why: string;
  source: Source | null;
  trust: Trust;
  /** Features the guide cares about that need reading, not arithmetic. */
  features: Record<FeatureKey, { answer: "yes" | "no" | "not_stated"; why: string; source: Source | null; trust: Trust }>;
}
export type FeatureKey = "combustible_panels" | "special_products";

export interface Point {
  text: string;
  refs: string[];
}

export interface Recommendation {
  /** Null while something is outstanding: it is too early to recommend. */
  decision: Decision | null;
  /** On the merits alone, for whoever has the authority to decide. */
  leaning: "quote" | "decline" | "unclear";
  headline: string;
  reasonsFor: Point[];
  reasonsAgainst: Point[];
  /** Suggested terms or conditions if the underwriter goes ahead. */
  conditions: string[];
  /** The one thing most likely to change the recommendation. */
  wouldChange: string;
  confidence: "high" | "medium" | "low";
  model: string;
  guideVersion: number;
  /** What code verified before a person saw it. */
  verified: { statements: number; dropped: string[]; retried: boolean };
}

export interface Triage {
  lane: Lane;
  because: string;
  /** Decisions the guide leaves open. The agents cannot recommend anything else. */
  allowed: Decision[];
  /** Lowest authority level that may quote this file. */
  level: 1 | 2 | 3;
  levelReasons: string[];
  route: string;
}

export interface Totals {
  insuredValue: number | null;
  largestLocation: { name: string; value: number } | null;
  claimsInWindow: number;
  incurredInWindow: number;
  firesInWindow: number;
  largestClaim: number;
  windowFrom: string | null;
  yearsOfClaims: number;
  oldestValuation: string | null;
}

export interface EmailDraft {
  to: string;
  subject: string;
  body: string;
  /** Missing and finding ids the email covers. */
  covers: string[];
}

export interface FileDoc {
  kind: "submission" | "other";
  summary: string;
  otherAdvice?: string;
  broker: { name: string; contact: string; email: string; standing: string; known: boolean };
  facts: Fact[];
  business: Business | null;
  findings: Finding[];
  missing: Missing[];
  checks: Check[];
  totals: Totals;
  triage: Triage | null;
  recommendation: Recommendation | null;
  draft: EmailDraft | null;
  guideVersion: number;
}

export interface Role {
  id: "assistant" | "underwriter" | "cuo" | "compliance" | "operations";
  name: string;
}

export interface Person {
  id: string;
  name: string;
  role: Role["id"];
  title: string;
  /** Authority level for decisions: 0 cannot decide. */
  level: 0 | 1 | 2 | 3;
}
