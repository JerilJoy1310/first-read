"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { findRange } from "@/lib/domain/find";
import { KIND_NAME } from "@/lib/domain/merge";
import type { Source } from "@/lib/domain/types";
import { useFile, type DocView } from "./context";
import { openPdf, type PdfDoc } from "./pdf";

/** The address changes with the content, so the browser can keep what it has already fetched. */
const address = (ref: number, d: DocView) => `/api/doc/${ref}/${d.id}?v=${d.print}`;
const isPdf = (d: DocView) => !d.sheets && d.text === undefined && !d.mediaType.startsWith("image/");

/** The broker's own papers, always beside the file, with the words behind any fact marked in yellow. */
export function Viewer() {
  const { v, shown, show, viewerOpen, setViewerOpen } = useFile();
  const [picked, setPicked] = useState<string | null>(null);
  const id = shown?.doc ?? picked ?? v.docs.find((d) => d.id.startsWith("d"))?.id ?? v.docs[0]?.id;
  const doc = v.docs.find((d) => d.id === id);
  const tabs = useRef<HTMLDivElement>(null);

  useEffect(() => {
    tabs.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [id]);
  useEffect(() => {
    if (!viewerOpen) return;
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setViewerOpen(false);
    document.addEventListener("keydown", esc);
    return () => document.removeEventListener("keydown", esc);
  }, [viewerOpen, setViewerOpen]);

  // The rest of the papers, fetched while the first is being read.
  useEffect(() => {
    const t = setTimeout(() => {
      for (const d of v.docs) {
        if (isPdf(d)) void openPdf(address(v.ref, d)).catch(() => {});
        else if (d.mediaType.startsWith("image/")) new Image().src = address(v.ref, d);
      }
    }, 700);
    return () => clearTimeout(t);
  }, [v.ref, v.docs]);

  if (!doc) return null;
  const mark = shown?.doc === doc.id ? shown : null;
  return (
    <aside className={`viewer${viewerOpen ? " open" : ""}`} aria-label="Documents">
      <div className="viewer-close"><button className="btn small" onClick={() => setViewerOpen(false)}>Back to the file</button></div>
      <div className="docs" role="tablist" aria-label="Documents" ref={tabs}>
        {v.docs.map((d) => (
          <button key={d.id} role="tab" aria-selected={d.id === doc.id} onClick={() => { show(null); setPicked(d.id); }} title={d.name}>
            <span>{d.name}</span>
            <small>{d.kind === "email" || d.kind === "reply" ? "Email" : cap(KIND_NAME[d.kind])}{d.scanned ? ", scan" : ""}</small>
          </button>
        ))}
      </div>
      <div className="canvas" key={doc.id}>
        {doc.sheets ? <Sheet doc={doc} mark={mark} /> : doc.text !== undefined ? <Text text={doc.text} mark={mark} /> : doc.mediaType.startsWith("image/") ? <Picture url={address(v.ref, doc)} mark={mark} name={doc.name} /> : <Pdf url={address(v.ref, doc)} mark={mark} scanned={doc.scanned} />}
      </div>
      {mark && (mark.quote || mark.cell) && (
        <p className="said" role="status">
          {mark.cell ? <>Copied from cell <strong>{mark.cell}</strong> of {doc.name}.</> : doc.scanned ? <>Read from a scan, page {mark.page ?? 1}: <span className="agent-mark">{mark.quote}</span>. Look for it on the page.</> : <>Page {mark.page ?? 1}: <span className="agent-mark">{mark.quote!.length > 220 ? `${mark.quote!.slice(0, 217)}…` : mark.quote}</span></>}
        </p>
      )}
    </aside>
  );
}
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

function Text({ text, mark }: { text: string; mark: Source | null }) {
  const at = useMemo(() => (mark?.quote ? findRange(text, mark.quote) : null), [text, mark]);
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    // Braces matter: newer browsers return a promise from scrollIntoView, and React would take it for a clean-up.
    ref.current?.scrollIntoView({ block: "center" });
  }, [at]);
  return (
    <div className="text-page plain">
      {at ? <>{text.slice(0, at[0])}<mark ref={ref}>{text.slice(...at)}</mark>{text.slice(at[1])}</> : text}
    </div>
  );
}

const letter = (i: number): string => (i >= 26 ? letter(Math.floor(i / 26) - 1) : "") + String.fromCharCode(65 + (i % 26));

