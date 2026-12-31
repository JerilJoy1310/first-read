import { agentsHeld } from "@/lib/approval";
import { query } from "@/lib/db";
import { prepare, STALE_MS, type Trigger } from "@/lib/pipeline";

export const maxDuration = 300;

/**
 * Runs on a schedule (vercel.json). Picks up any run whose server died, clears demo desks nobody
 * has opened for three weeks, and keeps the database from being paused for inactivity.
 */
export async function GET(req: Request) {
  if (process.env.CRON_SECRET && req.headers.get("authorization") !== `Bearer ${process.env.CRON_SECRET}`) return new Response("Not allowed", { status: 401 });
  const quiet = await query<{ ws: string; ref: number; trigger: Trigger }>("select ws, ref, trigger from first_read.runs where state = 'running' and beat_at < now() - ($1 || ' milliseconds')::interval order by started_at limit 5", [String(STALE_MS)]);
  await Promise.all(quiet.map(async (r) => (await agentsHeld(r.ws)) ?? prepare(r.ws, r.ref, r.trigger)));
  const [{ n }] = await query<{ n: number }>("select first_read.purge_workspaces() as n");
  return Response.json({ resumed: quiet.length, cleared: n });
}
