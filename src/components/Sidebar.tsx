import React, { useEffect, useRef, useState, useCallback } from "react";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { pdfjsLib } from "../lib/pdfWorker";
import { usePdfStore } from "../store/pdfStore";

// Thumbnail width in pixels (height is proportional)
const THUMB_WIDTH = 160;

interface ThumbnailProps {
  doc: PDFDocumentProxy;
  pageNumber: number;
  isActive: boolean;
  onClick: (n: number) => void;
}

/**
 * Renders a single thumbnail for one PDF page.
 * Uses a small offscreen canvas to generate the preview.
 */
const Thumbnail: React.FC<ThumbnailProps> = ({
  doc,
  pageNumber,
  isActive,
  onClick,
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [rendered, setRendered] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const page = await doc.getPage(pageNumber);
      if (cancelled) { page.cleanup(); return; }

      const naturalVp = page.getViewport({ scale: 1.0 });
      const thumbScale = THUMB_WIDTH / naturalVp.width;
      const viewport = page.getViewport({ scale: thumbScale });

      const canvas = canvasRef.current;
      if (!canvas) return;

      canvas.width = viewport.width;
      canvas.height = viewport.height;

      const ctx = canvas.getContext("2d");
      if (!ctx) return;

      const task = page.render({ canvasContext: ctx, viewport, canvas });
      try {
        await task.promise;
        if (!cancelled) setRendered(true);
      } catch {
        /* render cancelled or failed — ignore */
      } finally {
        page.cleanup();
      }
    })();

    return () => { cancelled = true; };
  }, [doc, pageNumber]);

  return (
    <button
      onClick={() => onClick(pageNumber)}
      className={`
        group relative w-full flex flex-col items-center gap-1.5 p-2 rounded-lg
        transition-all duration-150 cursor-pointer
        ${isActive
          ? "bg-accent-400/15 ring-1 ring-accent-400/60"
          : "hover:bg-white/5"
        }
      `}
      title={`Page ${pageNumber}`}
    >
      {/* Thumbnail canvas */}
      <div className={`
        relative overflow-hidden rounded shadow-md flex-shrink-0
        ${!rendered ? "bg-surface-800 animate-pulse" : ""}
      `}
        style={{ width: THUMB_WIDTH }}
      >
        <canvas
          ref={canvasRef}
          className="block w-full h-auto"
          style={{ display: rendered ? "block" : "none" }}
        />
        {/* Placeholder while rendering */}
        {!rendered && (
          <div
            className="bg-surface-800"
            style={{ width: THUMB_WIDTH, height: Math.round(THUMB_WIDTH * 1.414) }}
          />
        )}
      </div>

      {/* Page number label */}
      <span className={`
        text-[10px] font-mono tabular-nums
        ${isActive ? "text-accent-400 font-semibold" : "text-white/35"}
      `}>
        {pageNumber}
      </span>

      {/* Active indicator dot */}
      {isActive && (
        <span className="absolute right-2 top-2 w-1.5 h-1.5 rounded-full bg-accent-400" />
      )}
    </button>
  );
};

interface SidebarProps {
  /** Called when user clicks a thumbnail; parent should scroll PDF to that page */
  onPageClick: (n: number) => void;
}

/**
 * Sidebar showing PDF page thumbnails.
 * Loads the PDF document independently using pdfjs (lightweight, no main thread rendering).
 */
const Sidebar: React.FC<SidebarProps> = ({ onPageClick }) => {
  const { filePath, totalPages, currentPage } = usePdfStore();
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null);

  // Load document proxy when file path changes
  useEffect(() => {
    if (!filePath) { setDoc(null); return; }

    let cancelled = false;
    (async () => {
      try {
        // Import here to avoid circular dependency with PdfViewer
        const { readFile } = await import("@tauri-apps/plugin-fs");
        const bytes = await readFile(filePath);
        if (cancelled) return;

        const pdfDoc = await pdfjsLib.getDocument({
          data: bytes,
          disableRange: true,
          disableStream: true,
        }).promise;
        if (!cancelled) setDoc(pdfDoc);
      } catch (err) {
        console.error("[Sidebar] Failed to load PDF for thumbnails:", err);
      }
    })();

    return () => { cancelled = true; };
  }, [filePath]);

  const handleClick = useCallback(
    (n: number) => onPageClick(n),
    [onPageClick]
  );

  // ── No file open ──────────────────────────────────────────────────────
  if (!filePath || !doc) {
    return (
      <aside className="w-48 bg-surface-900 border-r border-white/5 flex flex-col items-center justify-center p-4">
        <div className="text-center">
          <div className="text-2xl mb-2 opacity-30">📄</div>
          <p className="text-white/20 text-xs leading-relaxed">
            Open a PDF to see page thumbnails
          </p>
        </div>
      </aside>
    );
  }

  return (
    <aside className="w-48 bg-surface-900 border-r border-white/5 flex flex-col overflow-hidden">
      {/* Header */}
      <div className="px-3 py-2 border-b border-white/5 flex-shrink-0">
        <span className="text-[10px] uppercase tracking-widest text-white/25 font-medium">
          Pages · {totalPages}
        </span>
      </div>

      {/* Thumbnail list */}
      <div className="flex-1 overflow-y-auto overflow-x-hidden scrollbar-thin p-2 flex flex-col gap-1">
        {Array.from({ length: totalPages }, (_, i) => i + 1).map((n) => (
          <Thumbnail
            key={n}
            doc={doc}
            pageNumber={n}
            isActive={currentPage === n}
            onClick={handleClick}
          />
        ))}
      </div>
    </aside>
  );
};

export default Sidebar;
