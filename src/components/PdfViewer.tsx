import React, {
  useEffect,
  useRef,
  useState,
  useCallback,
  useLayoutEffect,
} from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { pdfjsLib } from "../lib/pdfWorker";
import { readFile } from "@tauri-apps/plugin-fs";
import { usePdfStore } from "../store/pdfStore";
import { lruPageCache } from "../lib/lruPageCache";
import PdfPage from "./PdfPage";

// Gap between pages in pixels
const PAGE_GAP = 16;

// Number of pages to render above/below the visible area
const OVERSCAN = 2;

interface PdfViewerProps {
  /** Absolute path to the PDF file on disk */
  filePath: string;
  /** Ref that exposes scrollToPage() to the parent (sidebar) */
  scrollToPageRef?: React.MutableRefObject<((n: number) => void) | null>;
  /** Called once the document is fully loaded and pages are ready to scroll */
  onReady?: () => void;
}

/**
 * PdfViewer — loads a PDF from disk and renders it with virtualized/windowed
 * rendering so only the pages in the viewport (+ OVERSCAN) are mounted.
 *
 * Key optimisations vs. the original:
 *  1. @tanstack/react-virtual — only ~5-7 <PdfPage> DOM nodes at any time.
 *  2. pageSizes pre-calculated before any rendering — no layout shift.
 *  3. PDFDocumentProxy stored in pdfStore — shared with Sidebar (one file read).
 *  4. LRU bitmap cache — pages that scroll back in paint instantly.
 *  5. page.cleanup() called when PdfPage unmounts (via prop callback).
 */
