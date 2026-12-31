"use client";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { plural } from "@/lib/domain/format";

interface Progress {
  state: string;
  run: { state: string; trigger: string; startedAt: string } | null;
  steps: { key: string; title: string; state: "running" | "done" | "failed"; note: string; startedAt: string; finishedAt: string | null }[];
}

/** The agents at work, step by step, with what each one found as it finishes. */
export function Reading({ refNo }: { refNo: number }) {
  const router = useRouter();
  const [p, setP] = useState<Progress | null>(null);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    let live = true;
    let t: ReturnType<typeof setTimeout>;
    const tick = async () => {
      try {
        const res = await fetch(`/api/file/${refNo}/progress`, { cache: "no-store" });
        if (res.ok) {
          const j = (await res.json()) as Progress;
          if (!live) return;
          setP(j);
          if (j.state !== "reading") {
            router.refresh();
            return;
          }
        }
      } catch {
        // The next tick tries again.
      }
      if (live) t = setTimeout(tick, 900);
    };
    void tick();
    const clock = setInterval(() => setNow(Date.now()), 500);
    return () => {
      live = false;
      clearTimeout(t);
      clearInterval(clock);
    };
  }, [refNo, router]);

  const secs = p?.run ? Math.max(0, Math.round((now - Date.parse(p.run.startedAt)) / 1000)) : 0;
  return (
    <section className="sheet" aria-live="polite">
      <header>
        <h2>{p?.run?.trigger === "reply" ? "The agents are reading the reply" : "The agents are reading the file"}</h2>
        <p>{secs > 0 ? plural(secs, "second") : "Starting"}</p>
      </header>
      <ol className="work">
        {(p?.steps ?? []).map((s) => (
          <li key={s.key}>
            <span className={`tick ${s.state}`} aria-label={s.state} role="img" />
            <strong style={{ fontWeight: 600 }}>{s.title}</strong>
            <span className="small quiet nowrap">{s.finishedAt ? secondsBetween(s.startedAt, s.finishedAt) : ""}</span>
            {s.note && <span className="said">{s.state === "failed" ? "This agent did not finish. The others carry on without it." : s.note}</span>}
          </li>
        ))}
        {!p?.steps.length && <li><span className="tick running" /><span>Opening the email</span></li>}
      </ol>
    </section>
  );
}
const secondsBetween = (a: string, b: string) => {
  const s = (Date.parse(b) - Date.parse(a)) / 1000;
  return s < 1 ? "under 1 s" : `${Math.round(s)} s`;
};

/** While the brief is rewritten after a correction, keep an eye on it and refresh when it is done. */
export function Rewriting({ refNo }: { refNo: number }) {
  const router = useRouter();
  useEffect(() => {
    const t = setInterval(async () => {
      const res = await fetch(`/api/file/${refNo}/progress`, { cache: "no-store" }).catch(() => null);
      const j = res?.ok ? ((await res.json()) as Progress) : null;
      if (j && j.run?.state !== "running") router.refresh();
    }, 1500);
    return () => clearInterval(t);
  }, [refNo, router]);
  return <p className="note small" role="status">The brief is being rewritten to match the latest change.</p>;
}
