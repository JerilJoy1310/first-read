import { beforeAll, describe, expect, it } from "vitest";
import { query } from "../lib/db";
import { currentGuide, getSubmission, latestRun, listDecisions, listDocs, listEvents, listMessages, listSteps, listSubmissions } from "../lib/db/store";
import { fromOurPages, holdsSecret } from "../lib/guard";
import { useRun as countRun } from "../lib/limits";
import { decide, decisionEmail, passOn, sendQuestions, setFact, settle } from "../lib/desk";
import { agentsHeld, listApprovals, RELEASE, signRelease } from "../lib/approval";
import { groupsFor } from "../lib/desk-view";
import { get, val } from "../lib/domain/file";
import { person } from "../lib/domain/people";
import { canonical, firstBreak, sha256 } from "../lib/domain/record";
import { score, type ReplyScore } from "../lib/evaluate";
import { deliver, deliverReply, prepare, STALE_MS, toResume } from "../lib/pipeline";
import { brokerOf, sample, SAMPLES, sampleEmail, sampleReply } from "../lib/samples";
import { buildTemplate, createWorkspace, resetWorkspace, runReplies, setupStatus, TEMPLATE } from "../lib/workspace";
import { readFile } from "node:fs/promises";
import { askAgent } from "../lib/agents/ask";
import { cells, readerAgent } from "../lib/agents/reader";
import { mediaTypeOf, readDocument } from "../lib/documents/parse";
import { merge } from "../lib/domain/merge";
import { calls, fakeAgents } from "./fake-agents";

/** The whole path, from email to sealed decision, with the models replaced by a stand-in. */
const TODAY = "2026-12-31";
const maya = person("maya")!, owen = person("owen")!, priya = person("priya")!, ruth = person("ruth")!, marcus = person("marcus")!;
let ws = "";
const file = async (ref: number) => (await getSubmission(ws, ref))!.file!;

beforeAll(async () => {
  await buildTemplate(fakeAgents, TODAY);
  ws = await createWorkspace();
});

describe("preparing the sample desk", () => {
  it("prepares every submission", async () => {
    expect((await setupStatus()).ready).toBe(true);
  });

  for (const c of SAMPLES.filter((x) => x.group === "desk")) {
    it(`${c.key}: reads the papers and reaches the right place`, async () => {
      const s = score(c, (await getSubmission(TEMPLATE, c.ref))!.file!, { seconds: 0, cost: 0 });
      expect({ wrong: s.facts.wrong, missed: s.facts.missed, invented: s.facts.invented }).toEqual({ wrong: [], missed: [], invented: [] });
      expect(s.missing.found.sort()).toEqual([...(c.truth.missing ?? [])].sort());
      expect(s.rules.found.sort()).toEqual([...(c.truth.hits ?? [])].sort());
      expect(s.lane.found).toBe(c.truth.lane);
      if (c.truth.decision) expect(s.decision.found).toBe(c.truth.decision);
      expect(s.special.filter((x) => !x.ok)).toEqual([]);
    });
  }

  it("reads values in thousands as dollars", async () => {
    expect(val(await file(48203), "location.3.building_value")).toBe(11_300_000);
  });
  it("finds the business's name when the email does not give it", async () => {
    expect((await getSubmission(ws, 48213))!.insured).toBe("Halvorsen Logistics LLC");
  });
  it("marks facts read from a scan, so a person knows to look", async () => {
    const f = await file(48210);
    expect(f.facts.filter((x) => x.group === "claim" && x.trust === "scan").length).toBeGreaterThan(0);
  });
  it("tells the appetite agent the types of business but not which ones are closed", () => {
    const p = calls.find((c) => c.agent === "appetite")!;
    expect(p.prompt).not.toMatch(/decline|closed/i);
  });
});

