"use client";
import { useState } from "react";
import { signReleaseAction } from "@/app/actions";
import { working } from "@/lib/working";

/** Stops the agents, or lets them work again. Either way with a name and a reason. The server checks who may do it. */
export function SignRelease({ running, release, mayStop, mayApprove }: { running: boolean; release: number; mayStop: boolean; mayApprove: boolean }) {
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const action = running ? "stopped" : "approved";
  if (running ? !mayStop : !mayApprove) return running ? null : <p className="quiet">Only the compliance lead can approve the agents.</p>;
  if (!open) return <div><button className={running ? "btn" : "btn primary"} onClick={() => setOpen(true)}>{running ? "Stop the agents" : `Approve release ${release}`}</button></div>;
  return (
    <form className="stack" onSubmit={async (e) => {
      e.preventDefault();
      setBusy(true);
      const r = await working(signReleaseAction(action, note));
      setBusy(false);
      if (!r.ok) return setError(r.error);
      setOpen(false);
      setNote("");
      setError("");
    }}>
      <label className="field">
        <span>{running ? "Why are you stopping them?" : "What did you check before approving?"}</span>
        {running && <small>Files being read now are finished. After that, emails stay in the shared inbox. Everything already on the desk still works.</small>}
        <textarea rows={2} minLength={10} required autoFocus value={note} onChange={(e) => setNote(e.target.value)} />
      </label>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="row"><button className="btn primary" disabled={busy}>{busy ? "Signing" : running ? "Sign and stop the agents" : `Sign and approve release ${release}`}</button><button type="button" className="link" onClick={() => setOpen(false)}>Cancel</button></div>
    </form>
  );
}
