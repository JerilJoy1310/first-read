"use client";
import { useEffect, useRef, useState, useTransition } from "react";
import { signIn } from "@/app/actions";
import { PEOPLE } from "@/lib/domain/people";

const SEES: Record<string, string> = {
  maya: "Checks what the agents were unsure of and writes to brokers",
  owen: "Decides files up to $20m",
  priya: "Decides referrals, up to $75m",
  ruth: "Owns the appetite guide and any exception to it",
  marcus: "Opens the record of any decision",
  dana: "Watches how the desk is running",
};

export function SignIn({ ready }: { ready: boolean }) {
  const [busy, start] = useTransition();
  const [who, setWho] = useState("");
  const [error, setError] = useState("");
  const laid = useRef<Promise<unknown> | null>(null);

  // The visitor's own desk is laid out while they read this page, so signing in does not wait for it.
  useEffect(() => {
    if (ready) laid.current ??= fetch("/api/desk", { method: "POST" }).catch(() => null);
  }, [ready]);

  const enter = (id: string) => {
    setWho(id);
    setError("");
    start(async () => {
      await laid.current;
      const r = await signIn(id);
      if (r && !r.ok) setError(r.error);
    });
  };

  return (
    <div className="sheet">
      <table className="signin">
        <caption>Sign in as</caption>
        <tbody>
          {PEOPLE.map((p) => (
            <tr key={p.id}>
              <td>
                <button disabled={busy || !ready} aria-busy={busy && who === p.id} onClick={() => enter(p.id)}>
                  <span>
                    <strong>{p.name}</strong>, {p.title}
                    <span className="small quiet" style={{ display: "block" }}>{busy && who === p.id ? "Opening the desk" : SEES[p.id]}</span>
                  </span>
                  <span className="line" aria-hidden="true"><span className="signature">{p.name}</span></span>
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {!ready && <p className="note" style={{ margin: 16 }}>The agents are still preparing the sample files. This takes a few minutes after a new release. Reload the page shortly.</p>}
      {error && <p className="error" style={{ margin: 16 }}>{error}</p>}
    </div>
  );
}
