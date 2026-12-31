type Lib = typeof import("pdfjs-dist");
export type PdfDoc = import("pdfjs-dist").PDFDocumentProxy;

let lib: Promise<Lib> | null = null;
let worker: import("pdfjs-dist").PDFWorker | null = null;
const open = new Map<string, Promise<PdfDoc>>();
const KEEP = 14;

export function loadPdfLib(): Promise<Lib> {
  return (lib ??= import("pdfjs-dist").then((l) => {
    l.GlobalWorkerOptions.workerSrc = `/pdf.worker.min.mjs?v=${l.version}`;
    return l;
  }));
}

/** Documents stay open for a while, so going back to one, or on to the next, does not start again. */
export function openPdf(url: string): Promise<PdfDoc> {
  let doc = open.get(url);
  open.delete(url);
  doc ??= loadPdfLib().then((l) => l.getDocument({ url, worker: (worker ??= new l.PDFWorker()) }).promise);
  open.set(url, doc);
  doc.catch(() => open.delete(url));
  if (open.size > KEEP) {
    const [oldest, gone] = open.entries().next().value!;
    open.delete(oldest);
    void gone.then((d) => d.loadingTask.destroy()).catch(() => {});
  }
  return doc;
}
