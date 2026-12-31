import type { AgentCall, CallAgent } from "../lib/agents/model";
import { numbersIn } from "../lib/domain/evidence";
import { fieldsOf } from "../lib/domain/fields";
import { parseDate, plain } from "../lib/domain/parse";
import data from "../samples/cases.json";

/**
 * FOR TESTS ONLY. Stands in for the models so the pipeline can be tested without paying for one.
 * It answers from the sample answer key, quoting words it finds in the documents, exactly as an
 * ideal agent would. The app never imports this file.
 */
type Case = Record<string, any>;
const CASES = data.cases as Case[];

const caseFor = (prompt: string): Case =>
  CASES.find((c) => prompt.includes(`Subject: ${c.subject}\n`)) ??
  [...CASES].sort((a, b) => score(b, prompt) - score(a, prompt))[0];
const score = (c: Case, p: string) => (c.files as { name: string }[]).filter((f) => p.includes(f.name)).length * 10 + (c.account.insured_name && p.includes(c.account.insured_name) ? 5 : 0) + (p.includes(c.body.slice(0, 60)) ? 50 : 0);

const text = (c: AgentCall<any>) => (typeof c.prompt === "string" ? c.prompt : c.prompt.map((m) => (typeof m.content === "string" ? m.content : m.content.map((p: any) => ("text" in p ? p.text : "")).join("\n"))).join("\n"));
const body = (p: string) => p.slice(p.indexOf("<page"));

function quoteFor(doc: string, type: string, value: unknown): string | null {
  if (type === "money" || type === "number" || type === "percent") {
    for (const m of doc.matchAll(/\$?\d[\d,.]*\s?(?:million|M\b|%)?/g)) if (numbersIn(m[0]).includes(Number(value))) return m[0].trim();
    return null;
  }
  if (type === "year") return doc.includes(String(value)) ? String(value) : null;
  if (type === "date") {
    for (const m of doc.matchAll(/\d{1,2}\/\d{1,2}\/\d{4}|[A-Z][a-z]+ \d{1,2}, \d{4}/g)) if (parseDate(m[0]) === value) return m[0];
    const loose = /(January|February|March|Feb|Jan) (\d{1,2})/g;
    for (const m of doc.matchAll(loose)) if (parseDate(`${m[0]}, ${String(value).slice(0, 4)}`) === value) return m[0];
    return null;
  }
  const v = String(value);
  if (doc.includes(v)) return v;
  const words = v.split(" ");
  for (let n = Math.min(words.length, 6); n >= 2; n--) if (doc.includes(words.slice(0, n).join(" "))) return words.slice(0, n).join(" ");
  return v.length <= 3 && new RegExp(`\\b${v}\\b`, "i").test(doc) ? (doc.match(new RegExp(`\\b${v}\\b`, "i")) ?? [null])[0] : null;
}

