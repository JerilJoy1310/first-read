import "server-only";
import { mediaTypeOf } from "./documents/parse";

const MAX_FILES = 10;
/** Vercel accepts request bodies up to 4.5 MB, so the limit is set just below and explained to the user. */
const MAX_BYTES = 4_200_000;

export class BadUpload extends Error {}

export async function filesFrom(form: FormData): Promise<{ name: string; mediaType: string; data: Uint8Array }[]> {
  const files = form.getAll("files").filter((f): f is File => f instanceof File && f.size > 0);
  if (files.length > MAX_FILES) throw new BadUpload(`Attach up to ${MAX_FILES} files.`);
  if (files.reduce((a, f) => a + f.size, 0) > MAX_BYTES) throw new BadUpload("The attachments are too large. Keep them under 4 MB in total.");
  return Promise.all(
    files.map(async (f) => {
      const name = f.name.replace(/[^\p{L}\p{N} ._()&,'-]+/gu, "_").slice(0, 120);
      const mediaType = mediaTypeOf(name, f.type);
      if (!mediaType) throw new BadUpload(`${name}: send PDF, Excel, CSV, Word, text or image files.`);
      return { name, mediaType, data: new Uint8Array(await f.arrayBuffer()) };
    }),
  );
}

export const textField = (form: FormData, key: string, max: number) => String(form.get(key) ?? "").slice(0, max).trim();
