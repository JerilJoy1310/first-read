import * as XLSX from "@e965/xlsx";
import { extractText, extractTextItems, getDocumentProxy } from "unpdf";
import type { DocText } from "../domain/evidence";

/** File types a broker might send, and how we read each one. */
export const ACCEPTED: Record<string, DocText["media"]> = {
  "application/pdf": "pdf",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": "sheet",
  "application/vnd.ms-excel": "sheet",
  "text/csv": "sheet",
  "text/plain": "text",
  "message/rfc822": "text",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "text",
  "image/png": "image",
  "image/jpeg": "image",
};

const BY_EXTENSION: Record<string, string> = {
  pdf: "application/pdf",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  xls: "application/vnd.ms-excel",
  csv: "text/csv",
  txt: "text/plain",
  eml: "message/rfc822",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
};

/** Browsers often send no type, or a wrong one, so the extension decides. */
export function mediaTypeOf(name: string, given?: string): string | null {
  const t = BY_EXTENSION[name.split(".").pop()?.toLowerCase() ?? ""];
  return t ?? (given && ACCEPTED[given] ? given : null);
}

/** Type smaller than this cannot be read on paper. White-on-white tricks nearly always use it. */
const TINY = 5;
const MAX_PAGES = 40;
const MAX_ROWS = 400;
/** Longer than any answer on a form. What is beyond it is not read. */
const MAX_CELL = 2_000;

export async function readDocument(id: string, name: string, mediaType: string, data: Uint8Array): Promise<DocText> {
  const media = ACCEPTED[mediaType];
  if (!media) throw new Error(`${name}: this type of file is not supported.`);

  if (media === "pdf") {
    const pdf = await getDocumentProxy(new Uint8Array(data));
    if (pdf.numPages > MAX_PAGES) throw new Error(`${name} has ${pdf.numPages} pages. The limit is ${MAX_PAGES}.`);
    const [{ text }, { items }] = await Promise.all([extractText(pdf, { mergePages: false }), extractTextItems(pdf)]);
    return {
      id, name, media,
      pages: text.map((t, i) => {
        const tiny = (items[i] ?? []).filter((x) => x.str.trim() && x.fontSize > 0 && x.fontSize < TINY).map((x) => x.str).join(" ").trim();
        return { n: i + 1, text: t, scanned: t.replace(/\s/g, "").length < 20, ...(tiny.split(/\s+/).length > 5 ? { tiny } : {}) };
      }),
    };
  }

  if (media === "sheet") {
    const wb = XLSX.read(data, { type: "array", cellDates: true, dense: false });
    const sheets = wb.SheetNames.slice(0, 5).map((s) => ({
      name: s,
      rows: (XLSX.utils.sheet_to_json(wb.Sheets[s], { header: 1, raw: true, defval: null, blankrows: true }) as (string | number | boolean | Date | null)[][])
        .slice(0, MAX_ROWS)
        .map((r) => r.slice(0, 40).map((c) => (c instanceof Date ? c.toISOString().slice(0, 10) : typeof c === "string" ? c.slice(0, MAX_CELL).trim() || null : c))),
    }));
    return { id, name, media, sheets, pages: sheets.map((s, i) => ({ n: i + 1, text: sheetText(s), scanned: false })) };
  }

  if (media === "image") return { id, name, media, pages: [{ n: 1, text: "", scanned: true }] };

  let text: string;
  if (mediaType.endsWith("wordprocessingml.document")) {
    const mammoth = await import("mammoth");
    text = (await mammoth.extractRawText({ buffer: Buffer.from(data) })).value;
  } else {
    text = new TextDecoder().decode(data);
  }
  return { id, name, media, pages: [{ n: 1, text: text.slice(0, 60_000), scanned: false }] };
}

/** A5, AB12: what people call a cell. Rows count from 1, columns from 0. */
export function columnName(i: number): string {
  let s = "";
  for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
}
export function columnIndex(name: string): number {
  return [...name.toUpperCase()].reduce((a, ch) => a * 26 + ch.charCodeAt(0) - 64, 0) - 1;
}

/** The sheet as text with cell references, so an agent can point at a cell. */
export function sheetText(s: { name: string; rows: (string | number | boolean | null)[][] }): string {
  return s.rows
    .map((r, i) => {
      const cells = r.map((c, j) => (c === null || c === "" ? null : `${columnName(j)}${i + 1}: ${c}`)).filter(Boolean);
      return cells.length ? cells.join(" | ") : null;
    })
    .filter(Boolean)
    .join("\n");
}
