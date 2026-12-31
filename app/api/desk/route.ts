import { readCookie, writeCookie } from "@/lib/session";
import { createWorkspace, setupStatus, workspaceExists } from "@/lib/workspace";

/** Lay out a visitor's own desk while they are still reading the first page, so that signing in does not have to wait for it. */
export async function POST() {
  const c = await readCookie();
  if (c && (await workspaceExists(c.ws))) return Response.json({ ready: true });
  if (!(await setupStatus()).ready) return Response.json({ ready: false });
  await writeCookie({ ws: await createWorkspace(), person: null });
  return Response.json({ ready: true });
}
