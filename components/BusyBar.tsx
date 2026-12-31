"use client";
import { useIsWorking } from "@/lib/working";

export function BusyBar() {
  return <div className={`busy-bar${useIsWorking() ? " on" : ""}`} aria-hidden="true" />;
}
