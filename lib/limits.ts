import "server-only";
import { query } from "./db";

/** The link is public and every run costs money, so there is a ceiling per visitor and per day. */
const PER_VISITOR = Number(process.env.RUNS_PER_VISITOR ?? 30);
const PER_DAY = Number(process.env.RUNS_PER_DAY ?? 300);

export async function useRun(ws: string): Promise<string | null> {
  const day = new Date().toISOString().slice(0, 10);
  const [mine] = await query<{ live_runs: number }>("update first_read.workspaces set live_runs = live_runs + 1 where id = $1 and live_runs < $2 returning live_runs", [ws, PER_VISITOR]);
  if (!mine) return `This demo desk has used its ${PER_VISITOR} live runs. Everything already on it still works.`;
  const [all] = await query<{ runs: number }>("insert into first_read.usage_days (day, runs) values ($1, 1) on conflict (day) do update set runs = first_read.usage_days.runs + 1 returning runs", [day]);
  if (all.runs > PER_DAY) return "The demo has reached its limit of live runs for today. Everything already on the desk still works, and live runs start again tomorrow.";
  return null;
}
