import { after } from "next/server";
import { getSubmission, latestRun, listSteps } from "@/lib/db/store";
import { prepare, STALE_MS, type Trigger } from "@/lib/pipeline";
import { getSession } from "@/lib/session";

export const maxDuration = 300;

/** What the agents are doing right now. Also the safety net: a run that has gone quiet is picked up from here. */
export async function GET(_req: Request, { params }: { params: Promise<{ ref: string }> }) {
  const s = await getSession();
  if (!s) return Response.json({ error: "Not signed in" }, { status: 401 });
  const ref = Number((await params).ref);
  const [sub, run] = [await getSubmission(s.ws, ref), await latestRun(s.ws, ref)];
  if (!sub) return Response.json({ error: "Not found" }, { status: 404 });
  const quiet = run?.state === "running" && Date.now() - run.beat_at.getTime() > STALE_MS;
  const never = sub.state === "reading" && (!run || run.state !== "running") && Date.now() - sub.received_at.getTime() > 20_000;
  if (quiet || never) after(() => prepare(s.ws, ref, (quiet ? run!.trigger : sub.file ? "reply" : "new") as Trigger));
  const steps = run ? await listSteps(s.ws, ref, run.id) : [];
  return Response.json(
    { state: sub.state, run: run ? { id: run.id, state: run.state, trigger: run.trigger, startedAt: run.started_at, finishedAt: run.finished_at } : null, steps: steps.map((x) => ({ key: x.key, agent: x.agent, title: x.title, state: x.state, note: x.note, startedAt: x.started_at, finishedAt: x.finished_at })) },
    { headers: { "cache-control": "no-store" } },
  );
}
