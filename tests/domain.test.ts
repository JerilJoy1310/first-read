import { describe, expect, it } from "vitest";
import { mayDecide } from "../lib/domain/authority";
import { merge } from "../lib/domain/merge";
import { locate, numbersIn, refusedRenewal, supports, verify, type DocText } from "../lib/domain/evidence";
import { FIRST_GUIDE } from "../lib/domain/guide";
import { clock, dayOf, timeOf } from "../lib/domain/format";
import { bareName, calm, dayWithoutYear, nextDay, parseDate, parseNumber, parseValue, parseYesNo, plausible, stateCode } from "../lib/domain/parse";
import { person } from "../lib/domain/people";
import { chain, firstBreak } from "../lib/domain/record";
import { decideLane, findMissing, runChecks } from "../lib/domain/rules";
import { totals } from "../lib/domain/file";
import type { Fact, FileDoc } from "../lib/domain/types";
import { applySheetMap, splitAddress } from "../lib/documents/sheet";

const doc: DocText = { id: "d1", name: "Test.pdf", media: "pdf", pages: [{ n: 1, text: "Annual gross receipts\n$31,500,000\nYear built 1998\nCover needed from March 1", scanned: false }, { n: 2, text: "Total  insured\nvalue  $18.4 million, effective 03/01/2027", scanned: false }] };

describe("showing times", () => {
  it("uses Tarnfield's own time and day on every page, also late in the evening and in summer", () => {
    const late = "2027-01-01T00:35:14.000Z";
    expect([clock(late), dayOf(late), timeOf(late)]).toEqual(["Dec 31, 7:35 PM ET", "December 31, 2026", "7:35:14\u00a0PM\u00a0ET"]);
    expect(clock(new Date("2027-07-01T03:05:00Z"))).toBe("Jun 30, 11:05 PM ET");
  });
});

