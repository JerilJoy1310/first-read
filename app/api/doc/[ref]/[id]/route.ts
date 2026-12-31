import { getBlob } from "@/lib/db/store";
import { getSession } from "@/lib/session";

/** The original file, exactly as the broker sent it. Only from the visitor's own desk. */
export async function GET(req: Request, { params }: { params: Promise<{ ref: string; id: string }> }) {
  const s = await getSession();
  if (!s) return new Response("Not signed in", { status: 401 });
  const { ref, id } = await params;
  const doc = Number.isInteger(Number(ref)) ? await getBlob(s.ws, Number(ref), id) : null;
  if (!doc) return new Response("Not found", { status: 404 });
  return new Response(new Uint8Array(doc.data), {
    headers: {
      "content-type": doc.media_type.startsWith("text/") ? "text/plain; charset=utf-8" : doc.media_type,
      "content-disposition": `inline; filename*=UTF-8''${encodeURIComponent(doc.name)}`,
      "cache-control": new URL(req.url).searchParams.has("v") ? "private, max-age=31536000, immutable" : "private, no-cache",
      "content-security-policy": "sandbox",
      "x-content-type-options": "nosniff",
    },
  });
}
