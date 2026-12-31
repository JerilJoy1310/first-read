"use client";
import { useEffect, useRef, useState, useTransition } from "react";
import { resetDesk, signIn, signOut } from "@/app/actions";
import { PEOPLE } from "@/lib/domain/people";
import { useWorking } from "@/lib/working";

/** Switch person, sign out, or start again with a fresh desk. In production this is just your name and a sign-out. */
export function WhoMenu({ current }: { current: string }) {
  const [open, setOpen] = useState(false);
  const [busy, start] = useTransition();
  const [next, setNext] = useState(current);
  const [error, setError] = useState("");
  const box = useRef<HTMLDivElement>(null);
  useWorking(busy);
  // The name changes the moment it is chosen. The page follows.
  const me = PEOPLE.find((p) => p.id === (busy ? next : current))!;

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

  const go = (fn: () => Promise<{ ok: boolean; error?: string } | void>, who = current) => {
    setNext(who);
    setError("");
    setOpen(false);
    start(async () => {
      const r = await fn();
      if (r && !r.ok) {
        setError(r.error ?? "");
        setOpen(true);
      }
    });
  };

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
        <div className="menu">
          <p className="small quiet lead-in">Change person</p>
          {PEOPLE.map((p) => (
            <button key={p.id} aria-current={p.id === current} onClick={() => go(() => signIn(p.id), p.id)}>
              <strong>{p.name}</strong>
              <span className="quiet small" style={{ display: "block" }}>{p.title}</span>
            </button>
          ))}
          <div className="foot">
            <button onClick={() => go(signOut)}><strong className="by-person">Sign out</strong></button>
            <button onClick={() => go(resetDesk)}><strong className="by-person">Start again with a fresh desk</strong><span className="quiet small" style={{ display: "block" }}>This desk is your own copy</span></button>
            {error && <p className="error small">{error}</p>}
          </div>
        </div>
      )}
    </div>
  );
}
