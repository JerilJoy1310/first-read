import "server-only";
import { query } from "./db";
import { NotAllowed } from "./desk";
import { personName } from "./domain/people";
import type { Person } from "./domain/types";

/**
 * Raise this when a model or an instruction changes. The agents are then scored again, and they
 * read nothing on a desk until its compliance lead has approved the new release.
 */
export const RELEASE = 10;

export interface Approval {
  n: number;
  release: number;
  action: "approved" | "stopped";
  by_person: string;
  note: string;
  at: Date;
}

export const listApprovals = (ws: string) => query<Approval>("select n, release, action, by_person, note, at from first_read.approvals where ws = $1 order by n desc", [ws]);

/** Why the agents may not read anything right now, or null when they may. Asked before every run. */
export async function agentsHeld(ws: string): Promise<string | null> {
  const [last] = await listApprovals(ws);
  if (last?.action === "stopped") return `${personName(last.by_person)} has stopped the agents. Emails stay in the shared inbox until the compliance lead approves the agents again.`;
  if (last?.release !== RELEASE) return `Release ${RELEASE} of the agents has not been approved yet. Emails stay in the shared inbox until the compliance lead has approved it.`;
  return null;
}

/** The compliance lead lets a release of the agents work. Any of three people can stop it. */
export async function signRelease(ws: string, p: Person, action: Approval["action"], note: string): Promise<void> {
  if (action === "approved" && p.role !== "compliance") throw new NotAllowed("Only the compliance lead can approve the agents.");
  if (!mayStop(p)) throw new NotAllowed("Only the compliance lead, the Chief Underwriting Officer or the head of operations can stop the agents.");
  if (note.trim().length < 10) throw new NotAllowed("Give your reason in a sentence. It is kept with your name.");
  const [last] = await listApprovals(ws);
  if (action === "stopped" ? last?.action === "stopped" : last?.action === "approved" && last.release === RELEASE) throw new NotAllowed(action === "stopped" ? "The agents are already stopped." : `Release ${RELEASE} is already approved.`);
  await query("insert into first_read.approvals (ws, n, release, action, by_person, note, at) values ($1,$2,$3,$4,$5,$6,now())", [ws, (last?.n ?? 0) + 1, RELEASE, action, p.id, note.trim()]);
}

export const mayStop = (p: Person) => ["compliance", "cuo", "operations"].includes(p.role);
