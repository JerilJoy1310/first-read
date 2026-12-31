import { squash } from "./evidence";

/** Where a quote sits in a text, ignoring spacing and typographic differences. Used to draw the yellow mark. */
export function findRange(text: string, quote: string): [number, number] | null {
  const q = squash(quote);
  if (!q) return null;
  let s = "";
  const at: number[] = [];
  for (let i = 0; i < text.length; i++) {
    for (const c of squash(text[i])) {
      s += c;
      at.push(i);
    }
  }
  const k = s.indexOf(q);
  return k < 0 ? null : [at[k], at[k + q.length - 1] + 1];
}
