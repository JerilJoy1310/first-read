"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { agentsHeld, signRelease, type Approval } from "@/lib/approval";
import { closeOther, decide, NotAllowed, passOn, reopen, sendQuestions, setFact, settle, take, waive, type DecisionInput } from "@/lib/desk";
import { publishGuide } from "@/lib/guide-desk";
import { Stale } from "@/lib/db/store";
import type { Guide } from "@/lib/domain/guide";
import { person } from "@/lib/domain/people";
import { useRun as countRun } from "@/lib/limits";
import { prepare } from "@/lib/pipeline";
import { getSession, home, readCookie, writeCookie, type Session } from "@/lib/session";
import { createWorkspace, resetWorkspace, setupStatus, workspaceExists } from "@/lib/workspace";

export type Result = { ok: true } | { ok: false; error: string };

/** Every action finds out for itself who is asking. Nothing about identity comes from the page. */
async function run(fn: (s: Session) => Promise<unknown>, ...paths: string[]): Promise<Result> {
  const s = await getSession();
  if (!s) return { ok: false, error: "Your session has ended. Go back to the start and choose who you are." };
  try {
    await fn(s);
  } catch (e) {
    if (e instanceof NotAllowed || e instanceof Stale) {
      for (const p of paths) revalidatePath(p);
      return { ok: false, error: e.message };
    }
    console.error("[action]", e);
    return { ok: false, error: "That did not go through. Nothing was changed. Try again in a moment." };
  }
  for (const p of paths) revalidatePath(p);
  return { ok: true };
}

const filePath = (ref: number) => `/file/${ref}`;

/** The brief describes the facts, so when a person changes the facts the brief is written again. */
function rewriteLater(ws: string, ref: number) {
  after(async () => {
    if (((await agentsHeld(ws)) ?? (await countRun(ws))) === null) await prepare(ws, ref, "update");
  });
}

export async function signIn(personId: string): Promise<Result> {
  const p = person(personId);
  if (!p) return { ok: false, error: "Choose one of the people listed." };
  const c = await readCookie();
  let ws = c?.ws ?? null;
  if (!ws || !(await workspaceExists(ws))) {
    if (!(await setupStatus()).ready) return { ok: false, error: "The sample desk is still being prepared. Try again in a few minutes." };
    ws = await createWorkspace();
  }
  await writeCookie({ ws, person: p.id });
  redirect(home(p));
}

/** Back to the front door. The desk is kept, so whoever signs in next finds it as it was. */
export async function signOut(): Promise<void> {
  const c = await readCookie();
  if (c) await writeCookie({ ws: c.ws, person: null });
  redirect("/");
}

export async function resetDesk(): Promise<Result> {
  const c = await readCookie();
  if (!c) return { ok: false, error: "There is nothing to reset yet." };
  await resetWorkspace(c.ws);
  revalidatePath("/", "layout");
  return { ok: true };
}

export async function setFactAction(ref: number, id: string, value: string, note?: string, rewrite = true) {
  return run(async (s) => {
    await setFact(s.ws, ref, s.person, id, value, note);
    if (rewrite) rewriteLater(s.ws, ref);
  }, filePath(ref));
}
export async function settleAction(ref: number, findingId: string, note: string) {
  return run(async (s) => {
    await settle(s.ws, ref, s.person, findingId, note);
    rewriteLater(s.ws, ref);
  }, filePath(ref));
}
export async function waiveAction(ref: number, missingId: string, note: string) {
  return run(async (s) => {
    await waive(s.ws, ref, s.person, missingId, note);
    rewriteLater(s.ws, ref);
  }, filePath(ref));
}
export async function rewriteAction(ref: number) {
  return run(async (s) => rewriteLater(s.ws, ref), filePath(ref));
}
/** After a failed run: put the file back in the queue and start the agents again. */
export async function retryAction(ref: number) {
  return run(async (s) => {
    const no = (await agentsHeld(s.ws)) ?? (await countRun(s.ws));
    if (no) throw new NotAllowed(no);
    const reply = await reopen(s.ws, ref);
    after(() => prepare(s.ws, ref, reply ? "reply" : "new"));
  }, filePath(ref), "/desk");
}
export async function sendQuestionsAction(ref: number, m: { subject: string; body: string }) {
  return run((s) => sendQuestions(s.ws, ref, s.person, m), filePath(ref), "/desk");
}
export async function passOnAction(ref: number) {
  return run((s) => passOn(s.ws, ref, s.person), filePath(ref), "/desk");
}
export async function takeAction(ref: number) {
  return run((s) => take(s.ws, ref, s.person), filePath(ref), "/desk");
}
export async function decideAction(ref: number, input: DecisionInput) {
  return run((s) => decide(s.ws, ref, s.person, input), filePath(ref), "/desk", "/records", "/overview");
}
export async function closeOtherAction(ref: number) {
  return run((s) => closeOther(s.ws, ref, s.person), filePath(ref), "/desk");
}
export async function publishGuideAction(guide: Guide, note: string) {
  return run((s) => publishGuide(s.ws, s.person, guide, note), "/guide", "/desk");
}
export async function signReleaseAction(action: Approval["action"], note: string) {
  return run((s) => signRelease(s.ws, s.person, action, note), "/checks", "/desk");
}