describe("reading values", () => {
  it("reads money however it is written", () => {
    for (const s of ["$31,500,000", "31.5M", "$31.5 million", "31500000", "USD 31,500,000"]) expect(parseNumber(s)).toBe(31_500_000);
    expect(parseNumber("84,300")).toBe(84_300);
    expect(parseNumber("no idea")).toBeNull();
  });
  it("reads US dates", () => {
    for (const s of ["03/01/2027", "March 1, 2027", "2027-03-01", "3/1/27", "Mar 1 2027"]) expect(parseDate(s)).toBe("2027-03-01");
  });
  it("treats TBC, a dash and a question mark as missing, not as a value", () => {
    for (const s of ["TBC", "?", "-", "n/a", "", "unknown"]) expect(parseValue("year", s)).toBeNull();
    expect(parseYesNo("?")).toBeNull();
  });
  it("knows sprinklers in part of a building from none and from all", () => {
    expect(["100%", "60%", "0%", "Partial", "None", "Yes, wet pipe"].map(parseYesNo)).toEqual(["yes", "partly", "no", "partly", "no", "yes"]);
    expect([1, 0.5, 0].map(parseYesNo)).toEqual(["yes", "partly", "no"]); // a percentage cell in a spreadsheet
  });
  it("knows a state by its name or its code", () => {
    expect(["Pennsylvania", "pa", "N.C.", "Ohio"].map(stateCode)).toEqual(["PA", "PA", "NC", "OH"]);
    expect(stateCode("Ontario")).toBeNull();
  });
  it("works out the year when a broker gives only the day", () => {
    const start = (s: string, received = "2026-12-31") => {
      const d = dayWithoutYear(s);
      return d && nextDay(d, received);
    };
    expect(start("Start date is February 20")).toBe("2027-02-20");
    expect(start("eff 2/20")).toBe("2027-02-20");
    expect(start("from the 15th of March")).toBe("2027-03-15");
    expect(start("we need cover from December 15")).toBe("2026-12-15"); // two weeks ago, not next winter
    expect(start("February 15, 2027")).toBeNull(); // has a year, so nothing to work out
    expect(start("Building 2, 14 employees")).toBeNull();
  });
  it("throws out a value that cannot be right", () => {
    expect(plausible("years_in_business", "number", 2026, 2026)).toBe(false);
    expect(plausible("year_built", "year", 1994, 2026)).toBe(true);
    expect(plausible("alcohol_share", "percent", 140, 2026)).toBe(false);
  });
  it("puts typed capitals into ordinary letters and leaves the rest alone", () => {
    expect(calm("NORTHGATE CASUALTY COMPANY", "name")).toBe("Northgate Casualty Company");
    expect(calm("2525 W 12TH ST", "name")).toBe("2525 W 12th St");
    expect(calm("FRYER LINE 1 OIL LINE LEAK IGNITED", "sentence")).toBe("Fryer line 1 oil line leak ignited");
    expect([calm("AE", "sentence"), calm("1M/2M", "sentence"), calm("Benning Hotels Group, LLC", "name")]).toEqual(["AE", "1M/2M", "Benning Hotels Group, LLC"]);
  });
  it("splits a one-line address", () => {
    const parts = (s: string) => splitAddress(s).map((x) => x.value);
    expect(parts("2901 S Lynhurst Dr, Indianapolis, IN 46241")).toEqual(["2901 S Lynhurst Dr", "Indianapolis", "IN", "46241"]);
    expect(parts("12 Main St\nSpringfield, Ohio 45501")).toEqual(["12 Main St", "Springfield", "OH", "45501"]);
    expect(parts("12 Main St, Suite 4, New York, New York 10001-1234")).toEqual(["12 Main St, Suite 4", "New York", "NY", "10001"]);
    expect(parts("100 Ohio Street, Toledo")).toEqual(["100 Ohio Street, Toledo"]);
    expect(parts("  12  Main St \r\n \n Springfield ,, OH 45501, USA")).toEqual(["12 Main St", "Springfield", "OH", "45501"]);
    expect(parts("2901 S Lynhurst Dr, Indianapolis IN 46241")).toEqual(["2901 S Lynhurst Dr", "Indianapolis", "IN", "46241"]);
  });
  it("does not take a subtotal in the middle of a schedule for a building", () => {
    const rows = [["Property", "City", "ST", "Built", "Bldg $", "TIV $"], ["Oak Hill", "Nashville", "TN", 1996, 4200, 4960], ["Tennessee subtotal", null, null, null, 4200, 4960], ["Doctors Park", "Asheville", "NC", 1985, 3150, 3690], ["GRAND TOTAL", null, null, null, 7350, 8650]];
    const sheet: DocText = { id: "d2", name: "sov.csv", media: "sheet", pages: [], sheets: [{ name: "Sheet1", rows }] };
    const columns = [["A", "name"], ["B", "city"], ["C", "state"], ["D", "year_built"], ["E", "building_value"], ["F", "total_value"]].map(([column, means]) => ({ column, means }));
    const r = applySheetMap(sheet, { sheet: "Sheet1", first_row: 2, last_row: 4, total_row: 5, in_thousands: true, columns });
    expect(r.locations.map((l) => l.cells[0].value)).toEqual(["Oak Hill", "Doctors Park"]);
    expect(r.printedTotal?.value).toBe(8_650_000);
  });
  it("splits an address whatever the agent called the column, and does not take a row number for a name", () => {
    const sheet: DocText = { id: "d2", name: "Values.xlsx", media: "sheet", pages: [], sheets: [{ name: "Sheet1", rows: [["No.", "Address", "TIV"], [1, "1840 W Green Dr, High Point, NC 27260", 8_900_000]] }] };
    const { locations } = applySheetMap(sheet, { sheet: "Sheet1", first_row: 2, last_row: 2, total_row: null, in_thousands: false, columns: [{ column: "A", means: "name" }, { column: "B", means: "address" }, { column: "C", means: "total_value" }] });
    expect(Object.fromEntries(locations[0].cells.map((c) => [c.key, c.value]))).toEqual({ address: "1840 W Green Dr", city: "High Point", state: "NC", zip: "27260", total_value: 8_900_000 });
  });
  it("matches a business across different legal endings", () => {
    expect(bareName("Kessler Machine Shop, Inc.")).toBe(bareName("KESSLER MACHINE SHOP"));
  });
});

