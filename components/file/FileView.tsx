"use client";
import { useState } from "react";
import { closeOtherAction } from "@/app/actions";
import { money, plural, shortDate } from "@/lib/domain/format";
import { num, str } from "@/lib/domain/file";
import { personName } from "@/lib/domain/people";
import { Live } from "../Live";
import { Brief } from "./Brief";
import { Findings, GuideChecks } from "./Checks";
import { FileProvider, useFile, type FileView as View } from "./context";
import { canDecide, Decide, Decided } from "./Decide";
import { BusinessFacts, Claims, Locations } from "./Facts";
import { Ask, BrokerReplies, Emails, Prepared, Trail } from "./More";
import { StillOpen, ToDo } from "./ToDo";
import { Viewer } from "./Viewer";

export function FileView({ view }: { view: View }) {
  return (
    <FileProvider value={view} key={view.ref}>
      <div className="file">
        <div className="file-main">{view.file.kind === "other" ? <Other /> : <Submission />}</div>
        <Viewer />
      </div>
      {!view.rewriting && <Live stamp={view.stamp} file={view.ref} />}
    </FileProvider>
  );
}

function Submission() {
  const { v, setViewerOpen } = useFile();
  const f = v.file;
  const assistant = v.person.role === "assistant";
  const start = str(f, "account.effective_date");
  const places = new Set(f.facts.filter((x) => x.group === "location").map((x) => x.index)).size;
  return (
    <>
      <div className="file-head">
        <div className="row" style={{ justifyContent: "space-between", alignItems: "flex-start", flexWrap: "nowrap" }}>
          <h1>{v.insured ?? v.subject}</h1>
          <Status />
        </div>
        <p className="summary">{f.summary}</p>
      </div>
      <dl className="keys">
        <div><dt>Insured value</dt><dd>{money(f.totals.insuredValue) || "Not given"}<small>{places ? plural(places, "location") : "No locations given"}</small></dd></div>
        <div><dt>Revenue</dt><dd>{money(num(f, "account.annual_revenue")) || "Not given"}<small>{num(f, "account.payroll") ? `Payroll ${money(num(f, "account.payroll"))}` : "Payroll not given"}</small></dd></div>
        <div><dt>Claims, 5 years</dt><dd>{f.totals.yearsOfClaims ? f.totals.claimsInWindow : "Not sent"}<small>{f.totals.yearsOfClaims ? (f.totals.claimsInWindow ? `${money(f.totals.incurredInWindow)} in all` : "None reported") : "No claims history"}</small></dd></div>
        <div><dt>Starts</dt><dd>{start ? shortDate(start).replace(/, \d{4}$/, "") : "Not given"}<small>{start ? start.slice(0, 4) : ""}</small></dd></div>
        <div><dt>Broker</dt><dd style={{ fontSize: 15 }}>{f.broker.name}<small>{f.broker.contact}</small></dd></div>
      </dl>
      <nav className="jump no-print" aria-label="On this page">
        {assistant && v.state === "assistant" && <a href="#to-do">To do</a>}
        <a href="#brief">Brief</a>
        {f.findings.length > 0 && <a href="#stands-out">What stands out</a>}
        <a href="#guide">Guide</a>
        {canDecide(v) && <a href="#decision" className="by-person">Your decision</a>}
        <a href="#facts">Facts</a>
        {places > 0 && <a href="#locations">Locations</a>}
        <a href="#claims">Claims</a>
        <a href="#emails">Emails</a>
        <a href="#record">Record</a>
      </nav>
      <button className="btn float narrow-only no-print" onClick={() => setViewerOpen(true)}>Documents</button>
      <Decided />
      {assistant && <><ToDo /><BrokerReplies /></>}
      <Brief />
      <Findings />
      <GuideChecks />
      {/* The decision comes after the evidence, not next to the recommendation. */}
      {!assistant && <><StillOpen /><Decide />{v.person.level > 0 && <BrokerReplies />}</>}
      <BusinessFacts />
      <Locations />
      <Claims />
      <Ask />
      <Emails />
      <Prepared />
      <Trail />
    </>
  );
}

const WHERE = { reading: "Being read", assistant: "With an assistant", broker: "Waiting for the broker", underwriter: "", decided: "Decided", not_submission: "Not a submission", failed: "Not finished" };

function Status() {
  const { v } = useFile();
  return <span className="tag" style={{ marginTop: 6 }}>{v.state === "underwriter" ? `With ${personName(v.owner)}` : WHERE[v.state]}</span>;
}

/** An email that turned out to be something else. The agent says so; a person agrees. */
function Other() {
  const { v, act } = useFile();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const closed = v.events.some((e) => e.action === "moved the email off the desk");
  const worker = v.person.role === "assistant" || v.person.level > 0;
  return (
    <>
      <div className="file-head"><h1>{v.subject}</h1></div>
      <section className="sheet">
        <header><h2><span className="agent-mark">This is not a submission</span></h2></header>
        <div className="pad stack">
          <p style={{ fontSize: 17 }}>{v.file.otherAdvice}</p>
          {closed ? <p className="by-person">Moved off the desk.</p> : worker ? <button className="btn primary" disabled={busy} onClick={async () => { setBusy(true); setError(await act(() => closeOtherAction(v.ref))); setBusy(false); }}>Agree and move it off the desk</button> : null}
          {error && <p className="error">{error}</p>}
        </div>
      </section>
      <Emails />
      <Prepared />
      <Trail />
    </>
  );
}
