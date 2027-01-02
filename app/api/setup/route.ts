import { after } from "next/server";
import { holdsSecret } from "@/lib/guard";
import { buildTemplate, runEvaluation, runReplies, setupStatus } from "@/lib/workspace";

export const maxDuration = 800;

/**
 * Prepares the sample desk after a release, using the real agents, then scores them.
 * Anyone may see how far it is. Only a caller with the secret can start it, because it pays for the agents.
 */
export async function GET(req: Request) {
  const status = await setupStatus();
  if (holdsSecret(req) && (!status.ready || status.scored < status.of || !status.replies)) {
    after(async () => {
      if (!status.ready) await buildTemplate();
      if (!(await setupStatus()).ready) return;
      await runReplies();
      await runEvaluation();
    });
  }
  return Response.json(status, { headers: { "cache-control": "no-store" } });
}