describe("the evidence check", () => {
  it("finds a quote across line breaks and odd spacing", () => {
    expect(locate(doc, "Total insured value $18.4 million")).toEqual({ page: 2 });
  });
  it("accepts a value whose quote is in the document and contains it", () => {
    expect(verify(doc, "money", { value: 31_500_000, quote: "$31,500,000", page: 1 }).trust).toBe("found");
    expect(verify(doc, "date", { value: "2027-03-01", quote: "March 1", page: 1 }).trust).toBe("found");
  });
  it("rejects a quote that is not there", () => {
    expect(verify(doc, "money", { value: 12_000_000, quote: "$12,000,000", page: 1 }).trust).toBe("unfound");
  });
  it("rejects a real quote used to back a different value", () => {
    expect(verify(doc, "money", { value: 41_500_000, quote: "$31,500,000", page: 1 }).trust).toBe("unfound");
    expect(supports("year", "Year built 1998", 1989)).toBe(false);
  });
  it("takes the answer under a label when an agent quoted only the label", () => {
    const form: DocText = { ...doc, pages: [{ n: 1, text: "Number of employees\n164\nNumber of locations\n3\nSales tax ID: 12", scanned: false }] };
    expect(verify(form, "number", { value: 164, quote: "Number of employees", page: 1 })).toMatchObject({ trust: "found", source: { quote: "Number of employees\n164" } });
    expect(verify(form, "number", { value: 3, quote: "Number of employees", page: 1 }).trust).toBe("unfound"); // not the next answer along
  });
  it("corrects the page number", () => {
    expect(verify(doc, "money", { value: 18_400_000, quote: "$18.4 million", page: 1 }).source.page).toBe(2);
  });
  it("uses the full name of the business when the email shortens it", () => {
    const from = (id: string, kind: "email" | "application", name: string) => ({ doc: id, docName: id, kind, account: [{ key: "insured_name", value: name, source: { doc: id, quote: name }, trust: "found" as const }], locations: [], lossruns: [], notes: [], instructions: [] });
    const name = (...r: ReturnType<typeof from>[]) => merge(r).facts.find((f) => f.key === "insured_name")?.value;
    expect(name(from("m1", "email", "North Fork"), from("d1", "application", "North Fork Millwork LLC"))).toBe("North Fork Millwork LLC");
    expect(name(from("d1", "application", "Kessler Machine Shop, Inc."), from("m1", "email", "Kessler"))).toBe("Kessler Machine Shop, Inc.");
    expect(name(from("d1", "application", "Delmar Print Works, Inc."), from("m1", "email", "Halden Brokerage of Ohio"))).toBe("Delmar Print Works, Inc.");
  });
  it("notices a refused renewal however it is explained away, and not the question about one", () => {
    const says = (text: string) => refusedRenewal({ ...doc, pages: [{ n: 1, text, scanned: false }] })?.quote ?? null;
    expect(says("Great Plains sent notice that it will not renew because it is leaving Tennessee.")).toContain("will not renew");
    expect(says("They got a notice of non-renewal last week.")).toBeTruthy();
    for (const s of ["Has any insurer declined, canceled or refused to renew you?\nNo", "No insurer has refused to renew.", "We have never been non-renewed.", "Great Plains has offered renewal with a 22% increase."]) expect(says(s)).toBeNull();
  });
  it("takes the whole sentence a refused renewal is in, and the line it runs on to", () => {
    const says = (text: string) => refusedRenewal({ ...doc, pages: [{ n: 1, text, scanned: false }] })?.quote ?? null;
    expect(says("Hello. Great Plains will not renew, and\nthey have declined to renew others. Thanks.")).toBe("Great Plains will not renew, and\nthey have declined to renew others");
    expect(says("No carrier has declined to renew. Great Plains was non-renewed by mistake.")).toBe("Great Plains was non-renewed by mistake");
  });
  it("is not slowed down by text made to slow it down", () => {
    const n = 200_000;
    const long = ["a ".repeat(n / 2), " ".repeat(n), "no ".repeat(n / 3), "will not renew any ".repeat(n / 19), "never will not renew\n".repeat(n / 21)];
    const cells = [" ".repeat(n), `12 Main St${" ".repeat(n)}x`, ",".repeat(n), ", ".repeat(n / 2), "a b,".repeat(n / 4), "\n \t".repeat(n / 3), `x,${" a".repeat(n / 2)}`];
    const start = performance.now();
    for (const text of long) refusedRenewal({ ...doc, pages: [{ n: 1, text, scanned: false }] });
    for (const c of cells) for (let i = 0; i < 50; i++) splitAddress(c);
    expect(performance.now() - start).toBeLessThan(1_500);
  });
  it("reads numbers out of a sentence", () => {
    expect(numbersIn("$18.4m across 3 sites, 1 claim of $84,300")).toEqual([18_400_000, 3, 1, 84_300]);
  });
});

