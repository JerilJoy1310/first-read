import { field } from "../domain/fields";
import { calm, parseValue, stateCode } from "../domain/parse";
import type { DocText } from "../domain/evidence";
import type { Cell } from "../domain/merge";
import type { Value } from "../domain/types";
import { columnIndex } from "./parse";

/** What the spreadsheet agent decides: what each column means and which rows are locations. */
export interface SheetMap {
  sheet: string;
  first_row: number;
  last_row: number;
  total_row: number | null;
  in_thousands: boolean;
  columns: { column: string; means: string }[];
}

/**
 * The agent reads the headings; code copies the numbers.
 * No figure from a spreadsheet ever passes through a model, so none can be mistyped by one.
 */
export function applySheetMap(doc: DocText, map: SheetMap): { locations: { cells: Cell[] }[]; printedTotal: { value: number; source: Cell["source"] } | null } {
  const sheet = doc.sheets?.find((s) => s.name === map.sheet) ?? doc.sheets?.[0];
  if (!sheet) return { locations: [], printedTotal: null };
  const scale = map.in_thousands ? 1000 : 1;
  const at = (row: number, col: string): Value => sheet.rows[row - 1]?.[columnIndex(col)] ?? null;
  const source = (row: number, col: string) => ({ doc: doc.id, page: (doc.sheets?.indexOf(sheet) ?? 0) + 1, sheet: sheet.name, cell: `${col.toUpperCase()}${row}` });

  const locations: { cells: Cell[] }[] = [];
  const [from, to] = [Math.max(1, Math.round(map.first_row)), Math.min(sheet.rows.length, Math.round(map.last_row))];
  for (let row = from; row <= to; row++) {
    const cells: Cell[] = [];
    for (const { column, means } of map.columns) {
      const raw = at(row, column);
      if (raw === null || raw === "") continue;
      if (means === "full_address" || means === "address") {
        // Whatever the agent called the column, a cell with a city and state in it is split.
        for (const c of splitAddress(calm(String(raw), "name"))) if (!cells.some((x) => x.key === c.key)) cells.push({ ...c, source: source(row, column), trust: "cell" });
        continue;
      }
      if (means === "name" && /^#?\d+$/.test(String(raw).trim())) continue; // a row number is not a name
      let f;
      try {
        f = field("location", means);
      } catch {
        continue; // "ignore" or anything we do not use
      }
      let value = parseValue(f.type, raw);
      if (value === null) continue;
      if (f.type === "money" && typeof value === "number") value = value * scale;
      if (f.key === "state") value = stateCode(value) ?? value;
      else if (f.type === "text" && typeof value === "string") value = calm(value, f.key === "name" || f.key === "city" ? "name" : "sentence");
      cells.push({ key: f.key, value, source: source(row, column), trust: "cell" });
    }
    // A subtotal in the middle of a schedule looks like a building with no address. It is not one.
    const place = cells.some((c) => ["address", "city", "state", "zip", "year_built", "area_sqft"].includes(c.key));
    if (!place && sheet.rows[row - 1].some((v) => typeof v === "string" && /\b(sub[- ]?)?totals?\b/i.test(v))) continue;
    if (cells.length >= 3) locations.push({ cells });
  }

  let printedTotal = null;
  const totalCol = map.columns.find((c) => c.means === "total_value")?.column;
  if (map.total_row && totalCol) {
    const row = Math.round(map.total_row);
    const v = parseValue("money", at(row, totalCol));
    if (typeof v === "number") printedTotal = { value: v * scale, source: source(row, totalCol) };
  }
  return { locations, printedTotal };
}

/** A spreadsheet cell can hold 32,000 characters. Nobody's address does. */
const LONGEST_ADDRESS = 300;

/** "2901 S Lynhurst Dr, Indianapolis, IN 46241" into its parts. Also takes a line break for a comma and a state in full. */
export function splitAddress(s: string): { key: string; value: string }[] {
  const lines = s.slice(0, LONGEST_ADDRESS * 10).split(/[\r\n]+/).map((x) => x.split(/\s+/).filter(Boolean).join(" ")).filter(Boolean);
  const whole = lines.join(", ").slice(0, LONGEST_ADDRESS).trim();
  const t = whole.split(",").map((x) => x.trim()).filter((x, i, all) => x || i === 0 || i === all.length - 1).join(", ").replace(/,? ?(?:USA|United States)\.?$/i, "");
  const m = /^(.*?),\s*([^,]+?),?\s+([A-Za-z]{2}|(?:New |North |South |West |Rhode )?[A-Za-z]{4,})\.?,?\s*(\d{5})?(?:-\d{4})?$/.exec(t);
  const state = m && stateCode(m[3]);
  if (!m || !state) return [{ key: "address", value: t }];
  return [
    { key: "address", value: m[1].trim() },
    { key: "city", value: m[2].trim() },
    { key: "state", value: state },
    ...(m[4] ? [{ key: "zip", value: m[4] }] : []),
  ];
}
