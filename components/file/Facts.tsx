"use client";
import { fieldsOf } from "@/lib/domain/fields";
import { indexes, locationName, num, str } from "@/lib/domain/file";
import { money, moneyExact, plural, shortDate } from "@/lib/domain/format";
import { useFile } from "./context";
import { EditableFact, FactValue, Src } from "./Value";

export function BusinessFacts() {
  const { v } = useFile();
  const f = v.file;
  const required = new Set(v.guide.required.account);
  const rows = fieldsOf("account").filter((d) => required.has(d.key) || f.facts.some((x) => x.id === `account.${d.key}`));
  return (
    <section className="sheet" id="facts">
      <header>
        <h2>The business</h2>
        <p>Click anything underlined in yellow to see where it was read.</p>
      </header>
      <table className="facts">
        <tbody>
          {f.business && (
            <tr>
              <th scope="row">Type in the guide</th>
              <td>{f.business.source ? <Src source={f.business.source}>{f.business.className}</Src> : f.business.className}<span className="small quiet" style={{ display: "block" }}>{f.business.why}</span></td>
            </tr>
          )}
          {rows.map((d) => {
            const id = `account.${d.key}`;
            return (
              <tr key={id}>
                <th scope="row">{d.label}</th>
                <td><EditableFact id={id} label={d.label} fact={f.facts.find((x) => x.id === id)} missing={required.has(d.key)} /></td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </section>
  );
}

const ROWS = ["use", "construction", "year_built", "roof_year", "area_sqft", "stories", "sprinklers", "flood_zone", "coast_miles", "building_value", "contents_value", "bi_value", "total_value"];

/** Locations side by side, one per column, because the question is always how they compare. */
export function Locations() {
  const { v } = useFile();
  const f = v.file;
  const locs = indexes(f, "location");
  if (!locs.length) return null;
  const required = new Set(v.guide.required.location);
  const rows = fieldsOf("location").filter((d) => ROWS.includes(d.key) && (required.has(d.key) || locs.some((i) => f.facts.some((x) => x.id === `location.${i}.${d.key}`)))).sort((a, b) => ROWS.indexOf(a.key) - ROWS.indexOf(b.key));
  const perSqft = (i: number) => {
    const b = num(f, `location.${i}.building_value`), a = num(f, `location.${i}.area_sqft`);
    return a && b ? `$${Math.round(b / a)}` : "";
  };
  return (
    <section className="sheet" id="locations">
      <header>
        <h2>{locs.length > 1 ? `${locs.length} locations` : "The location"}</h2>
        <p>{f.totals.insuredValue !== null && <>{money(f.totals.insuredValue)} in total</>}</p>
      </header>
      <div className="scroll">
        <table className="facts wide">
          <thead>
            <tr>
              <th />
              {locs.map((i) => (
                <th key={i} scope="col">
                  {locationName(f, i)}
                  <span className="small quiet" style={{ display: "block", fontWeight: 400 }}>{[str(f, `location.${i}.address`), str(f, `location.${i}.state`)].filter(Boolean).join(", ")}</span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((d) => (
              <tr key={d.key}>
                <th scope="row">{d.label}</th>
                {locs.map((i) => {
                  const id = `location.${i}.${d.key}`;
                  return <td key={i} style={{ minWidth: 104 }}><EditableFact id={id} label={`${d.label}, ${locationName(f, i)}`} fact={f.facts.find((x) => x.id === id)} missing={required.has(d.key)} /></td>;
                })}
              </tr>
            ))}
            <tr>
              <th scope="row">Building, per sq ft</th>
              {locs.map((i) => <td key={i}><span className="val-code" title="Worked out from the building value and floor area">{perSqft(i)}</span></td>)}
            </tr>
          </tbody>
        </table>
      </div>
    </section>
  );
}

export function Claims() {
  const { v } = useFile();
  const f = v.file;
  const claims = indexes(f, "claim").reverse(), runs = indexes(f, "lossrun");
  const t = f.totals;
  return (
    <section className="sheet" id="claims">
      <header>
        <h2>Claims</h2>
        <p>{runs.length ? `${t.claimsInWindow ? `${plural(t.claimsInWindow, "claim")} in five years, ${money(t.incurredInWindow)} in all` : "No claims in five years"}` : "No claims history was sent"}</p>
      </header>
      {claims.length > 0 && (
        <div className="scroll">
          <table className="facts">
            <thead><tr><th>Date</th><th>What happened</th><th className="num">Cost</th><th>Status</th></tr></thead>
            <tbody>
              {claims.map((i) => {
                const at = (k: string) => f.facts.find((x) => x.id === `claim.${i}.${k}`);
                const old = t.windowFrom && String(at("date")?.value ?? "") < t.windowFrom;
                return (
                  <tr key={i}>
                    <th scope="row" className="nowrap">{at("date")?.source ? <Src source={at("date")!.source!}>{shortDate(String(at("date")!.value))}</Src> : shortDate(String(at("date")?.value ?? ""))}</th>
                    <td>{String(at("description")?.value ?? "")}<span className="small quiet" style={{ display: "block" }}>{[at("line")?.value, at("type")?.value].filter(Boolean).join(", ")}{old ? ". Older than five years, not counted" : ""}</span></td>
                    <td className="num">{at("incurred") && <FactValue fact={at("incurred")!} />}</td>
                    <td>{String(at("status")?.value ?? "")}</td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot><tr><td>Five years</td><td>{t.firesInWindow ? plural(t.firesInWindow, "fire") : ""}</td><td className="num" title={moneyExact(t.incurredInWindow)}>{money(t.incurredInWindow)}</td><td /></tr></tfoot>
          </table>
        </div>
      )}
      {runs.length > 0 && (
        <p className="pad small quiet" style={{ borderTop: claims.length ? "1px solid var(--rule)" : undefined }}>
          {runs.map((i) => {
            const at = (k: string) => f.facts.find((x) => x.id === `lossrun.${i}.${k}`);
            const src = at("valued_on")?.source ?? at("insurer")?.source;
            return <span key={i} style={{ display: "block" }}>{String(at("insurer")?.value ?? "Insurer not named")}, {shortDate(String(at("period_from")?.value ?? ""))} to {shortDate(String(at("period_to")?.value ?? ""))}, {src ? <Src source={src} small>valued {shortDate(String(at("valued_on")?.value ?? "")) || "date not given"}</Src> : "valuation date not given"}</span>;
          })}
        </p>
      )}
    </section>
  );
}
