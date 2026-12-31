import { useEffect, useSyncExternalStore } from "react";

/** Counts what is on its way to or from the server, so that one line under the bar can show that a click was heard. */
let count = 0;
const listeners = new Set<() => void>();
function change(by: number) {
  count = Math.max(0, count + by);
  listeners.forEach((f) => f());
}

export async function working<T>(p: Promise<T>): Promise<T> {
  change(1);
  try {
    return await p;
  } finally {
    change(-1);
  }
}

/** The same, for something that is simply on or off. */
export function useWorking(on: boolean) {
  useEffect(() => {
    if (!on) return;
    change(1);
    return () => change(-1);
  }, [on]);
}

export const useIsWorking = () => useSyncExternalStore((f) => { listeners.add(f); return () => listeners.delete(f); }, () => count > 0, () => false);