const PdfViewer: React.FC<PdfViewerProps> = ({ filePath, scrollToPageRef, onReady }) => {
  const {
    scale,
    setScale,
    setTotalPages,
    setCurrentPage,
    pdfDocument,
    setPdfDocument,
    pageSizes,
    setPageSizes,
  } = usePdfStore();

  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const containerRef = useRef<HTMLDivElement>(null);
  const [containerWidth, setContainerWidth] = useState(0);

  // ── Load PDF from disk — once per filePath ───────────────────────────
  useEffect(() => {
    let cancelled = false;
    setIsLoading(true);
    setLoadError(null);
    // Clear old document/sizes immediately
    setPdfDocument(null);
    setPageSizes([]);
    lruPageCache.clear();

    (async () => {
      try {
        // Read the entire PDF file via Tauri fs plugin.
        // The resulting bytes are stored in pdfStore so the Sidebar can reuse
        // the same PDFDocumentProxy — no second readFile() call needed.
        const bytes = await readFile(filePath);
        if (cancelled) return;

        const doc = await pdfjsLib.getDocument({
          data: bytes,
          // We loaded the full file; disable chunked fetching.
          disableRange: true,
          disableStream: true,
        }).promise;
        if (cancelled) { doc.cleanup(); return; }

        setTotalPages(doc.numPages);

        // Pre-calculate natural (scale=1.0) dimensions for ALL pages.
        // This is purely metadata — no pixels are rendered here.
        // The virtual list needs accurate sizes to compute scroll height upfront.
        const sizes = await Promise.all(
          Array.from({ length: doc.numPages }, async (_, i) => {
            const page = await doc.getPage(i + 1);
            const vp = page.getViewport({ scale: 1.0 });
            // Do NOT call page.cleanup() here — pdfjs caches the page proxy
            // internally and we need it later for rendering.
            return { width: vp.width, height: vp.height };
          })
        );
        if (cancelled) { doc.cleanup(); return; }

        setPageSizes(sizes);
        setPdfDocument(doc);
        setIsLoading(false);
        onReady?.();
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
  }, [filePath, setTotalPages, setPdfDocument, setPageSizes]);

  // ── Track container width for fit-to-width ───────────────────────────
  useLayoutEffect(() => {
    if (!containerRef.current) return;
    const ro = new ResizeObserver((entries) => {
      setContainerWidth(entries[0].contentRect.width);
    });
    ro.observe(containerRef.current);
    return () => ro.disconnect();
  }, []);

  // When container width or first page size changes, compute fit-to-width scale
  useEffect(() => {
    if (!pageSizes.length || !containerWidth) return;
    const naturalWidth = pageSizes[0].width;
    // Subtract 2×24px padding
    const fitScale = (containerWidth - 48) / naturalWidth;
    setScale(fitScale);
  }, [pageSizes, containerWidth, setScale]);

  // ── Zoom via Ctrl+Wheel ───────────────────────────────────────────────
  const { zoomBy } = usePdfStore();
  const handleWheel = useCallback(
    (e: React.WheelEvent) => {
      if (!e.ctrlKey) return;
      e.preventDefault();
      const factor = e.deltaY < 0 ? 1.1 : 1 / 1.1;
      zoomBy(factor);
    },
    [zoomBy]
  );

  // ── Keyboard zoom (+/-/0) ─────────────────────────────────────────────
  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (document.activeElement?.tagName === "INPUT") return;
      if (e.ctrlKey && (e.key === "=" || e.key === "+")) {
        e.preventDefault();
        zoomBy(1.1);
      } else if (e.ctrlKey && e.key === "-") {
        e.preventDefault();
        zoomBy(1 / 1.1);
      } else if (e.ctrlKey && e.key === "0") {
        e.preventDefault();
        if (pageSizes.length && containerWidth) {
          setScale((containerWidth - 48) / pageSizes[0].width);
        }
      }
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [zoomBy, pageSizes, containerWidth, setScale]);

  // ── Virtualizer setup ─────────────────────────────────────────────────
  const rowVirtualizer = useVirtualizer({
    count: pageSizes.length,
    getScrollElement: () => containerRef.current,
    // estimateSize returns the full rendered height for each page index,
    // including the gap. Since pageSizes are at scale=1.0 we scale them here.
    estimateSize: (index) => {
      const ps = pageSizes[index];
      if (!ps) return 800 + PAGE_GAP;
      return Math.floor(ps.height * scale) + PAGE_GAP;
    },
    // Number of pages to render outside the visible area
    overscan: OVERSCAN,
    // Padding at top and bottom of the list (matches the py-6 wrapper)
    paddingStart: 24,
    paddingEnd: 24,
  });

  // Re-measure all items whenever scale changes so the virtual list
  // knows the new heights immediately.
  useEffect(() => {
    rowVirtualizer.measure();
  }, [scale, rowVirtualizer]);

  // ── Current page tracking via IntersectionObserver on virtual items ───
  const visiblePages = useRef<Set<number>>(new Set());
  const handlePageVisibility = useCallback(
    (pageNumber: number, isVisible: boolean) => {
      if (isVisible) {
        visiblePages.current.add(pageNumber);
      } else {
        visiblePages.current.delete(pageNumber);
      }
      if (visiblePages.current.size > 0) {
        setCurrentPage(Math.min(...visiblePages.current));
      }
    },
    [setCurrentPage]
  );

  // ── Scroll to page (exposed to parent via ref) ────────────────────────
  const scrollToPage = useCallback(
    (pageNumber: number) => {
      // pageNumber is 1-based; virtualizer uses 0-based index
      rowVirtualizer.scrollToIndex(pageNumber - 1, { align: "start", behavior: "smooth" });
    },
    [rowVirtualizer]
  );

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

  if (!pdfDocument || !pageSizes.length) {
    // Document loaded but sizes not ready yet (very brief transitional state)
    return (
      <div className="flex-1 flex flex-col items-center justify-center gap-3">
        <div className="w-8 h-8 rounded-full border-2 border-accent-400/30 border-t-accent-400 animate-spin" />
        <p className="text-white/40 text-sm">Preparing pages…</p>
      </div>
    );
  }

  const totalSize = rowVirtualizer.getTotalSize();
  const virtualItems = rowVirtualizer.getVirtualItems();

  return (
    <div
      ref={containerRef}
      className="flex-1 overflow-y-auto overflow-x-auto bg-surface-950 scrollbar-thin"
      onWheel={handleWheel}
    >
      {/*
       * The outer div is sized to the full virtual scroll height so the
       * browser scrollbar behaves correctly for the entire document.
       * The inner div translates to the correct vertical offset so only
       * the visible virtual items are painted at their true positions.
       */}
      <div style={{ height: totalSize, width: "100%", position: "relative" }}>
        <div
          style={{
            position: "absolute",
            top: 0,
            left: 0,
            width: "100%",
            transform: `translateY(${virtualItems[0]?.start ?? 0}px)`,
          }}
        >
          {virtualItems.map((virtualRow) => {
            const pageIndex = virtualRow.index;
            const pageNumber = pageIndex + 1;
            const ps = pageSizes[pageIndex];

            return (
              <div
                key={virtualRow.key}
                data-index={virtualRow.index}
                ref={rowVirtualizer.measureElement}
                // Each row has bottom padding equal to PAGE_GAP so gaps between
                // pages are included in the measured height.
                style={{ paddingBottom: PAGE_GAP }}
                className="flex justify-center"
              >
                {pdfDocument && (
                  <PdfPage
                    pdfDocument={pdfDocument}
                    pageNumber={pageNumber}
                    scale={scale}
                    naturalWidth={ps.width}
                    naturalHeight={ps.height}
                    onVisibilityChange={handlePageVisibility}
                  />
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};

export default PdfViewer;
