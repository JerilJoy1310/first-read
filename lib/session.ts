import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { deskStamp, fileStamp } from "./db/store";
import { person } from "./domain/people";
import type { Person } from "./domain/types";
import { workspaceExists } from "./workspace";

/**
 * Who is using the desk. In the demo you pick a person; in production this is single sign-on.
 * Either way the server decides who you are from a signed cookie, never from anything the page sends.
 */
export interface Session {
  ws: string;
  person: Person;
}

const COOKIE = "first_read";

function secret(): string {
  const s = process.env.SESSION_SECRET;
  if (s) return s;
  if (process.env.VERCEL) throw new Error("SESSION_SECRET is not set");
  return "only-for-local-development";
}
const sign = (s: string) => createHmac("sha256", secret()).update(s).digest("base64url");

export function seal(v: { ws: string; person: string | null }): string {
  const body = Buffer.from(JSON.stringify(v)).toString("base64url");
  return `${body}.${sign(body)}`;
}

export function unseal(raw: string | undefined): { ws: string; person: string | null } | null {
  const [body, mac] = (raw ?? "").split(".");
  if (!body || !mac) return null;
  const a = Buffer.from(mac), b = Buffer.from(sign(body));
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  try {
    return JSON.parse(Buffer.from(body, "base64url").toString());
  } catch {
    return null;
  }
}

export async function readCookie() {
  return unseal((await cookies()).get(COOKIE)?.value);
}

export async function writeCookie(v: { ws: string; person: string | null }) {
  (await cookies()).set(COOKIE, seal(v), { httpOnly: true, sameSite: "lax", secure: Boolean(process.env.VERCEL), path: "/", maxAge: 60 * 60 * 24 * 30 });
}

export async function getSession(): Promise<Session | null> {
  const c = await readCookie();
  const p = person(c?.person);
  return c && p ? { ws: c.ws, person: p } : null;
}

/**
 * For pages: no session, or a desk that has been cleared away, goes back to the front door.
 * The stamp is read before the page's own data, so anything that changes in between shows up as a difference.
 */
export async function needSession(ref?: number): Promise<Session & { stamp: string }> {
  const s = await getSession();
  if (!s) redirect("/");
  const [there, stamp] = await Promise.all([workspaceExists(s.ws), ref ? fileStamp(s.ws, ref) : deskStamp(s.ws)]);
  if (!there) redirect("/");
  return { ...s, stamp };
}

export const home = (p: Person) => ({ assistant: "/desk", underwriter: "/desk", cuo: "/overview", operations: "/overview", compliance: "/records" })[p.role];