const fact = (id: string, value: Fact["value"]): Fact => {
  const p = id.split(".");
  return { id, group: p[0] as Fact["group"], index: p.length === 3 ? Number(p[1]) : null, key: p.at(-1)!, value, source: null, trust: "found" };
};
const loc = (i: number, o: Record<string, Fact["value"]>) => Object.entries({ name: `Site ${i}`, state: "OH", construction: "Masonry", year_built: 1998, roof_year: 2016, area_sqft: 40_000, sprinklers: "yes", building_value: 4_000_000, total_value: 7_000_000, flood_zone: "X", ...o }).filter(([, v]) => v !== null).map(([k, v]) => fact(`location.${i}.${k}`, v));
const good = (extra: Fact[] = [], locs = [loc(1, {})]) => ({
  facts: [
    ...["insured_name", "operations", "lines_requested"].map((k) => fact(`account.${k}`, "x")), fact("account.annual_revenue", 1e7), fact("account.payroll", 2e6), fact("account.effective_date", "2027-03-01"), fact("account.prior_cancellation", "no"),
    ...locs.flat(), fact("lossrun.1.insurer", "Great Plains"), fact("lossrun.1.valued_on", "2026-12-08"), fact("lossrun.1.period_from", "2022-03-01"), fact("lossrun.1.period_to", "2027-03-01"), ...extra,
  ],
  business: { classCode: "printing", className: "Commercial printing", why: "", source: null, trust: "found", features: { combustible_panels: { answer: "not_stated", why: "", source: null, trust: "unfound" }, special_products: { answer: "not_stated", why: "", source: null, trust: "unfound" } } } as FileDoc["business"],
  findings: [] as FileDoc["findings"],
});
const judge = (f: ReturnType<typeof good>, guide = FIRST_GUIDE, today = "2026-12-31") => {
  const checks = runChecks(f, guide, today), missing = findMissing(f, guide, today);
  return { checks, missing, triage: decideLane(f, guide, checks, missing), hits: checks.filter((c) => c.status === "hit").map((c) => c.rule), totals: totals(f) };
};
const claim = (i: number, date: string, type: string, incurred: number) => [fact(`claim.${i}.date`, date), fact(`claim.${i}.type`, type), fact(`claim.${i}.incurred`, incurred)];

