import "server-only";
import { createHash, timingSafeEqual } from "node:crypto";

const hash = (s: string) => createHash("sha256").update(s).digest();

/**
 * Did one of our own pages send this? Browsers say where a request comes from, and another site
 * cannot change what they say. Without this, a page elsewhere could have a visitor's desk replaced.
 */
export function fromOurPages(req: Request): boolean {
  const site = req.headers.get("sec-fetch-site");
  if (site) return site === "same-origin";
  const origin = req.headers.get("origin");
  return origin === null || (URL.canParse(origin) && new URL(origin).host === req.headers.get("host"));
}

/**
 * For the two addresses that start work with nobody signed in: the scheduled job and the setup.
 * On Vercel a missing secret lets nobody in. On a developer's machine none is needed.
 */
export function holdsSecret(req: Request): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return !process.env.VERCEL;
  return timingSafeEqual(hash(req.headers.get("authorization") ?? ""), hash(`Bearer ${secret}`));
}