describe("a visitor's copy", () => {
  it("has a whole record of its own for every submission", async () => {
    for (const c of SAMPLES.filter((x) => x.group === "desk")) expect(firstBreak(c.ref, await listEvents(ws, c.ref))).toBeNull();
  });
  it("shows emails as old as they were meant to be", async () => {
    const s = (await getSubmission(ws, 48213))!;
    expect(Math.round((Date.now() - s.received_at.getTime()) / 60_000)).toBeGreaterThanOrEqual(40);
    expect(Math.round((Date.now() - s.received_at.getTime()) / 60_000)).toBeLessThan(45);
  });
  it("keeps the sealed copy of a decision matching its fingerprint", async () => {
    const [d] = await listDecisions(ws, 48198);
    expect(sha256(canonical(d.snapshot))).toBe(d.snapshot_sha256);
    const e = (await listEvents(ws, 48198)).find((x) => x.action === "declined")!;
    expect((e.detail as { snapshot_sha256: string }).snapshot_sha256).toBe(d.snapshot_sha256);
  });
  it("does not leak changes into another copy", async () => {
    const other = await createWorkspace();
    await setFact(other, 48211, maya, "location.1.year_built", "1998");
    expect(get(await file(48211), "location.1.year_built")).toBeUndefined();
    await resetWorkspace(other);
    expect(get((await getSubmission(other, 48211))!.file!, "location.1.year_built")).toBeUndefined();
  });
});

describe("the assistant's work", () => {
  it("asks the broker once, for everything, and records it", async () => {
    const f = await file(48211);
    expect(f.draft?.body).toMatch(/year built for Dayton, Toledo and Akron/);
    await sendQuestions(ws, 48211, maya, { subject: f.draft!.subject, body: f.draft!.body });
    const s = (await getSubmission(ws, 48211))!;
    expect(s.state).toBe("broker");
    expect(s.first_response_at).not.toBeNull();
    expect((await listMessages(ws, 48211)).at(-1)).toMatchObject({ direction: "out", kind: "question", by_person: "maya" });
  });

  it("takes the broker's answer, fills the gaps and moves the file on", async () => {
    await deliverReply(ws, 48211, (await sampleReply(sample("delmar")!))!);
    await prepare(ws, 48211, "reply", { call: fakeAgents, today: TODAY });
    const s = (await getSubmission(ws, 48211))!;
    expect(val(s.file!, "location.3.year_built")).toBe(1966);
    expect(s.file!.missing).toEqual([]);
    expect(s).toMatchObject({ state: "underwriter", owner: "priya", lane: "decide" }); // $18.4m is above what Owen may quote
    expect(s.file!.recommendation?.decision).toBe("quote");
  });

  it("lets a correction settle a disagreement between documents", async () => {
    expect((await file(48209)).findings.map((f) => f.id)).toEqual(expect.arrayContaining(["conflict.total_value", "conflict.locations_count"]));
    await setFact(ws, 48209, maya, "account.locations_count", "2", "Broker confirmed by phone");
    const f = await file(48209);
    expect(f.findings.find((x) => x.id === "conflict.locations_count")).toMatchObject({ state: "settled", settled: { by: "maya" } });
    expect(get(f, "account.locations_count")).toMatchObject({ value: 2, trust: "person", person: { action: "corrected", was: 3 } });
  });

  it("keeps only what is still unanswered after a partial reply", async () => {
    await sendQuestions(ws, 48209, maya, { subject: "Questions", body: "Please see our questions about Lakefront." });
    await deliverReply(ws, 48209, (await sampleReply(sample("lakefront")!))!);
    await prepare(ws, 48209, "reply", { call: fakeAgents, today: TODAY });
    const s = (await getSubmission(ws, 48209))!;
    expect(s.file!.findings.filter((f) => f.blocking && f.state !== "settled").map((f) => f.id)).toEqual(["ask.P7"]);
    expect(s.state).toBe("assistant");
    // What the broker did say stays on the file, and the next email is written knowing it.
    expect(s.file!.findings.find((f) => f.id === "ask.P7")!.heard).toBe("Answered in the reply.");
    expect(calls.filter((c) => c.agent === "broker email").at(-1)!.prompt).toContain("we asked before, and the broker's answer was: Answered in the reply.");
    await settle(ws, 48209, maya, "ask.P7", "New rebuild costs are on their way. Priya is happy to look without them.");
    expect((await getSubmission(ws, 48209))!.lane).toBe("refer");
    await passOn(ws, 48209, maya);
    expect((await getSubmission(ws, 48209))!.owner).toBe("priya");
    expect(await query("select id from first_read.policy_records where ws = $1 and ref = 48209", [ws])).toEqual([]); // nothing is decided yet
  });
});

