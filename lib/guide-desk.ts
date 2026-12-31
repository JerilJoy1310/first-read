import "server-only";
import { applyGuide } from "./agents/assemble";
import { currentGuide, listSubmissions, query } from "./db/store";
import { NotAllowed } from "./desk";
import { PARAM_LABEL, type Guide } from "./domain/guide";
import type { Lane, Person } from "./domain/types";

export interface Effect {
  ref: number;
  insured: string;
  before: { lane: Lane; because: string };
  after: { lane: Lane; because: string };
}

const today = () => new Date().toISOString().slice(0, 10);

/**
 * What a changed guide would do to the files already on the desk. Only the rules are run again,
 * on facts already read, so the answer is exact and immediate.
 */
export async function tryGuide(ws: string, guide: Guide): Promise<{ effects: Effect[]; tested: number }> {
  const now = await currentGuide(ws);
  const effects: Effect[] = [];
  let tested = 0;
  for (const s of await listSubmissions(ws)) {
    if (!s.file || s.file.kind !== "submission" || !s.file.triage) continue;
    tested++;
    const a = applyGuide(s.file, now.body, today()).triage!;
    const b = applyGuide(s.file, guide, today()).triage!;
    if (a.lane !== b.lane || a.level !== b.level) effects.push({ ref: s.ref, insured: s.insured ?? s.subject, before: { lane: a.lane, because: a.because }, after: { lane: b.lane, because: b.because } });
  }
  return { effects, tested };
}

/** Only numbers, state lists and on or off can change here. Wording and new rules go through a release. */
export function validGuide(next: Guide, base: Guide): Guide {
  const out = structuredClone(base);
  for (const r of out.rules) {
    const n = next.rules.find((x) => x.id === r.id);
    if (!n) continue;
    r.on = Boolean(n.on);
    for (const [k, v] of Object.entries(r.params)) {
      const x = n.params[k];
      if (Array.isArray(v)) {
        if (!Array.isArray(x)) continue;
        const states = x.map((s) => String(s).trim().toUpperCase()).filter(Boolean);
        if (states.some((s) => !/^[A-Z]{2}$/.test(s))) throw new NotAllowed("Write states as two letters, for example OH, PA.");
        r.params[k] = [...new Set(states)].sort();
      } else {
        const num = Number(x);
        if (!Number.isFinite(num) || num < 0) throw new NotAllowed(`${PARAM_LABEL[k]?.label ?? r.title} needs a number.`);
        r.params[k] = num;
      }
    }
  }
  for (const c of out.classes) {
    const n = next.classes.find((x) => x.code === c.code);
    if (n && ["write", "refer", "decline"].includes(n.appetite)) c.appetite = n.appetite;
  }
  for (const a of out.authority) {
    const n = next.authority.find((x) => x.level === a.level);
    if (!n || a.level === 3) continue;
    const num = Number(n.maxTotal);
    if (!Number.isFinite(num) || num <= 0) throw new NotAllowed(`The ${a.title.toLowerCase()} limit needs a number.`);
    a.maxTotal = num;
  }
  if (out.authority[0].maxTotal! >= out.authority[1].maxTotal!) throw new NotAllowed("A senior underwriter's limit must be above an underwriter's.");
  return out;
}

export async function publishGuide(ws: string, p: Person, next: Guide, note: string): Promise<void> {
  if (p.role !== "cuo") throw new NotAllowed("Only the Chief Underwriting Officer can publish the guide.");
  if (note.trim().length < 10) throw new NotAllowed("Say why the guide is changing. It is kept with this version.");
  const now = await currentGuide(ws);
  const body = validGuide(next, now.body);
  if (JSON.stringify(body) === JSON.stringify(now.body)) throw new NotAllowed("Nothing has changed.");
  await query("insert into first_read.guides (ws, version, body, note, author, created_at) values ($1,$2,$3::jsonb,$4,$5,now())", [ws, now.version + 1, JSON.stringify(body), note.trim(), p.id]);
}
