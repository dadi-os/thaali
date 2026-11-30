import { useEffect, useRef, useState } from "react";
import { BytesFrame } from "./Frame";
import { ViewerNotice } from "./Notice";
import { useBytes } from "./useBytes";
import type { FileSource } from "./source";

type PdfDocument = import("pdfjs-dist").PDFDocumentProxy;

/** One page, drawn to a canvas when it first scrolls near the view and left drawn after. */
function Page({
  doc,
  number,
  width,
}: {
  doc: PdfDocument;
  number: number;
  width: number;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const holder = useRef<HTMLDivElement>(null);
  const [height, setHeight] = useState(Math.round(width * 1.3));
  useEffect(() => {
    const node = holder.current;
    if (node === null) {
      return;
    }
    let cancelled = false;
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) {
          return;
        }
        observer.disconnect();
        void doc.getPage(number).then(async (page) => {
          const base = page.getViewport({ scale: 1 });
          const scale = width / base.width;
          const ratio = window.devicePixelRatio || 1;
          const viewport = page.getViewport({ scale: scale * ratio });
          const target = canvas.current;
          if (cancelled || target === null) {
            return;
          }
          target.width = Math.floor(viewport.width);
          target.height = Math.floor(viewport.height);
          setHeight(Math.round(viewport.height / ratio));
          await page.render({ canvas: target, viewport }).promise;
        });
      },
      { rootMargin: "600px 0px" },
    );
    observer.observe(node);
    return () => {
      cancelled = true;
      observer.disconnect();
    };
  }, [doc, number, width]);
  return (
    <div
      ref={holder}
      style={{ width, height }}
      className="mx-auto bg-white shadow-sm"
    >
      <canvas
        ref={canvas}
        style={{ width, height }}
        aria-label={`Page ${number}`}
      />
    </div>
  );
}

/** The PDF's pages, drawn by pdf.js so it reads the same in every web view (the native PDF frame is blank in some). */
function Pages({ source, bytes }: { source: FileSource; bytes: Uint8Array }) {
  const [doc, setDoc] = useState<PdfDocument | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [width, setWidth] = useState(0);
  const column = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let task: { destroy: () => Promise<void> } | null = null;
    let live = true;
    void (async () => {
      try {
        const [pdfjs, worker] = await Promise.all([
          import("pdfjs-dist"),
          import("pdfjs-dist/build/pdf.worker.min.mjs?url"),
        ]);
        pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
        const loading = pdfjs.getDocument({ data: bytes.slice() });
        task = loading;
        const loaded = await loading.promise;
        if (live) {
          setDoc(loaded);
        }
      } catch (err: unknown) {
        if (live) {
          setError(err instanceof Error ? err.message : String(err));
        }
      }
    })();
    return () => {
      live = false;
      void task?.destroy();
    };
  }, [bytes]);
  useEffect(() => {
    const node = column.current;
    if (node === null) {
      return;
    }
    const measure = () =>
      setWidth(Math.max(240, Math.min(900, node.clientWidth - 32)));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  if (error !== null) {
    return (
      <ViewerNotice
        source={source}
        title="Could not read this PDF"
        detail={error}
      />
    );
  }
  return (
    <div ref={column} className="flex flex-col gap-3 bg-rule/40 px-4 py-4">
      {doc === null || width === 0 ? (
        <span
          aria-label={`Loading ${source.name}`}
          className="mx-auto h-[60vh] w-full max-w-[640px] animate-pulse rounded bg-rule/60"
        />
      ) : (
        Array.from({ length: doc.numPages }, (_, i) => (
          <Page key={i} doc={doc} number={i + 1} width={width} />
        ))
      )}
    </div>
  );
}

/** A PDF in the viewer. */
export default function PdfView({ source }: { source: FileSource }) {
  const bytes = useBytes(source);
  return (
    <BytesFrame source={source} what="PDF" bytes={bytes}>
      {(data) => <Pages source={source} bytes={data} />}
    </BytesFrame>
  );
}