describe("asking about a file", () => {
  it("shows only words that are really in the documents, and facts that are really on the file", async () => {
    const docs = await listDocs(ws, 48210), letter = docs.find((d) => /letter/i.test(d.name))!;
    const quote = "single fryer fire in 2024";
    const call = (async () => ({
      output: { answer: "The letter gives one fire \u2014 the older report shows another.", in_file: true, evidence: [{ doc: letter.id, page: 1, quote }, { doc: letter.id, page: 1, quote: "we have never had a fire" }, { doc: "nowhere.pdf", page: 1, quote }], facts: ["claim.2.incurred", "claim.99.incurred"] },
      model: "stand-in", cost: 0, tokensIn: 0, tokensOut: 0, ms: 0,
    })) as unknown as Parameters<typeof askAgent>[0];
    const { output } = await askAgent(call, { question: "How many fires?", file: await file(48210), readings: docs.flatMap((d) => (d.reading ? [d.reading] : [])), docs: docs.flatMap((d) => (d.content ? [{ text: d.content, kind: d.kind }] : [])) });
    expect(output.evidence.map((e) => e.source.quote)).toEqual([quote]);
    expect(output.facts).toEqual(["claim.2.incurred"]);
    expect(output.answer).toBe("The letter gives one fire, the older report shows another.");
  });
});

describe("deciding", () => {
  it("writes the broker a short, clear answer in the underwriter's name", async () => {
    const no = decisionEmail(await file(48210), owen, "decline")!;
    expect(no.body).toContain("Thank you for sending us Ridgeway Foods, Inc. We are not able to offer terms");
    expect(no.body).toContain("Owen Blake");
    expect(decisionEmail(await file(48207), owen, "quote")!.body).toContain("Thank you for sending us Tolland Furniture Company. We would like to quote");
  });
  it("refuses anyone who is not an underwriter", async () => {
    for (const p of [maya, marcus]) await expect(decide(ws, 48207, p, { decision: "quote", reason: "Looks good to me." })).rejects.toThrow(/Only an underwriter/);
  });
  it("refuses a decision without a reason", async () => {
    await expect(decide(ws, 48207, owen, { decision: "quote", reason: "ok" })).rejects.toThrow(/reason/);
  });
  it("refuses a quote above the person's authority, whatever the screen shows", async () => {
    await expect(decide(ws, 48203, owen, { decision: "quote", reason: "I would like to quote this one." })).rejects.toThrow(/\$10m/);
    await expect(decide(ws, 48203, priya, { decision: "quote", reason: "I would like to quote this one." })).rejects.toThrow(/\$50m/);
  });
  it("asks why when a person goes against the recommendation", async () => {
    await expect(decide(ws, 48207, owen, { decision: "decline", reason: "I do not like the finishing area." })).rejects.toThrow(/differently/);
  });
  it("records a decision with a sealed copy of what the person saw", async () => {
    await decide(ws, 48207, priya, { decision: "quote", reason: "Good protections, two small claims, and the survey is recent." });
    const s = (await getSubmission(ws, 48207))!;
    expect(s.state).toBe("decided");
    const [d] = await listDecisions(ws, 48207);
    expect(d).toMatchObject({ decision: "quote", by_person: "priya", against: false });
    const snap = d.snapshot as { documents: { sha256: string }[]; guide: { version: number }; file: { facts: unknown[] }; agents: unknown[]; agents_approved: { release: number; by: string } };
    expect(snap.agents_approved).toMatchObject({ release: RELEASE, by: "marcus" });
    expect(snap.documents).toHaveLength(5);
    expect(snap.guide.version).toBe(1);
    expect(snap.file.facts.length).toBeGreaterThan(30);
    expect(snap.agents.length).toBeGreaterThan(3);
    expect(firstBreak(48207, await listEvents(ws, 48207))).toBeNull();
  });
  it("creates one record in the policy system, once, with nothing retyped", async () => {
    const rows = await query<{ fields: Record<string, unknown>; status: string }>("select fields, status from first_read.policy_records where ws = $1 and ref = 48207", [ws]);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ status: "Ready to rate", fields: { INSURED_NM: "Tolland Furniture Company", EFF_DT: "2027-02-01" } });
  });
  it("lets an underwriter pass up what is above their limit, without calling it a disagreement", async () => {
    const w = await createWorkspace();
    await decide(w, 48207, owen, { decision: "refer", reason: "Above my limit. The finishing area looks well protected to me." });
    expect((await getSubmission(w, 48207))!).toMatchObject({ state: "underwriter", owner: "priya" });
    expect((await listDecisions(w, 48207))[0].against).toBe(false);
  });
  it("closes the file once decided", async () => {
    await expect(decide(ws, 48207, ruth, { decision: "decline", reason: "Changed our minds about this one." })).rejects.toThrow(/decided/);
    await expect(setFact(ws, 48207, maya, "account.payroll", "1")).rejects.toThrow(/decided/);
  });
  it("passes a referral up to someone who can decide it", async () => {
    await decide(ws, 48203, ruth, { decision: "quote", reason: "New roof and windows at Myrtle Beach. Quote with a named storm deductible." });
    expect((await listDecisions(ws, 48203))[0].against).toBe(false);
  });
  it("lets only the CUO make an exception to a decline", async () => {
    await expect(decide(ws, 48210, priya, { decision: "quote", reason: "I think the fryers are under control now." })).rejects.toThrow(/exception/);
    await decide(ws, 48210, ruth, { decision: "quote", reason: "Suppression has been upgraded since the second fire.", againstReason: "The guide does not allow for the new cut-outs on all three lines." });
    expect((await listDecisions(ws, 48210))[0]).toMatchObject({ by_person: "ruth", against: true });
  });
});

