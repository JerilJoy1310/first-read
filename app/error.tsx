"use client";
import { useEffect } from "react";

export default function Failed({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);
  return (
    <main className="page" style={{ paddingTop: 80 }}>
      <h1>This page did not load</h1>
      <p style={{ margin: "10px 0 22px" }}>Nothing you did was lost: every change is saved as you make it.{error.digest ? ` If it keeps happening, quote ${error.digest}.` : ""}</p>
      <button className="btn primary" onClick={reset}>Try again</button>
    </main>
  );
}
