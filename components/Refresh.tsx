"use client";
import { useRouter } from "next/navigation";
import { useEffect } from "react";

/** Reload the page's data while something on it is still changing. */
export function Refresh({ every }: { every: number }) {
  const router = useRouter();
  useEffect(() => {
    const t = setInterval(() => router.refresh(), every);
    return () => clearInterval(t);
  }, [router, every]);
  return null;
}