describe("the rules engine", () => {
  it("sends a complete file inside the guide straight to an underwriter", () => {
    const r = judge(good());
    expect(r.hits).toEqual([]);
    expect(r.triage).toMatchObject({ lane: "decide", route: "owen", level: 1 });
  });
  it("asks for what is missing, and names the locations", () => {
    const r = judge(good([], [loc(1, { name: "Dayton", year_built: null }), loc(2, { name: "Toledo", year_built: null })]));
    expect(r.missing).toMatchObject([{ id: "missing.year_built", where: ["Dayton", "Toledo"] }]);
    expect(r.triage.lane).toBe("ask");
  });
  it("counts two fires in five years as a decline, and ignores older ones", () => {
    expect(judge(good([...claim(1, "2022-06-21", "fire", 318_000), ...claim(2, "2024-03-14", "fire", 96_400)])).triage.lane).toBe("no");
    expect(judge(good([...claim(1, "2021-06-21", "fire", 18_000), ...claim(2, "2024-03-14", "fire", 96_400)])).hits).toEqual([]);
  });
  it("does not chase missing papers when the answer is already no", () => {
    const r = judge(good([...claim(1, "2023-06-21", "fire", 1), ...claim(2, "2024-03-14", "fire", 1)], [loc(1, { year_built: null })]));
    expect(r.missing).toHaveLength(1);
    expect(r.triage.lane).toBe("no");
  });
  it("sends a file to whoever may quote its size: up to $10m, up to $50m, and above", () => {
    const at = (...values: number[]) => judge(good([], values.map((v, i) => loc(i + 1, { total_value: v })))).triage;
    expect(at(10_000_000)).toMatchObject({ lane: "decide", route: "owen", level: 1, levelReasons: [] });
    expect(at(10_000_001)).toMatchObject({ lane: "decide", route: "priya", level: 2 });
    expect(at(24_000_000, 24_000_000)).toMatchObject({ lane: "decide", route: "priya", because: "Complete and inside the guide. $48m in total is above an underwriter's limit of $10m." });
    expect(at(24_000_000, 24_000_000, 24_000_000)).toMatchObject({ lane: "decide", route: "ruth", level: 3, allowed: ["quote", "decline"], levelReasons: ["$72m in total is above a senior underwriter's limit of $50m."] });
  });
  it("refers an exception to the guide whatever its size", () => {
    expect(judge(good([], [loc(1, { flood_zone: "AE", total_value: 900_000 })])).triage).toMatchObject({ lane: "refer", route: "priya", allowed: ["refer", "decline"] });
    expect(judge(good([], [loc(1, { flood_zone: "AE", total_value: 24_000_000 }), loc(2, { total_value: 24_000_000 }), loc(3, { total_value: 24_000_000 })])).triage).toMatchObject({ lane: "refer", route: "ruth" });
  });
  it("applies the older-building rule with its roof exception", () => {
    expect(judge(good([], [loc(1, { year_built: 1966, roof_year: 2019 })])).hits).toEqual([]);
    expect(judge(good([], [loc(1, { year_built: 1966, roof_year: 1999 })])).hits).toEqual(["P1"]);
    expect(judge(good([], [loc(1, { year_built: 1966, roof_year: null })])).hits).toEqual(["P1"]);
  });
  it("says a claims report is out of date after 90 days", () => {
    expect(judge(good(), FIRST_GUIDE, "2027-03-20").missing.map((m) => m.id)).toEqual(["missing.claims_current"]);
  });
  it("follows the guide when the guide changes", () => {
    const strict = structuredClone(FIRST_GUIDE);
    strict.rules.find((r) => r.id === "P1")!.params.builtBefore = 2000;
    strict.rules.find((r) => r.id === "P1")!.params.roofYears = 5;
    expect(judge(good(), strict).hits).toEqual(["P1"]);
  });
});

describe("authority", () => {
  const file = (f: ReturnType<typeof good>) => ({ ...judge(f), findings: f.findings });
  const may = (who: string, f: ReturnType<typeof good>) => mayDecide(person(who)!, file(f), FIRST_GUIDE);
  it("lets nobody but underwriters decide", () => {
    for (const who of ["maya", "marcus", "dana"]) expect(Object.values(may(who, good())).some((x) => x.ok)).toBe(false);
  });
  it("stops an underwriter quoting above their limit, but not declining or referring", () => {
    const big = good([], [loc(1, { total_value: 11e6 }), loc(2, { total_value: 11e6 })]);
    expect(may("owen", big)).toMatchObject({ quote: { ok: false }, decline: { ok: true }, refer: { ok: true } });
    expect(may("priya", big).quote.ok).toBe(true);
    const huge = good([], [1, 2, 3].map((i) => loc(i, { total_value: 24e6 })));
    expect([may("priya", huge).quote.ok, may("ruth", huge).quote.ok]).toEqual([false, true]);
  });
  it("lets only the CUO make an exception to a decline", () => {
    const fires = good([...claim(1, "2023-06-21", "fire", 1), ...claim(2, "2024-03-14", "fire", 1)]);
    expect([may("owen", fires).quote.ok, may("priya", fires).quote.ok, may("ruth", fires).quote.ok]).toEqual([false, false, true]);
  });
});

describe("the record", () => {
  const events = chain(48211, [1, 2, 3].map((seq) => ({ seq, at: `2026-12-31T10:0${seq}:00.000Z`, actor: "owen", kind: "person" as const, action: "did something", detail: { seq } })));
  it("is whole when untouched", () => expect(firstBreak(48211, events)).toBeNull());
  it("shows a changed entry", () => expect(firstBreak(48211, events.map((e) => (e.seq === 2 ? { ...e, actor: "priya" } : e)))?.seq).toBe(2));
  it("shows a removed entry", () => expect(firstBreak(48211, events.filter((e) => e.seq !== 2))?.why).toMatch(/2 is missing/));
  it("shows a record moved to another submission", () => expect(firstBreak(48212, events)?.seq).toBe(1));
});
