"use client";
import { useState } from "react";
import { setFactAction } from "@/app/actions";
import { field } from "@/lib/domain/fields";
import { moneyExact, show as showValue } from "@/lib/domain/format";
import { personName } from "@/lib/domain/people";
import type { Fact, Source } from "@/lib/domain/types";
import { canWork, useFile, type FileView } from "./context";

const sameSource = (a: Source | null, b: Source | null) => Boolean(a && b && a.doc === b.doc && a.page === b.page && a.quote === b.quote && a.cell === b.cell);

/** Where a fact came from, in words: "Delmar loss runs.pdf, page 2" or "Values.xlsx, cell L5". */
export function sourceName(v: FileView, s: Source): string {
  const doc = v.docs.find((d) => d.id === s.doc);
  return doc ? `${doc.name}${s.cell ? `, cell ${s.cell}` : doc.pages > 1 ? `, page ${s.page ?? 1}` : ""}` : "Source";
}

/** Anything underlined in yellow was read by an agent. Click it to see the words it came from. */
export function Src({ source, children, small }: { source: Source; children: React.ReactNode; small?: boolean }) {
  const { v, shown, show } = useFile();
  return (
    <button type="button" className={small ? "src ref" : "src"} aria-pressed={sameSource(shown, source)} onClick={() => show(source)} title={sourceName(v, source)}>
      <span>{children}</span>
    </button>
  );
}

export function FactValue({ fact, long }: { fact: Fact; long?: boolean }) {
  const def = field(fact.group, fact.key);
  const text = showValue(def, fact.value);
  const exact = def.type === "money" && typeof fact.value === "number" ? moneyExact(fact.value) : undefined;
  if (fact.person) {
    const p = fact.person;
    const was = p.was !== undefined && p.was !== null ? `, was ${showValue(def, p.was)}` : "";
    return <span className="val-person" title={`${p.action === "confirmed" ? "Confirmed" : p.action === "entered" ? "Entered" : "Corrected"} by ${personName(p.by)}${was}${p.note ? `. ${p.note}` : ""}`}>{text}</span>;
  }
  if (!fact.source || fact.trust === "worked_out" || fact.trust === "lookup") return <span className="val-code" title={fact.trust === "lookup" ? "From Tarnfield's location data" : "Worked out from other values"}>{text}</span>;
  return (
    <>
      <Src source={fact.source}><span title={exact}>{text}</span></Src>
      {fact.trust === "unfound" && <span className="look">check this</span>}
      {fact.trust === "scan" && <span className="look" style={{ color: "var(--pencil)" }}>{long ? "read from a scan" : "scan"}</span>}
    </>
  );
}

/** A value with a way to change it. Changes are a person's, so the control and the result are blue. */
export function EditableFact({ fact, id, label, missing }: { fact?: Fact; id: string; label: string; missing?: boolean }) {
  const { v, act } = useFile();
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const def = field(id.split(".")[0] as Fact["group"], id.split(".").at(-1)!);

  if (editing) {
    return (
      <form className="inline-edit" onSubmit={async (e) => {
        e.preventDefault();
        const value = String(new FormData(e.currentTarget).get("value") ?? "");
        setBusy(true);
        const err = await act(() => setFactAction(v.ref, id, value));
        setBusy(false);
        setError(err);
        if (!err) setEditing(false);
      }}>
        <input className="input" name="value" aria-label={label} autoFocus defaultValue={fact ? (def.type === "money" && typeof fact.value === "number" ? moneyExact(fact.value) : showValue(def, fact.value)) : ""} />
        <button className="btn small primary" disabled={busy}>Save</button>
        <button type="button" className="link small" onClick={() => { setEditing(false); setError(""); }}>Cancel</button>
        {error && <span className="missing small">{error}</span>}
      </form>
    );
  }
  return (
    <>
      {fact && fact.value !== null ? <FactValue fact={fact} /> : <span className={missing ? "missing" : "quiet"}>{missing ? "Missing" : "Not given"}</span>}
      {canWork(v) && <button type="button" className="link edit" onClick={() => setEditing(true)}>{fact && fact.value !== null ? "Change" : "Add"}<span className="visually-hidden"> {label}</span></button>}
    </>
  );
}