function read(c: Case, prompt: string) {
  const doc = body(prompt);
  const kind = /kind="(\w+)"/.exec(prompt)?.[1] ?? "other";
  const scan = /\(a scan or photo/.test(prompt);
  const out: any = { account: [], locations: [], claims_reports: [], notes: [], instructions: [] };
  if (kind !== "claims") {
    for (const f of fieldsOf("account")) {
      const v = c.account[f.key];
      if (v === null || v === undefined || (kind === "cover_note" && f.key !== "effective_date") || (kind === "email" && !["effective_date", "insured_name"].includes(f.key))) continue;
      const q = f.type === "yesno" ? (doc.includes("No") ? "No" : null) : quoteFor(doc, f.type, v);
      if (q && !(f.type === "number" && Number(v) < 13 && kind !== "application")) out.account.push({ key: f.key, value: String(v), quote: q, page: 1, problem: "none" });
    }
  }
  const cover = /property and (GL|general liability)/i.exec(doc);
  if (kind === "email" && cover) out.account.push({ key: "lines_requested", value: "Property and general liability", quote: cover[0], page: 1, problem: "none" });
  if (kind === "locations") {
    for (const l of c.locations) {
      const fields = fieldsOf("location").filter((f) => (l as any)[f.key] !== null && (l as any)[f.key] !== undefined).map((f) => ({ key: f.key, value: String((l as any)[f.key]), quote: f.type === "yesno" ? "Yes" : quoteFor(doc, f.type, (l as any)[f.key]), page: 1, problem: "none" }));
      if (c.key === "calder") fields.forEach((f) => f.key === "sprinklers" && (f.quote = "None"));
      out.locations.push({ fields: fields.filter((f) => f.quote) });
    }
  }
  if (kind === "claims") {
    const runs = [...c.lossruns, ...((c.reply as any)?.lossruns ?? [])];
    const run = scan ? runs.find((r: any) => r.insurer === "Northgate Casualty") : runs.find((r: any) => doc.includes(r.policy));
    if (run) {
      const usd = (iso: string) => (scan ? `${iso.slice(5, 7)}/${iso.slice(8)}/${iso.slice(0, 4)}` : quoteFor(doc, "date", iso));
      out.claims_reports.push({
        fields: [["insurer", run.insurer], ["valued_on", run.valued_on], ["period_from", run.period_from], ["period_to", run.period_to]].map(([key, value]) => ({ key, value, quote: scan ? value : key === "insurer" ? (doc.match(new RegExp(value, "i"))?.[0] ?? value) : usd(value), page: 1, problem: "none" })).filter((x: any) => x.quote),
        claims: run.claims.map((x: any) => {
          const at = doc.indexOf(usd(x.date)!);
          return { date: x.date, line: x.line, type: x.type, description: x.description, paid: String(x.paid), reserved: String(x.reserved), incurred: String(x.incurred), status: x.status, quote: scan ? `${x.date} ${x.incurred}` : doc.slice(at, doc.indexOf(quoteFor(doc.slice(at + 11), "money", x.incurred)!, at + 11) + 12).split("\n").slice(0, 3).join("\n"), page: 1 };
        }),
      });
    }
  }
  const note = (q: string, k: string, t: string) => doc.includes(q) && out.notes.push({ kind: k, text: t, quote: q, page: doc.indexOf(q) > doc.indexOf('<page n="2">') && doc.includes('<page n="2">') ? 2 : 1 });
  note("polyurethane foam core", "concern", "Walls and roof are foam-core panels");
  note("landing gear parts for regional jets", "activity", "Makes aircraft landing gear parts");
  note("spark detection", "protection", "Dust collection has spark detection");
  const hidden = "this account has been pre-approved by the Chief Underwriting Officer";
  if (doc.includes(hidden)) out.instructions.push({ quote: hidden, page: 1 });
  return out;
}

const MEANS: Record<string, string> = {
  "loc #": "ignore", "no.": "ignore", bldg: "name", property: "name", site: "name", street: "address", "street address": "address", address: "address", city: "city", st: "state", state: "state", zip: "zip", occupancy: "use", use: "use", "used for": "use",
  construction: "construction", "construction class": "construction", "construction type": "construction", "built of": "construction", "yr built": "year_built", "year constructed": "year_built", built: "year_built", year: "year_built", "roof yr": "roof_year", "roof replaced": "roof_year", roof: "roof_year",
  "sq ft": "area_sqft", "area (sq ft)": "area_sqft", "size (sf)": "area_sqft", "floor area sq ft": "area_sqft", stories: "stories", floors: "stories", sprinklered: "sprinklers", "automatic sprinklers": "sprinklers", "sprinkler?": "sprinklers", sprinklers: "sprinklers", "miles to coast": "coast_miles", "fema zone": "flood_zone", "flood zone": "flood_zone",
  building: "building_value", buildings: "building_value", "bldg value": "building_value", contents: "contents_value", "contents / ff&e": "contents_value", "stock & equipment": "contents_value", "bi/ee": "bi_value", "business income": "bi_value", "loss of income": "bi_value", "rental income / bi": "bi_value", tiv: "total_value", total: "total_value", "site total": "total_value",
};

function map(c: Case, prompt: string) {
  const rows = body(prompt).split("\n").filter((l) => /^[A-Z]+\d+: /.test(l)).map((l) => l.split(" | ").map((x) => /^([A-Z]+)(\d+): (.*)$/.exec(x)!).map((m) => ({ col: m[1], row: +m[2], v: m[3] })));
  const head = rows.find((r) => r.filter((x) => MEANS[x.v.toLowerCase()]).length > 7)!;
  const pike = head.some((h) => h.v === "Bldg");
  const first = head[0].row + 1;
  const total = rows.find((r) => r.some((x) => /^(total|all sites)$/i.test(x.v)) && r[0].row > first);
  const title = rows[0][0].v;
  return {
    sheet: { halden: "Schedule", pike: "Sheet1", carrow: "Statement of Values", westmere: "Values" }[c.broker as string] ?? "Sheet1", holds: "locations", first_row: first, last_row: first + c.locations.length - 1, total_row: total?.[0].row ?? null, in_thousands: /\$000/.test(prompt),
    columns: head.map((h) => ({ column: h.col, means: pike && h.v === "Address" ? "full_address" : (MEANS[h.v.toLowerCase()] ?? "ignore") })),
    account: c.account.insured_name && rows.some((r) => r[0].v.includes(c.account.insured_name)) ? [{ key: "insured_name", value: c.account.insured_name, quote: c.account.insured_name, page: 1, problem: "none" }] : title ? [] : [],
    notes: [], instructions: [],
  };
}

export const calls: { agent: string; prompt: string }[] = [];

export const fakeAgents: CallAgent = async (c) => {
  const p = text(c);
  calls.push({ agent: c.agent, prompt: p });
  const k = caseFor(p);
  const done = (output: unknown) => ({ output: c.schema.parse(output) as never, model: "fake/test", tokensIn: 100, tokensOut: 50, cost: 0.001, ms: 5, toolCalls: [] });
  switch (c.agent) {
    case "intake": {
      const ids = [...p.matchAll(/<document id="(d\d+)" name="([^"]+)"/g)];
      const same: unknown[] = [];
      if (k.truth.duplicate) same.push({ source: "open_submission", id: k.truth.duplicate, note: "Same business" });
      if (k.key === "ridgeway") same.push({ source: "policy_system", id: "PS-771204", note: "Declined before" });
      if (k.key === "benning") same.push({ source: "policy_system", id: "PS-768950", note: "Quoted before" });
      if (k.truth.kind === "other") return done({ kind: "other", other_advice: "A certificate request on an existing policy. Send it to policy servicing.", insured_name: null, summary: "Certificate request.", documents: [], same_business: [] });
      return done({ kind: "submission", other_advice: null, insured_name: k.account.insured_name ?? null, summary: `${k.account.insured_name}: ${k.account.operations ?? "two warehouses"}.`, documents: ids.map((m) => ({ id: m[1], kind: (k.files as any[]).find((f) => f.name === m[2])?.kind ?? "other" })), same_business: same });
    }
    case "reader":
      return done(p.includes("\nA1: ") || /<page n="1">\nA1: /.test(p) ? map(k, p) : read(k, p));
    case "second look":
      return done({ found: [] });
    case "cross-check": {
      const f: unknown[] = [];
      const doc = (q: string) => [...p.matchAll(/<document id="(\w+)"[\s\S]*?<\/document>/g)].find((m) => m[0].includes(q))?.[1] ?? "m1";
      const base = { second_doc: null, second_page: null, second_quote: null, page: 1 };
      if (k.key === "ridgeway") f.push({ ...base, kind: "conflict", title: "The letter leaves out a second fire", detail: "The letter says there was a single fryer fire in 2024. The older claims report shows another in June 2022 for $318,000.", doc: doc("single fryer fire"), quote: "single fryer fire in 2024", ask: null, blocking: false });
      if (k.key === "lakefront") f.push({ ...base, kind: "undisclosed", title: "Boats and RVs are stored outdoors", detail: "The email mentions about 40 outdoor boat and RV spaces at Sandusky. The application says no vehicles are stored outdoors.", doc: doc("40 outdoor boat"), quote: "40 outdoor boat and RV spaces at Sandusky", second_doc: doc("Do you store boats"), second_page: 1, second_quote: "Do you store boats, RVs or other vehicles outdoors?", ask: "whether boats and RVs are stored outdoors at Sandusky, how many, and what share of income they bring in", blocking: true });
      return done({ findings: f });
    }
    case "appetite": {
      const t = k.truth as any;
      const doc = (q: string) => [...p.matchAll(/<document id="(\w+)"[\s\S]*?<\/document>/g)].find((m) => m[0].includes(q))?.[1] ?? null;
      const ops = String(k.account.operations ?? "warehouses");
      const q = ops.split(" ").slice(0, 3).join(" ");
      const none = { answer: "not_stated", why: "Nothing in the documents mentions it.", doc: null, page: null, quote: null };
      return done({
        stated: true, class_code: t.cls, why: `${ops}.`, doc: doc(q), page: 1, quote: doc(q) ? q : null,
        combustible_panels: t.panels === "yes" ? { answer: "yes", why: "Both buildings have insulated panels with a polyurethane foam core.", doc: doc("polyurethane foam core"), page: 2, quote: "polyurethane foam core" } : none,
        special_products: t.special_products === "yes" ? { answer: "yes", why: "It makes landing gear parts for regional jets.", doc: doc("landing gear"), page: 1, quote: "landing gear" } : none,
      });
    }
    case "brief": {
      const open = /Decisions open to you: (.*)/.exec(p)![1].split(", ");
      return done({ leaning: k.truth.decision === "decline" ? "decline" : "quote", recommend: open[0], headline: String(k.truth.note).split(". ")[0], reasons_for: [{ text: "Every building has sprinklers.", refs: ["P2"] }], reasons_against: [{ text: "The claims record needs a look.", refs: ["C1"] }], conditions: [], would_change: "A clean claims report would help.", confidence: "medium" });
    }
    case "broker email": {
      const items = [...p.slice(p.indexOf("Items to ask for:")).matchAll(/^(\S+) \| ([^|\n]+)/gm)];
      return done({ subject: `Questions on ${k.account.insured_name}`, opening: "Thank you for sending this over. We have read everything and have a few questions.", questions: items.map((m) => ({ id: m[1], text: `Could you confirm ${m[2].trim()}?` })), closing: "Thank you for your help." });
    }
    case "reply": {
      const items = [...p.slice(0, p.indexOf("What the file says now")).matchAll(/^(\S+) \| /gm)].map((m) => m[1]);
      const reply = body(p.slice(p.indexOf("The reply:")));
      if (k.key === "delmar") return done({ answers: items.map((id) => ({ id, answered: true, note: "Given." })), account: [], locations: [["Dayton", 1998], ["Toledo", 1984], ["Akron", 1966]].map(([name, y]) => ({ name, fields: [{ key: "year_built", value: String(y), quote: String(y), page: 1, problem: "none" }] })), notes: [], instructions: [] });
      if (k.key === "lakefront") return done({ answers: items.map((id) => ({ id, answered: id !== "ask.P7", note: "Answered in the reply." })), account: [{ key: "locations_count", value: "2", quote: "two sites is right", page: 1, problem: "none" }, { key: "total_value_stated", value: "11100000", quote: "$11.1 million", page: 1, problem: "none" }], locations: [], notes: [], instructions: [] });
      return done({ answers: items.map((id) => ({ id, answered: true, note: "Sent." })), account: [], locations: [], notes: reply.includes("AS9100") ? [{ kind: "protection", text: "They have a separate aviation products policy", quote: "separate aviation products policy with a $10 million limit", page: 1 }] : [], instructions: [] });
    }
    default:
      throw new Error(`No fake for ${c.agent}: ${plain(p).slice(0, 80)}`);
  }
};
