"use client";
import { useState } from "react";
import { retryAction } from "@/app/actions";
import { working } from "@/lib/working";

export function TryAgain({ refNo, why }: { refNo: number; why: string | null }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return (
    <section className="sheet">
      <header><h2>The agents could not finish this file</h2></header>
      <div className="pad stack">
        <p>The email and its attachments are safe. Nothing was sent and nothing was decided.</p>
        {why && <p className="small quiet">What went wrong: {why}</p>}
        <button className="btn primary" disabled={busy} onClick={async () => { setBusy(true); const r = await working(retryAction(refNo)); if (!r.ok) setError(r.error); setBusy(false); }}>{busy ? "Starting" : "Try again"}</button>
        {error && <p className="error">{error}</p>}
      </div>
    </section>
  );
}
