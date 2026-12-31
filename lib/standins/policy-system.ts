import { bareName, plain } from "../domain/parse";

/**
 * STAND-IN for Tarnfield's policy administration system.
 *
 * The real one has an API that creates and reads records. The app needs nothing more from it:
 * it looks a business up when an email arrives, and creates one record when a person has decided.
 */
export interface PolicyRecord {
  id: string;
  insured: string;
  city: string;
  date: string;
  status: string;
  detail: string;
}

const RECORDS: PolicyRecord[] = [
  { id: "PS-771204", insured: "Ridgeway Foods, Inc.", city: "Fort Wayne, IN", date: "2025-01-14", status: "Declined", detail: "New business submission from Carrow Partners. Declined by R. Calloway: fryer fire in March 2024, suppression not confirmed on all lines." },
  { id: "PS-768950", insured: "Benning Hotels Group, LLC", city: "Augusta, GA", date: "2024-01-30", status: "Quoted, not taken", detail: "Property only, $58.1m insured value. Quoted at $571,000. Lost on price." },
  { id: "PS-702618", insured: "Harlow Event Center LLC", city: "Marietta, GA", date: "2026-06-01", status: "In force", detail: "Policy TCI-2208814, general liability. Renews June 1, 2027." },
  { id: "PS-745533", insured: "Kestler Tool and Die", city: "Pittsburgh, PA", date: "2025-08-19", status: "In force", detail: "Policy TCI-2310067, property and general liability." },
  { id: "PS-760071", insured: "Marlowe Office Interiors", city: "Dayton, OH", date: "2026-03-02", status: "In force", detail: "Policy TCI-2355140, property and general liability." },
];

/** Loose on purpose: better to show a near miss to the agent than to hide a match. */
export function searchPolicySystem(name: string): PolicyRecord[] {
  const words = bareName(name).split(" ").filter((w) => w.length > 3);
  if (!words.length) return [];
  return RECORDS.filter((r) => words.some((w) => plain(r.insured).split(" ").some((x) => x === w || (w.length > 5 && x.startsWith(w.slice(0, 5))))));
}