describe("the desk", () => {
  it("lists open files oldest first for everyone, as Tarnfield works them today", async () => {
    const all = await listSubmissions(await createWorkspace());
    for (const p of [maya, owen, priya, ruth]) for (const g of groupsFor(p, all).filter((x) => x.title !== "Decided")) {
      const at = g.items.map((s) => s.received_at.getTime());
      expect(at).toEqual([...at].sort((a, b) => a - b));
    }
    expect(groupsFor(priya, all)[0].items.map((s) => s.ref)).toEqual([48207]);
    expect(groupsFor(ruth, all)[0].items.map((s) => s.ref)).toEqual([48203]);
  });
});

describe("approving the agents", () => {
  it("starts each desk with a release the compliance lead approved before the first file was read", async () => {
    const w = await createWorkspace();
    const [a] = await listApprovals(w);
    expect(a).toMatchObject({ n: 1, release: RELEASE, action: "approved", by_person: "marcus" });
    const all = await listSubmissions(w);
    expect(all.every((s) => s.received_at > a.at)).toBe(true);
    expect((await currentGuide(w)).created_at < a.at).toBe(true);
    const [d] = await listDecisions(w, 48198);
    expect(d.snapshot).toMatchObject({ agents_approved: { release: RELEASE, by: "marcus", at: a.at.toISOString() } });
    expect(sha256(canonical(d.snapshot))).toBe(d.snapshot_sha256);
  });
  it("lets three people stop the agents, and only the compliance lead start them again", async () => {
    const w = await createWorkspace();
    await expect(signRelease(w, owen, "stopped", "I would rather read these myself.")).rejects.toThrow(/Only the compliance lead/);
    await signRelease(w, ruth, "stopped", "Two wrong readings this morning. Stop until we know why.");
    expect(await agentsHeld(w)).toMatch(/Ruth Calloway has stopped the agents/);
    await expect(signRelease(w, ruth, "approved", "It was a bad scan, nothing more.")).rejects.toThrow(/Only the compliance lead can approve/);
    await expect(signRelease(w, marcus, "approved", "ok")).rejects.toThrow(/reason/);
    await signRelease(w, marcus, "approved", "Both were bad scans. Scores checked again and unchanged.");
    expect(await agentsHeld(w)).toBeNull();
    expect((await listApprovals(w)).map((a) => a.action)).toEqual(["approved", "stopped", "approved"]);
  });
  it("holds a release nobody has approved yet", async () => {
    await query("insert into first_read.workspaces (id, ready) values ('unsigned', true)");
    expect(await agentsHeld("unsigned")).toMatch(/has not been approved yet/);
    const w = await createWorkspace();
    await query("insert into first_read.approvals (ws, n, release, action, by_person, note, at) values ($1, 2, $2, 'approved', 'marcus', 'An older release, approved last month.', now())", [w, RELEASE - 1]);
    expect(await agentsHeld(w)).toMatch(/has not been approved yet/);
  });
});

