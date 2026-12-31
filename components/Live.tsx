"use client";
import { useRouter } from "next/navigation";
import { useEffect } from "react";

/**
 * Pages open from what the browser fetched ahead of time. This asks the server for a one-line summary of the
 * same data and reloads the page only if it differs, so a page is both immediate and never out of date.
 */
export function Live({ stamp, file, every }: { stamp: string; file?: number; every?: number }) {
  const router = useRouter();
  useEffect(() => {
    let live = true;
    const look = async () => {
      if (document.hidden) return;
      const res = await fetch(`/api/pulse${file ? `?file=${file}` : ""}`, { cache: "no-store" }).catch(() => null);
      if (live && res?.ok && (await res.text()) !== stamp && live) router.refresh();
    };
    void look();
    const t = every ? setInterval(() => void look(), every) : null;
    const back = () => void look();
    window.addEventListener("focus", back);
    return () => {
      live = false;
      if (t) clearInterval(t);
      window.removeEventListener("focus", back);
    };
  }, [router, stamp, file, every]);
  return null;
}
