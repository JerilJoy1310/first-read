import "server-only";
import { createHash, timingSafeEqual } from "node:crypto";

const hash = (s: string) => createHash("sha256").update(s).digest();

/**
 * For the two addresses that start work with nobody signed in: the scheduled job and the setup.
 * On Vercel a missing secret lets nobody in. On a developer's machine none is needed.
 */
export function holdsSecret(req: Request): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return !process.env.VERCEL;
  return timingSafeEqual(hash(req.headers.get("authorization") ?? ""), hash(`Bearer ${secret}`));
}
