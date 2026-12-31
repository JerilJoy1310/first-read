import { createHash } from "node:crypto";

/**
 * The tamper-evident part of the record.
 *
 * Every event on a submission carries a hash of its own content plus the hash of the event
 * before it. Change or remove one, and every later hash stops matching. The database user the
 * app runs as also has no right to update or delete events, so this is the second lock, not the only one.
 */

export interface RecordEvent {
  seq: number;
  at: string;
  /** Who did it: a person's id, an agent's name, or "system". */
  actor: string;
  kind: "person" | "agent" | "system" | "broker";
  action: string;
  detail: unknown;
}
export interface ChainedEvent extends RecordEvent {
  prev: string;
  hash: string;
}

/** JSON with sorted keys, so the same content always gives the same text. */
export function canonical(v: unknown): string {
  if (v === null || typeof v !== "object") return JSON.stringify(v) ?? "null";
  if (Array.isArray(v)) return `[${v.map(canonical).join(",")}]`;
  const o = v as Record<string, unknown>;
  return `{${Object.keys(o).filter((k) => o[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${canonical(o[k])}`).join(",")}}`;
}

export const sha256 = (s: string | Uint8Array) => createHash("sha256").update(s).digest("hex");

export function hashEvent(ref: number, e: RecordEvent, prev: string): string {
  return sha256(canonical({ ref, seq: e.seq, at: e.at, actor: e.actor, kind: e.kind, action: e.action, detail: e.detail, prev }));
}

export const GENESIS = "0".repeat(64);

export function chain(ref: number, events: RecordEvent[], prev = GENESIS): ChainedEvent[] {
  return events.map((e) => {
    const hash = hashEvent(ref, e, prev);
    const out = { ...e, prev, hash };
    prev = hash;
    return out;
  });
}

/** Walk the chain. Returns the first event that does not fit, or null when the record is whole. */
export function firstBreak(ref: number, events: ChainedEvent[]): { seq: number; why: string } | null {
  let prev = GENESIS;
  let seq = 1;
  for (const e of [...events].sort((a, b) => a.seq - b.seq)) {
    if (e.seq !== seq) return { seq, why: `Entry ${seq} is missing.` };
    if (e.prev !== prev) return { seq: e.seq, why: `Entry ${e.seq} does not follow from the one before it.` };
    if (hashEvent(ref, e, prev) !== e.hash) return { seq: e.seq, why: `Entry ${e.seq} has been changed.` };
    prev = e.hash;
    seq++;
  }
  return null;
}
