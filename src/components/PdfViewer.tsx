import React, {
  useEffect,
  useRef,
  useState,
  useCallback,
  useLayoutEffect,
} from "react";
import type { PDFPageProxy } from "pdfjs-dist";
import { pdfjsLib } from "../lib/pdfWorker";
import { readFile } from "@tauri-apps/plugin-fs";
import { usePdfStore } from "../store/pdfStore";
import PdfPage from "./PdfPage";

// Gap between pages in pixels
const PAGE_GAP = 16;

interface PdfViewerProps {
  /** Absolute path to the PDF file on disk */
  filePath: string;
  /** Ref that exposes scrollToPage() to the parent (sidebar) */
  scrollToPageRef?: React.MutableRefObject<((n: number) => void) | null>;
}

/**
 * PdfViewer — loads a PDF from disk and renders all pages in a
 * continuous-scroll vertical layout using pdfjs-dist.
 */
const PdfViewer: React.FC<PdfViewerProps> = ({ filePath, scrollToPageRef }) => {
  const { scale, setScale, setTotalPages, setCurrentPage } = usePdfStore();

  const [pages, setPages] = useState<PDFPageProxy[]>([]);
  const [containerWidth, setContainerWidth] = useState(0);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const containerRef = useRef<HTMLDivElement>(null);

  // ── Load PDF from disk ────────────────────────────────────────────────
  useEffect(() => {
    let cancelled = false;
    setIsLoading(true);
    setLoadError(null);
    setPages([]);

    (async () => {
      try {
        // Read the PDF file bytes via Tauri fs plugin
        const bytes = await readFile(filePath);
        if (cancelled) return;

        // Load PDF document with pdfjs
        const doc = await pdfjsLib.getDocument({
          data: bytes,
          // Disable range requests — we already have the full file
          disableRange: true,
          disableStream: true,
        }).promise;
        if (cancelled) return;

        setTotalPages(doc.numPages);

        // Load all page proxies (lightweight — no rendering yet)
        const pageProxies: PDFPageProxy[] = [];
        for (let i = 1; i <= doc.numPages; i++) {
          const p = await doc.getPage(i);
          if (cancelled) { p.cleanup(); return; }
          pageProxies.push(p);
        }
        setPages(pageProxies);
        setIsLoading(false);
      } catch (err) {
        if (!cancelled) {
          console.error("[PdfViewer] Failed to load PDF:", err);
          setLoadError(String(err));
          setIsLoading(false);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [filePath, setTotalPages]);

  // ── Fit-to-width on first load and container resize ──────────────────
  useLayoutEffect(() => {
    if (!containerRef.current) return;
    const ro = new ResizeObserver((entries) => {
      const width = entries[0].contentRect.width;
      setContainerWidth(width);
    });
    ro.observe(containerRef.current);
    return () => ro.disconnect();
  }, []);

  // When container width or first page changes, calculate fit-to-width scale
  useEffect(() => {
    if (!pages.length || !containerWidth) return;
    const firstPage = pages[0];
    const naturalWidth = firstPage.getViewport({ scale: 1.0 }).width;
    // Subtract padding (2×24px) from available width
    const fitScale = (containerWidth - 48) / naturalWidth;
    setScale(fitScale);
  }, [pages, containerWidth, setScale]);

  // ── Zoom via Ctrl+Wheel ───────────────────────────────────────────────
  const { zoomBy } = usePdfStore();
  const handleWheel = useCallback(
    (e: React.WheelEvent) => {
      if (!e.ctrlKey) return;
      e.preventDefault();
      // Zoom in/out by 10% per scroll step
      const factor = e.deltaY < 0 ? 1.1 : 1 / 1.1;
      zoomBy(factor);
    },
    [zoomBy]
  );

  // ── Keyboard zoom (+/-) ───────────────────────────────────────────────
  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      // Only intercept when no input is focused
      if (document.activeElement?.tagName === "INPUT") return;
      if (e.ctrlKey && (e.key === "=" || e.key === "+")) {
        e.preventDefault();
        zoomBy(1.1);
      } else if (e.ctrlKey && e.key === "-") {
        e.preventDefault();
        zoomBy(1 / 1.1);
      } else if (e.ctrlKey && e.key === "0") {
        e.preventDefault();
        // Re-trigger fit-to-width by resetting via the container width effect
        if (pages.length && containerWidth) {
          const naturalWidth = pages[0].getViewport({ scale: 1.0 }).width;
          setScale((containerWidth - 48) / naturalWidth);
        }
      }
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [zoomBy, pages, containerWidth, setScale]);

  // ── Page visibility tracking (IntersectionObserver via PdfPage) ───────
  // Track which pages are currently visible; pick the most-visible one
  const visiblePages = useRef<Set<number>>(new Set());
  const handlePageVisibility = useCallback(
    (pageNumber: number, isVisible: boolean) => {
      if (isVisible) {
        visiblePages.current.add(pageNumber);
      } else {
        visiblePages.current.delete(pageNumber);
      }
      // Update current page to the smallest visible page number
      if (visiblePages.current.size > 0) {
        setCurrentPage(Math.min(...visiblePages.current));
      }
    },
    [setCurrentPage]
  );

  // ── Scroll to a specific page (used by sidebar thumbnails) ───────────
  const scrollToPage = useCallback((pageNumber: number) => {
    const el = containerRef.current?.querySelector(
      `[data-page="${pageNumber}"]`
    ) as HTMLElement | null;
    el?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, []);

  // Expose scrollToPage to parent via ref
  useEffect(() => {
    if (scrollToPageRef) scrollToPageRef.current = scrollToPage;
  }, [scrollToPage, scrollToPageRef]);

  // ── Render ────────────────────────────────────────────────────────────
  if (isLoading) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center gap-3">
        <div className="w-8 h-8 rounded-full border-2 border-accent-400/30 border-t-accent-400 animate-spin" />
        <p className="text-white/40 text-sm">Loading PDF…</p>
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center gap-2 px-8 text-center">
        <span className="text-2xl">⚠️</span>
        <p className="text-danger text-sm font-medium">Failed to load PDF</p>
        <p className="text-white/30 text-xs font-mono break-all">{loadError}</p>
      </div>
    );
  }

  return (
    <div
      ref={containerRef}
      className="flex-1 overflow-y-auto overflow-x-auto bg-surface-950 scrollbar-thin"
      onWheel={handleWheel}
    >
      {/* Center all pages vertically with consistent padding */}
      <div
        className="flex flex-col items-center py-6"
        style={{ gap: PAGE_GAP }}
      >
        {pages.map((page, idx) => (
          <PdfPage
            key={idx}
            page={page}
            scale={scale}
            pageNumber={idx + 1}
            onVisibilityChange={handlePageVisibility}
          />
        ))}
      </div>
    </div>
  );
};

export default PdfViewer;
