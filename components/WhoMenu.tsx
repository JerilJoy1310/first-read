"use client";
import { useEffect, useRef, useState, useTransition } from "react";
import { resetDesk, signIn } from "@/app/actions";
import { PEOPLE } from "@/lib/domain/people";

/** Switch person, or start again with a fresh desk. In production this is just your name and a sign-out. */
export function WhoMenu({ current }: { current: string }) {
  const [open, setOpen] = useState(false);
  const [busy, start] = useTransition();
  const [error, setError] = useState("");
  const box = useRef<HTMLDivElement>(null);
  const me = PEOPLE.find((p) => p.id === current)!;

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !box.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", close);
    };
  }, [open]);

  return (
    <div className="who" ref={box}>
      <button onClick={() => setOpen(!open)} aria-expanded={open} aria-haspopup="true">
        <span>
          <span className="name">{me.name}</span>
          <span className="title">{me.title}</span>
        </span>
        <svg width="10" height="6" viewBox="0 0 10 6" aria-hidden="true"><path d="M1 1l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.6" /></svg>
      </button>
      {open && (
        <div className="menu" aria-label="Change person">
          {PEOPLE.map((p) => (
            <button key={p.id} aria-current={p.id === current} disabled={busy} onClick={() => start(async () => { const r = await signIn(p.id); if (r && !r.ok) setError(r.error); setOpen(false); })}>
              <strong>{p.name}</strong>
              <span className="quiet small" style={{ display: "block" }}>{p.title}</span>
            </button>
          ))}
          <div className="foot small quiet">
            This desk is your own copy.{" "}
            <button className="link" style={{ width: "auto", display: "inline", border: 0, padding: 0 }} disabled={busy} onClick={() => start(async () => { const r = await resetDesk(); if (!r.ok) setError(r.error); setOpen(false); })}>
              Start it again from fresh
            </button>
            {error && <p className="error" style={{ marginTop: 8 }}>{error}</p>}
          </div>
        </div>
      )}
    </div>
  );
}
