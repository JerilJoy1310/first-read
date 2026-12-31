"use client";
import { createContext, useCallback, useContext, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import type { Result } from "@/app/actions";
import type { ChainedEvent } from "@/lib/domain/record";
import type { DocText } from "@/lib/domain/evidence";
import type { Permission } from "@/lib/domain/authority";
import type { Guide } from "@/lib/domain/guide";
import type { DocKind } from "@/lib/domain/merge";
import type { Decision, FileDoc, Lane, Person, Source, State } from "@/lib/domain/types";

export interface DocView {
  id: string;
  name: string;
  kind: DocKind;
  mediaType: string;
  size: number;
  pages: number;
  scanned: boolean;
  sheets?: DocText["sheets"];
  text?: string;
}
export interface FileView {
  ref: number;
  state: State;
  lane: Lane | null;
  owner: string | null;
  insured: string | null;
  broker: string;
  subject: string;
  receivedAt: string;
  file: FileDoc;
  docs: DocView[];
  messages: { id: string; direction: "in" | "out"; kind: string; from: string; to: string; subject: string; body: string; at: string; by: string | null }[];
  events: ChainedEvent[];
  decisions: { decision: Decision; by: string; reason: string; against: boolean; againstReason: string | null; at: string }[];
  steps: { key: string; title: string; agent: string; state: string; note: string; model: string | null; cost: number; ms: number }[];
  rewriting: boolean;
  guide: Guide;
  guideNow: number;
  person: Person;
  may: Record<Decision, Permission>;
  emails: Record<"quote" | "decline", { subject: string; body: string }>;
  reply: { body: string; files: string[] } | null;
}

interface Ctx {
  v: FileView;
  shown: Source | null;
  show: (s: Source | null) => void;
  viewerOpen: boolean;
  setViewerOpen: (b: boolean) => void;
  /** Run a server action, refresh the page, and hand back any error to show next to the control. */
  act: (fn: () => Promise<Result>) => Promise<string>;
}
const C = createContext<Ctx | null>(null);
export const useFile = () => useContext(C)!;

export function FileProvider({ value, children }: { value: FileView; children: React.ReactNode }) {
  const router = useRouter();
  const [shown, setShown] = useState<Source | null>(null);
  const [viewerOpen, setViewerOpen] = useState(false);
  const show = useCallback((s: Source | null) => {
    setShown(s ? { ...s } : null);
    if (s) setViewerOpen(true);
  }, []);
  const act = useCallback(async (fn: () => Promise<Result>) => {
    const r = await fn();
    router.refresh();
    return r.ok ? "" : r.error;
  }, [router]);
  const ctx = useMemo(() => ({ v: value, shown, show, viewerOpen, setViewerOpen, act }), [value, shown, show, viewerOpen, act]);
  return <C.Provider value={ctx}>{children}</C.Provider>;
}

export const canWork = (v: FileView) => (v.person.role === "assistant" || v.person.level > 0) && v.state !== "decided" && v.state !== "reading" && v.state !== "not_submission";
