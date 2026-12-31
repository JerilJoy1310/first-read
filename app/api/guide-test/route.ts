import { currentGuide } from "@/lib/db/store";
import { NotAllowed } from "@/lib/desk";
import type { Guide } from "@/lib/domain/guide";
import { tryGuide, validGuide } from "@/lib/guide-desk";
import { getSession } from "@/lib/session";

/** Which files on the desk would be treated differently under a changed guide. Changes nothing. */
export async function POST(req: Request) {
  const s = await getSession();
  if (!s) return Response.json({ error: "Your session has ended." }, { status: 401 });
  try {
    const next = (await req.json()) as Guide;
    return Response.json(await tryGuide(s.ws, validGuide(next, (await currentGuide(s.ws)).body)));
  } catch (e) {
    return Response.json({ error: e instanceof NotAllowed ? e.message : "Check the numbers and try again." }, { status: 400 });
  }
}