function Sheet({ doc, mark }: { doc: DocView; mark: Source | null }) {
  const n = Math.max(0, mark?.sheet ? doc.sheets!.findIndex((s) => s.name === mark.sheet) : (mark?.page ?? 1) - 1);
  const s = doc.sheets![n] ?? doc.sheets![0];
  const width = Math.max(...s.rows.map((r) => r.length), 1);
  const cell = mark?.cell ?? (mark?.quote ? cellOf(s.rows, mark.quote) : null);
  const ref = useRef<HTMLTableCellElement>(null);
  useEffect(() => {
    ref.current?.scrollIntoView({ block: "center", inline: "center" });
  }, [cell]);
  return (
    <table className="grid">
      <thead><tr><th />{Array.from({ length: width }, (_, j) => <th key={j}>{letter(j)}</th>)}</tr></thead>
      <tbody>
        {s.rows.map((r, i) => (
          <tr key={i}>
            <th scope="row">{i + 1}</th>
            {Array.from({ length: width }, (_, j) => {
              const on = cell === `${letter(j)}${i + 1}`;
              const x = r[j];
              return <td key={j} className={on ? "on" : typeof x === "number" ? "num" : undefined} ref={on ? ref : undefined}>{typeof x === "number" && !(Number.isInteger(x) && x > 1800 && x < 2100) ? x.toLocaleString("en-US") : (x ?? "")}</td>;
            })}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
function cellOf(rows: (string | number | boolean | null)[][], quote: string): string | null {
  for (const [i, r] of rows.entries()) for (const [j, x] of r.entries()) if (typeof x === "string" && findRange(x, quote)) return `${letter(j)}${i + 1}`;
  return null;
}

function Picture({ url, mark, name }: { url: string; mark: Source | null; name: string }) {
  return (
    <div className="pdf-page">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={url} alt={name} style={{ display: "block", width: "100%" }} />
      {mark && <div className="hl-frame" />}
    </div>
  );
}

type Rect = { left: number; top: number; width: number; height: number };

function Pdf({ url, mark, scanned }: { url: string; mark: Source | null; scanned: boolean }) {
  const [pdf, setPdf] = useState<PdfDoc | null>(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    let live = true;
    openPdf(url).then((d) => live && setPdf(d), () => live && setError(true));
    return () => {
      live = false;
    };
  }, [url]);
  if (error) return <p className="text-page">This document could not be shown here. <a href={url} target="_blank" rel="noreferrer">Open it in a new tab</a>.</p>;
  if (!pdf) return <p className="text-page quiet">Opening the document</p>;
  return <>{Array.from({ length: pdf.numPages }, (_, i) => <PdfPage key={i} pdf={pdf} n={i + 1} mark={mark && (mark.page ?? 1) === i + 1 ? mark : null} scanned={scanned} />)}</>;
}

function PdfPage({ pdf, n, mark, scanned }: { pdf: PdfDoc; n: number; mark: Source | null; scanned: boolean }) {
  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const first = useRef<HTMLDivElement>(null);
  const [ratio, setRatio] = useState(1.294);
  const [rects, setRects] = useState<Rect[]>([]);

  useEffect(() => {
    let task: { cancel: () => void } | null = null;
    let live = true;
    let drawn = 0;
    const draw = async () => {
      const width = box.current?.clientWidth ?? 0;
      if (!width || Math.abs(width - drawn) < 12) return;
      drawn = width;
      const page = await pdf.getPage(n);
      if (!live || !canvas.current) return;
      const base = page.getViewport({ scale: 1 });
      setRatio(base.height / base.width);
      const vp = page.getViewport({ scale: (width / base.width) * Math.min(window.devicePixelRatio || 1, 2) });
      task?.cancel();
      canvas.current.width = vp.width;
      canvas.current.height = vp.height;
      const t = page.render({ canvas: canvas.current, viewport: vp });
      task = t;
      await t.promise.catch(() => {});
    };
    void draw();
    const watch = new ResizeObserver(() => void draw());
    if (box.current) watch.observe(box.current);
    return () => {
      live = false;
      watch.disconnect();
      task?.cancel();
    };
  }, [pdf, n]);

  useEffect(() => {
    let live = true;
    (async () => {
      if (!mark?.quote || scanned) return live && setRects([]);
      const page = await pdf.getPage(n);
      const vp = page.getViewport({ scale: 1 });
      const items = (await page.getTextContent()).items.filter((i): i is import("pdfjs-dist/types/src/display/api").TextItem => "str" in i && i.str.length > 0);
      const at = findRange(items.map((i) => i.str).join(""), mark.quote);
      const out: Rect[] = [];
      let pos = 0;
      for (const i of items) {
        const a = Math.max(at?.[0] ?? 0, pos), b = Math.min(at?.[1] ?? 0, pos + i.str.length);
        if (at && a < b && i.str.trim()) {
          const h = i.height || Math.hypot(i.transform[2], i.transform[3]);
          const x = i.transform[4] + (i.width * (a - pos)) / i.str.length, w = (i.width * (b - a)) / i.str.length;
          const [x1, y1] = vp.convertToViewportPoint(x, i.transform[5] - h * 0.24) as [number, number];
          const [x2, y2] = vp.convertToViewportPoint(x + w, i.transform[5] + h * 0.92) as [number, number];
          out.push({ left: (Math.min(x1, x2) - 1.5) / vp.width, top: Math.min(y1, y2) / vp.height, width: (Math.abs(x2 - x1) + 3) / vp.width, height: Math.abs(y2 - y1) / vp.height });
        }
        pos += i.str.length;
      }
      if (live) setRects(out);
    })().catch(() => live && setRects([]));
    return () => {
      live = false;
    };
  }, [pdf, n, mark, scanned]);

  useEffect(() => {
    if (mark) (first.current ?? box.current)?.scrollIntoView({ block: first.current ? "center" : "nearest" });
  }, [mark, rects]);

  return (
    <div className="pdf-page" ref={box} style={{ aspectRatio: `1 / ${ratio}` }}>
      <canvas ref={canvas} aria-label={`Page ${n}`} role="img" />
      {rects.map((r, i) => <div key={i} ref={i === 0 ? first : undefined} className="hl" style={{ left: `${r.left * 100}%`, top: `${r.top * 100}%`, width: `${r.width * 100}%`, height: `${r.height * 100}%` }} />)}
      {mark && scanned && <div className="hl-frame" />}
    </div>
  );
}
