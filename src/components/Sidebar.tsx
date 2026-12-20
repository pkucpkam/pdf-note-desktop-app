import React, { useEffect, useRef, useState, useCallback } from "react";
import { usePdfStore } from "../store/pdfStore";

// Thumbnail width in pixels (height is proportional)
const THUMB_WIDTH = 160;

interface ThumbnailProps {
  pageNumber: number;
  totalPages: number;
  isActive: boolean;
  onClick: (n: number) => void;
  onInsertAfter: (n: number) => void;
  onDelete: (n: number) => void;
}

/**
 * Renders a single thumbnail for one PDF page.
 * Uses the shared PDFDocumentProxy from pdfStore — no separate file read.
 * Uses a small offscreen canvas to generate the preview.
 */
const Thumbnail: React.FC<ThumbnailProps> = ({
  pageNumber,
  totalPages,
  isActive,
  onClick,
  onInsertAfter,
  onDelete,
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [rendered, setRendered] = useState(false);
  // Read the shared document from the store
  const pdfDocument = usePdfStore((s) => s.pdfDocument);

  useEffect(() => {
    if (!pdfDocument) return;
    let cancelled = false;

    (async () => {
      const page = await pdfDocument.getPage(pageNumber);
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
  }, [pdfDocument, pageNumber]);

  return (
    <div
      role="button"
      tabIndex={0}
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

      {/* Hover actions: insert after / delete */}
      <div className="absolute right-3 top-3 flex flex-col gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
        <button
          type="button"
          title="Chèn trang sau trang này"
          onClick={(e) => { e.stopPropagation(); onInsertAfter(pageNumber); }}
          className="w-6 h-6 rounded-md bg-surface-950/90 text-accent-400 hover:bg-accent-400 hover:text-surface-950 text-sm leading-none flex items-center justify-center shadow cursor-pointer"
        >+</button>
        {totalPages > 1 && (
          <button
            type="button"
            title="Xoá trang này"
            onClick={(e) => { e.stopPropagation(); onDelete(pageNumber); }}
            className="w-6 h-6 rounded-md bg-surface-950/90 text-danger hover:bg-danger hover:text-surface-950 text-xs leading-none flex items-center justify-center shadow cursor-pointer"
          >✕</button>
        )}
      </div>
    </div>
  );
};

interface SidebarProps {
  /** Called when user clicks a thumbnail; parent should scroll PDF to that page */
  onPageClick: (n: number) => void;
  onInsertAfter: (n: number) => void;
  onDeletePage: (n: number) => void;
}

/**
 * Sidebar showing PDF page thumbnails.
 * Uses the shared PDFDocumentProxy from pdfStore instead of loading the PDF
 * a second time — saves one readFile() IPC call and one pdfjs document parse.
 */
const Sidebar: React.FC<SidebarProps> = ({ onPageClick, onInsertAfter, onDeletePage }) => {
  const { filePath, totalPages, currentPage, pdfDocument, docVersion } = usePdfStore();

  const handleClick = useCallback(
    (n: number) => onPageClick(n),
    [onPageClick]
  );

  // ── No file open or document not yet loaded ───────────────────────────
  if (!filePath || !pdfDocument) {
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
            key={`${docVersion}:${n}`}
            pageNumber={n}
            totalPages={totalPages}
            isActive={currentPage === n}
            onClick={handleClick}
            onInsertAfter={onInsertAfter}
            onDelete={onDeletePage}
          />
        ))}
        <button
          type="button"
          onClick={() => onInsertAfter(totalPages)}
          className="mt-1 mb-2 mx-2 py-2 rounded-lg border border-dashed border-white/15 text-white/40 hover:text-accent-400 hover:border-accent-400/60 text-xs cursor-pointer transition-colors"
        >
          + Thêm trang
        </button>
      </div>
    </aside>
  );
};

export default Sidebar;
