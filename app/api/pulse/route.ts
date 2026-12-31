import { deskStamp, fileStamp } from "@/lib/db/store";
import { getSession } from "@/lib/session";

/** Has anything changed? One short line that is the same as long as the desk, or one file, is the same. */
export async function GET(req: Request) {
  const s = await getSession();
  if (!s) return new Response("Not signed in", { status: 401 });
  const file = Number(new URL(req.url).searchParams.get("file"));
  return new Response(await (file ? fileStamp(s.ws, file) : deskStamp(s.ws)), { headers: { "cache-control": "no-store" } });
}
