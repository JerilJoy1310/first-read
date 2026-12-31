"use client";
import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { useWorking } from "@/lib/working";

/** Reviewers pick files at random. This lets anyone here do the same, before a reviewer does. */
export function PickOne({ refs }: { refs: number[] }) {
  const router = useRouter();
  const [busy, start] = useTransition();
  useWorking(busy);
  return <button className="btn small" disabled={busy || !refs.length} onClick={() => start(() => router.push(`/file/${refs[Math.floor(Math.random() * refs.length)]}/record`))}>Pick one at random</button>;
}
