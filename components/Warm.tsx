"use client";
import { useEffect } from "react";
import { loadPdfLib, openPdf } from "./file/pdf";

/** Once the page has settled, fetch what the document viewer needs, so that the first document opens without a wait. */
export function Warm() {
  useEffect(() => {
    const t = setTimeout(() => void loadPdfLib().catch(() => {}), 900);
    return () => clearTimeout(t);
  }, []);
  return null;
}

/** On the desk: open the first paper of each file listed, one after another, while nobody is waiting for it. */
export function Papers({ urls }: { urls: string[] }) {
  const key = urls.join(" ");
  useEffect(() => {
    let live = true;
    const t = setTimeout(async () => {
      for (const url of key.split(" ").filter(Boolean)) if (live) await openPdf(url).catch(() => {});
    }, 1200);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [key]);
  return null;
}