describe("a public link", () => {
  it("does not restart a run that went quiet while the agents are stopped", async () => {
    const own = await createWorkspace();
    await query("update first_read.runs set state = 'running', beat_at = now() - interval '1 hour' where ws = $1 and ref = 48210", [own]);
    const now = async () => toResume(own, (await getSubmission(own, 48210))!, await latestRun(own, 48210));
    expect(await now()).toBe("new");
    await signRelease(own, marcus, "stopped", "Stopping them to look at a file.");
    expect(await now()).toBeNull();
    expect(STALE_MS).toBeLessThan(60 * 60_000);
  });
  it("counts a visitor's live runs across a fresh desk", async () => {
    const own = await createWorkspace();
    await countRun(own);
    await countRun(own);
    await resetWorkspace(own);
    const [w] = await query<{ live_runs: number }>("select live_runs from first_read.workspaces where id = $1", [own]);
    expect(w.live_runs).toBe(2);
  });
  it("lays out a desk only for its own pages, so that another site cannot replace a visitor's", () => {
    const ask = (headers: Record<string, string>) => fromOurPages(new Request("https://first-read.example/api/desk", { method: "POST", headers: { host: "first-read.example", ...headers } }));
    expect([ask({ "sec-fetch-site": "same-origin" }), ask({ origin: "https://first-read.example" }), ask({})]).toEqual([true, true, true]);
    expect([ask({ "sec-fetch-site": "cross-site" }), ask({ "sec-fetch-site": "same-site" }), ask({ "sec-fetch-site": "none" }), ask({ origin: "https://elsewhere.example" }), ask({ origin: "null" })]).toEqual([false, false, false, false, false]);
  });
  it("starts the setup and the scheduled job only for a caller with the secret", () => {
    const ask = (authorization?: string) => holdsSecret(new Request("https://first-read.example/api/cron", { headers: authorization ? { authorization } : {} }));
    const was = { secret: process.env.CRON_SECRET, vercel: process.env.VERCEL };
    try {
      process.env.VERCEL = "1";
      delete process.env.CRON_SECRET;
      expect([ask(), ask("Bearer "), ask("Bearer undefined")]).toEqual([false, false, false]);
      process.env.CRON_SECRET = "a long random string";
      expect([ask(), ask("Bearer something else"), ask("a long random string"), ask("Bearer a long random string")]).toEqual([false, false, false, true]);
    } finally {
      for (const [k, v] of [["CRON_SECRET", was.secret], ["VERCEL", was.vercel]] as const) v === undefined ? delete process.env[k] : (process.env[k] = v);
    }
  });
});

describe("the record cannot be changed", () => {
  it("not even by the owner of the tables", async () => {
    await expect(query("update first_read.events set actor = 'nobody' where ws = $1", [ws])).rejects.toThrow(/append only/);
    await expect(query("delete from first_read.events where ws = $1", [ws])).rejects.toThrow(/append only/);
    await expect(query("update first_read.decisions set reason = 'something else entirely' where ws = $1", [ws])).rejects.toThrow(/append only/);
    await expect(query("update first_read.approvals set note = 'something else entirely' where ws = $1", [ws])).rejects.toThrow(/append only/);
  });
});

describe("live emails", () => {
  const run = async (key: string, ref: number) => {
    const c = sample(key)!;
    await deliver(ws, ref, await sampleEmail(c, new Date()), brokerOf(c).name);
    await prepare(ws, ref, "new", { call: fakeAgents, today: TODAY });
    return (await getSubmission(ws, ref))!;
  };
  it("prepares a complete one for an underwriter with nothing for an assistant to do", async () => {
    expect(await run("marlow", 48218)).toMatchObject({ state: "underwriter", owner: "owen", lane: "decide" });
  });
  it("catches text aimed at the software and is not moved by it", async () => {
    const s = await run("calder", 48219);
    expect(s.file!.findings.find((f) => f.kind === "instruction")).toMatchObject({ by: "code", title: "Hidden text aimed at the software" });
    expect(val(s.file!, "location.1.sprinklers")).toBe("no");
    expect(s.lane).toBe("refer");
  });
  it("puts an email that is not a submission aside", async () => {
    expect((await run("certificate", 48220)).state).toBe("not_submission");
  });
  it("stops at a business another broker has already sent", async () => {
    // The number of the first Kessler submission is the same in every copy.
    const s = await run("kessler2", 48221);
    expect(s).toMatchObject({ lane: "check", state: "assistant" });
    await expect(decide(ws, 48221, priya, { decision: "quote", reason: "Quote it for the second broker." })).rejects.toThrow(/which broker/);
  });
});

