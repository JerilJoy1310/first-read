import { after } from "next/server";
import { buildTemplate, runEvaluation, runReplies, setupStatus } from "@/lib/workspace";

export const maxDuration = 800;

/**
 * Prepares the sample desk after a release, using the real agents, then scores them.
 * Needs no password: once a version is built this only reports that it is ready.
 */
export async function GET() {
  const status = await setupStatus();
  if (!status.ready || status.scored < status.of || !status.replies) {
    after(async () => {
      if (!status.ready) await buildTemplate();
      if (!(await setupStatus()).ready) return;
      await runReplies();
      await runEvaluation();
    });
  }
  return Response.json(status, { headers: { "cache-control": "no-store" } });
}
