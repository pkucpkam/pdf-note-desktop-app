import React, { useEffect, useRef, useCallback, useState } from "react";
import type { PDFPageProxy } from "pdfjs-dist";
import AnnotationCanvas from "./AnnotationCanvas";

interface PdfPageProps {
  /** pdfjs page proxy object for this page */
  page: PDFPageProxy;
  /** Render scale factor */
  scale: number;
  /** 1-based page number (used as React key / data attr) */
  pageNumber: number;
  /** Called when this page enters/exits the viewport */
  onVisibilityChange?: (pageNumber: number, isVisible: boolean) => void;
}

/**
 * Renders a single PDF page onto a <canvas> element, then overlays
 * a transparent fabric.js AnnotationCanvas of exactly the same size.
 *
 * Layer stack (bottom → top):
 *   1. PDF canvas  (pdfjs renders here)
 *   2. Annotation canvas (fabric.js, transparent, absolute-positioned)
 */
const PdfPage: React.FC<PdfPageProps> = ({
  page,
  scale,
  pageNumber,
  onVisibilityChange,
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  // Track render task so we can cancel it if the component unmounts mid-render
  const renderTaskRef = useRef<ReturnType<PDFPageProxy["render"]> | null>(null);
  // IntersectionObserver for tracking which page is visible
  const observerRef = useRef<IntersectionObserver | null>(null);

  // CSS (logical) dimensions of the rendered page — shared with AnnotationCanvas
  // so the overlay matches the PDF canvas pixel-perfectly
  const [cssSize, setCssSize] = useState({ width: 0, height: 0 });

  const renderPage = useCallback(async () => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    // Cancel any ongoing render task before starting a new one
    if (renderTaskRef.current) {
      renderTaskRef.current.cancel();
    }

    const viewport = page.getViewport({ scale });
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    // Logical (CSS) size
    const cssWidth = Math.floor(viewport.width);
    const cssHeight = Math.floor(viewport.height);

    // Set physical pixel dimensions (handles HiDPI / Retina)
    const dpr = window.devicePixelRatio || 1;
    canvas.width = cssWidth * dpr;
    canvas.height = cssHeight * dpr;

    // CSS dimensions match the logical (CSS) size
    canvas.style.width = `${cssWidth}px`;
    canvas.style.height = `${cssHeight}px`;

    // Scale context to account for device pixel ratio
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const renderContext = {
      canvasContext: ctx,
      viewport,
      // canvas field required by pdfjs-dist RenderParameters type
      canvas,
    };

    renderTaskRef.current = page.render(renderContext);
    try {
      await renderTaskRef.current.promise;
      // After successful render, update the CSS size state so the
      // AnnotationCanvas can resize to match
      setCssSize({ width: cssWidth, height: cssHeight });
    } catch (err: unknown) {
      // "Rendering cancelled" is expected when component unmounts quickly
      if (err instanceof Error && err.message !== "Rendering cancelled") {
        console.error(`[PdfPage] Render error on page ${pageNumber}:`, err);
      }
    }
  }, [page, scale, pageNumber]);

  // Re-render whenever page or scale changes
  useEffect(() => {
    renderPage();
    return () => {
      // Cancel render task on unmount / dependency change
      renderTaskRef.current?.cancel();
    };
  }, [renderPage]);

  // Set up IntersectionObserver to track which page is in view
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !onVisibilityChange) return;

    observerRef.current = new IntersectionObserver(
      ([entry]) => {
        onVisibilityChange(pageNumber, entry.isIntersecting);
      },
      {
        // Trigger when at least 30% of the page is visible
        threshold: 0.3,
      }
    );
    observerRef.current.observe(canvas);

    return () => {
      observerRef.current?.disconnect();
    };
  }, [pageNumber, onVisibilityChange]);

  return (
    /*
     * Outer wrapper: position:relative so the absolutely-positioned
     * AnnotationCanvas is anchored to the top-left corner of the PDF page.
     * Width and height are set explicitly to match cssSize so the wrapper
     * doesn't collapse while the canvas is rendering.
     */
    <div
      className="relative flex-shrink-0 shadow-2xl shadow-black/50"
      data-page={pageNumber}
      style={{
        width: cssSize.width || undefined,
        height: cssSize.height || undefined,
      }}
    >
      {/* Layer 1: PDF canvas */}
      <canvas
        ref={canvasRef}
        className="block bg-white"
        aria-label={`PDF page ${pageNumber}`}
      />

      {/* Layer 2: Annotation canvas — transparent fabric.js overlay.
          Only mounted once we know the page dimensions, so cssSize.width > 0. */}
      {cssSize.width > 0 && (
        <AnnotationCanvas
          pageNumber={pageNumber}
          scale={scale}
          cssWidth={cssSize.width}
          cssHeight={cssSize.height}
        />
      )}
    </div>
  );
};

export default React.memo(PdfPage);