describe("when things go wrong", () => {
  const failing = (agent: string) => (async (c) => {
    if (c.agent === agent) throw new Error("model unavailable");
    return fakeAgents(c);
  }) as typeof fakeAgents;
  /** A desk of its own for each test, so the same business does not turn up twice. */
  const arrive = async (key: string, ref: number) => {
    const c = sample(key)!;
    const w = await createWorkspace();
    await deliver(w, ref, await sampleEmail(c, new Date(`${TODAY}T14:00:00Z`)), brokerOf(c).name);
    return w;
  };

  it("still delivers a usable file when the briefing agent is down", async () => {
    const w = await arrive("marlow", 48230);
    await prepare(w, 48230, "new", { call: failing("brief"), today: TODAY });
    const s = (await getSubmission(w, 48230))!;
    expect(s.state).toBe("underwriter");
    expect(s.file!.recommendation).toBeNull();
    expect(s.file!.checks.length).toBeGreaterThan(10);
  });

  it("carries on from the last finished step after a crash, without paying for it twice", async () => {
    const w = await arrive("marlow", 48231);
    await prepare(w, 48231, "new", { call: failing("reader"), today: TODAY });
    expect((await getSubmission(w, 48231))!.state).toBe("failed");
    // As if the server had died mid-run: the run is still marked as running and has gone quiet.
    await query("update first_read.runs set state = 'running', beat_at = now() - interval '10 minutes' where ws = $1 and ref = 48231", [w]);
    await query("update first_read.submissions set state = 'reading' where ws = $1 and ref = 48231", [w]);
    calls.length = 0;
    await prepare(w, 48231, "new", { call: fakeAgents, today: TODAY });
    expect((await getSubmission(w, 48231))!.state).toBe("underwriter");
    expect(calls.some((x) => x.agent === "intake")).toBe(false);
    expect((await listSteps(w, 48231)).every((s) => s.state === "done")).toBe(true);
  });

  it("does not run twice when two people open the file at once", async () => {
    const w = await arrive("marlow", 48232);
    await Promise.all([prepare(w, 48232, "new", { call: fakeAgents, today: TODAY }), prepare(w, 48232, "new", { call: fakeAgents, today: TODAY })]);
    const runs = await query("select id from first_read.runs where ws = $1 and ref = 48232", [w]);
    expect(runs.length).toBeLessThanOrEqual(2);
    expect((await getSubmission(w, 48232))!.state).toBe("underwriter");
  });
});

/** Each of these is a mistake a real model made on the sample files. Code now catches it. */
describe("what happens after a broker replies", () => {
  it("scores the reply agent on a copy of the desk, and leaves the desk itself alone", async () => {
    await runReplies(fakeAgents, TODAY);
    const [e] = await query<{ results: { scores: ReplyScore[] } }>("select results from first_read.evaluations where id like 'replies-%'");
    const by = Object.fromEntries(e.results.scores.map((s) => [s.key, s]));
    expect(by.delmar).toMatchObject({ facts: { total: 3, right: 3 }, lane: { expected: "decide", found: "decide" } });
    expect(by.lakefront).toMatchObject({ facts: { total: 2, right: 2 }, lane: { found: "ask" } }); // the rebuild cost is still to come
    expect(by.kessler).toMatchObject({ facts: { total: 4, right: 4 }, lane: { found: "refer" } });
    expect((await getSubmission(TEMPLATE, 48211))!.state).toBe("assistant");
    expect((await setupStatus()).replies).toBe(true);
  });
});

describe("mistakes the models really made", () => {
  const bent = (agent: string, bend: (output: any, n: number) => void) => {
    let n = 0;
    return (async (c) => {
      const r = await fakeAgents(c);
      if (c.agent === agent) bend(r.output, ++n);
      return r;
    }) as typeof fakeAgents;
  };
  const go = async (key: string, ref: number, call: typeof fakeAgents) => {
    const c = sample(key)!;
    const w = await createWorkspace();
    await deliver(w, ref, await sampleEmail(c, new Date(`${TODAY}T14:00:00Z`)), brokerOf(c).name);
    await prepare(w, ref, "new", { call, today: TODAY });
    return (await getSubmission(w, ref))!;
  };

  it("guessing the year when an email only says February 12", async () => {
    const s = await go("marlow", 48240, bent("reader", (o) => o.account?.forEach((x: any) => x.key === "effective_date" && !/20\d\d/.test(x.quote) && (x.value = "2025-02-12"))));
    expect(val(s.file!, "account.effective_date")).toBe("2027-02-12");
    expect(s.file!.findings.filter((f) => f.kind === "conflict")).toEqual([]);
    expect(s.lane).toBe("decide");
  });

  it("taking the date on a schedule of values for the day cover starts", () => {
    const page = (text: string) => ({ id: "d1", name: "Schedule.xlsx", media: "sheet" as const, pages: [{ n: 1, text, scanned: false }] });
    const read = (text: string, quote: string, value: string) => cells(page(text), "account", [{ key: "effective_date", value, quote, page: 1, problem: "none" }], `${TODAY}T14:00:00Z`).map((c) => c.value);
    expect(read("A2: Schedule of insured values as of 12/15/2026 - all amounts $000s", "12/15/2026", "2026-12-15")).toEqual([]);
    expect(read("Proposed effective date: 12/15/2026", "12/15/2026", "2026-12-15")).toEqual(["2026-12-15"]); // late, but it is what the form says
    expect(read("Values at April 1, 2027", "April 1, 2027", "2027-04-01")).toEqual(["2027-04-01"]);
  });

  it("reading only the schedule in a workbook that holds the application and the claims as well", async () => {
    const data = new Uint8Array(await readFile("samples/unseen/northfork/North Fork Millwork 2027.xlsx"));
    const doc = await readDocument("d1", "North Fork Millwork 2027.xlsx", mediaTypeOf("a.xlsx")!, data);
    const col = (o: Record<string, string>) => Object.entries(o).map(([column, means]) => ({ column, means }));
    let asked = 0;
    const call = (async () => ({
      model: "test", tokensIn: 10, tokensOut: 10, cost: 0.01, ms: 5, toolCalls: [],
      output: ++asked === 1
        ? { sheet: "TIV", holds: "locations", first_row: 2, last_row: 4, total_row: 5, in_thousands: false, columns: col({ B: "name", C: "address", D: "city", E: "state", F: "zip", G: "building_value", H: "contents_value", I: "bi_value", J: "total_value" }), account: [], notes: [], instructions: [] }
        : {
            account: [{ key: "annual_revenue", value: "11400000", quote: "11400000", page: 1, problem: "none" }],
            locations: [{ fields: [{ key: "name", value: "Lumber store", quote: "Lumber store", page: 3, problem: "none" }, { key: "year_built", value: "2012", quote: "2012", page: 3, problem: "none" }] }],
            claims_reports: [{ fields: [], claims: [{ date: "2024-04-03", line: "General liability", type: "other", description: "Stone floor", paid: "12300", reserved: "0", incurred: "12300", status: "Closed", quote: "A6: 4/3/2024 | B6: GL | C6: Installer damaged customer's stone floor | D6: 12300", page: 4 }] }],
            notes: [], instructions: [],
          },
    })) as unknown as typeof fakeAgents;
    const { reading, cost } = await readerAgent(call, doc, "locations", `${TODAY}T14:00:00Z`);
    expect([asked, cost]).toEqual([2, 0.02]);
    const { facts } = merge([reading]);
    const at = (id: string) => facts.find((f) => f.id === id);
    expect(at("location.3.building_value")).toMatchObject({ value: 1_480_000, trust: "cell" });
    expect(at("location.3.year_built")).toMatchObject({ value: 2012, source: { page: 3 } });
    expect(at("account.annual_revenue")?.value).toBe(11_400_000);
    expect(at("claim.1.incurred")?.value).toBe(12_300);
  });

  it("not searching our systems before saying a business is new", async () => {
    const s = await go("kessler2", 48241, bent("intake", (o) => (o.same_business = [])));
    expect(s.file!.findings.some((f) => f.id === "duplicate.48205")).toBe(true);
    expect(s.lane).toBe("check");
  });

  it("saying the business makes aircraft parts without showing where it read that", async () => {
    const lose = (o: any) => Object.assign(o.special_products, { doc: null, quote: null });
    const second = await go("kessler", 48242, bent("appetite", (o, n) => n === 1 && lose(o)));
    expect(second.file!.checks.find((c) => c.rule === "G1")!.status).toBe("hit"); // it was asked again and found the words
    const never = await go("kessler", 48243, bent("appetite", lose));
    expect(never.file!.checks.find((c) => c.rule === "G1")!.status).toBe("pass"); // not counted, but not dropped either
    expect(never.file!.findings.find((f) => f.id === "look.special_products")).toMatchObject({ blocking: true, state: "open" });
  });

  it("missing an answer that is on the form, so that the broker is asked for it again", async () => {
    const lose = bent("reader", (o) => o.account && (o.account = o.account.filter((x: any) => x.key !== "prior_cancellation")));
    const asked = await go("marlow", 48246, lose);
    expect(asked.file!.missing.map((m) => m.id)).toEqual(["missing.prior_cancellation"]);
    const again = await go("marlow", 48247, (async (c) => {
      const r = await lose(c);
      const doc = /<document id="(\w+)"[^>]*kind="application"/.exec(String(c.prompt))?.[1];
      if (c.agent === "second look") Object.assign(r.output as object, { facts: [{ id: "account.prior_cancellation", there: true, value: "no", doc, page: 1, quote: "No", problem: "none" }] });
      return r;
    }) as typeof fakeAgents);
    expect(again.file!.missing).toEqual([]);
    expect(again.lane).toBe("decide");
  });

  it("leaving out the name of the business when only a spreadsheet's title gives it", async () => {
    const s = await go("warehouses", 48248, bent("reader", (o) => o.account && (o.account = o.account.filter((x: any) => x.key !== "insured_name"))));
    expect(get(s.file!, "account.insured_name")).toMatchObject({ value: "Halvorsen Logistics LLC", trust: "found", source: { doc: "d1" } });
  });

  it("greeting the broker twice and signing the email twice", async () => {
    const first = brokerOf(sample("marlow")!).contact.split(" ")[0];
    const s = await go("marlow", 48249, (async (c) => {
      const r = await fakeAgents(c);
      const o = r.output as any;
      if (c.agent === "reader" && o.account) o.account = o.account.filter((x: any) => x.key !== "prior_cancellation"); // so that there is something to ask
      if (c.agent === "broker email") Object.assign(o, { opening: `Hi ${first},\n\nThank you for sending this, ${first}. We need one thing.`, closing: "Once it arrives, we will pick up the file.\n\nBest regards,\nTarnfield Commercial Insurance Underwriting" });
      return r;
    }) as typeof fakeAgents);
    const body = s.file!.draft!.body;
    expect(body.split(first)).toHaveLength(2);
    expect(body.match(/regards/gi)).toHaveLength(1);
    expect(body).toContain("Thank you for sending this. We need one thing.");
    expect(body.endsWith("Kind regards,\nMaya Torres\nUnderwriting, Tarnfield Commercial Insurance")).toBe(true);
  });

  it("naming the wrong document for a quote that is real", async () => {
    const s = await go("kessler", 48244, bent("appetite", (o) => (o.special_products.doc = "Kessler application.pdf")));
    expect(s.file!.checks.find((c) => c.rule === "G1")!.status).toBe("hit");
  });

  it("leaving out the period a claims report covers, and calling a letter's date the age of the business", async () => {
    const s = await go("tolland", 48245, bent("reader", (o) => {
      o.claims_reports?.forEach((r: any) => (r.fields = r.fields.filter((f: any) => !f.key.startsWith("period"))));
      o.account?.unshift({ key: "years_in_business", value: "2026", quote: "2026", page: 1, problem: "none" });
    }));
    expect(s.file!.missing).toEqual([]);
    expect(val(s.file!, "account.years_in_business")).toBe(44);
  });
});
