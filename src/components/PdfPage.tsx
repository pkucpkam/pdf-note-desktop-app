import React, { useEffect, useRef, useCallback, useState } from "react";
import type { PDFDocumentProxy, PDFPageProxy } from "pdfjs-dist";
import { lruPageCache } from "../lib/lruPageCache";
import AnnotationCanvas from "./AnnotationCanvas";

interface PdfPageProps {
  /** Shared PDF document proxy (from pdfStore) */
  pdfDocument: PDFDocumentProxy;
  /** 1-based page number */
  pageNumber: number;
  /** Render scale factor */
  scale: number;
  /** Natural (scale=1.0) page width — used for placeholder sizing */
  naturalWidth: number;
  /** Natural (scale=1.0) page height — used for placeholder sizing */
  naturalHeight: number;
  /** Called when this page enters/exits the viewport */
  onVisibilityChange?: (pageNumber: number, isVisible: boolean) => void;
}

/**
 * Renders a single PDF page onto a <canvas> element, then overlays
 * a transparent fabric.js AnnotationCanvas of exactly the same size.
 *
 * ## Flicker-free zoom — 2-layer approach
 *
 * Layer 1 (instant, ~0 ms):
 *   When `scale` changes, we immediately apply a CSS `transform: scale(ratio)`
 *   to the inner container that holds both the PDF canvas and the annotation
 *   overlay. The canvas is NOT cleared or resized — no white frame leaks out.
 *
 * Layer 2 (high-quality, ~180 ms debounced):
 *   After the scale stops changing, we render the page at the new scale into
 *   an OffscreenCanvas first. Only when rendering is complete do we `drawImage`
 *   the result into the visible canvas and reset the CSS transform to 1.
 *
 * Key terms:
 *   `scale`          — target scale (updated every wheel/key event tick)
 *   `committedScale` — scale at which the visible canvas was last painted
 *   `scaleRatio`     — cssWidth / committedCssWidth  (drives CSS transform)
 *
 * Layer stack (bottom → top):
 *   1. PDF canvas   (pdfjs renders here)
 *   2. Annotation canvas (fabric.js, transparent, absolute-positioned)
 *
 * Both layers live inside the same inner scale-div and scale together,
 * keeping annotation strokes pixel-perfectly aligned with PDF content.
 */
const PdfPage: React.FC<PdfPageProps> = ({
  pdfDocument,
  pageNumber,
  scale,
  naturalWidth,
  naturalHeight,
  onVisibilityChange,
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const renderTaskRef = useRef<ReturnType<PDFPageProxy["render"]> | null>(null);
  const pageProxyRef = useRef<PDFPageProxy | null>(null);
  const observerRef = useRef<IntersectionObserver | null>(null);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  /**
   * Render generation counter.
   * Incremented before every renderPage() dispatch.
   * Each renderPage() call captures its own gen; stale renders bail out
   * before writing to the visible canvas, preventing race conditions.
   */
  const renderGenRef = useRef(0);

  // ── Dimensions ────────────────────────────────────────────────────────
  // Target (CSS) dimensions at the current prop scale — used by the outer
  // wrapper div so the virtualizer always measures the correct row height.
  const cssWidth = Math.floor(naturalWidth * scale);
  const cssHeight = Math.floor(naturalHeight * scale);

  // committedScale: the scale at which the visible canvas was last painted.
  // Starts equal to the initial scale so scaleRatio = 1 on first render.
  const committedScaleRef = useRef<number>(scale);
  const [committedScale, setCommittedScale] = useState<number>(scale);

  // Dimensions matching committedScale — the inner scale-div and canvas are
  // sized to these values; CSS transform bridges the gap to cssWidth/cssHeight.
  const committedCssWidth = Math.floor(naturalWidth * committedScale);
  const committedCssHeight = Math.floor(naturalHeight * committedScale);

  // Ratio applied as CSS transform on the inner container (GPU-accelerated).
  // = 1 when canvas is up-to-date, > 1 while zooming in, < 1 while zooming out.
  const scaleRatio = committedCssWidth > 0 ? cssWidth / committedCssWidth : 1;

  // Whether the PDF canvas has been painted at least once (first paint flag).
  const [isRendered, setIsRendered] = useState(false);

  // ── Core render: renders into OffscreenCanvas, then swaps ─────────────
  /**
   * Renders the page at `targetScale` into an OffscreenCanvas (or hidden
   * <canvas> fallback), then — only when rendering is fully complete —
   * copies the result into the visible canvas and updates committedScale.
   *
   * @param targetScale  The scale to render at.
   * @param gen          The render generation from renderGenRef; stale
   *                     renders (gen !== renderGenRef.current) are discarded.
   */
  const renderPage = useCallback(
    async (targetScale: number, gen: number) => {
      const canvas = canvasRef.current;
      if (!canvas) return;

      const targetCssW = Math.floor(naturalWidth * targetScale);
      const targetCssH = Math.floor(naturalHeight * targetScale);
      const dpr = window.devicePixelRatio || 1;
      const physW = targetCssW * dpr;
      const physH = targetCssH * dpr;

      // ── LRU cache hit: fast path ───────────────────────────────────────
      const cached = lruPageCache.get(pageNumber, targetScale);
      if (cached) {
        const ctx = canvas.getContext("2d");
        if (ctx && renderGenRef.current === gen) {
          // Resize physical buffer and draw from cache.
          // NOTE: canvas.style.width/height are intentionally NOT set here.
          // The CSS size is controlled exclusively by the inner scale-div (React
          // state), so we never fight with its transform. Setting style sizes
          // here while scaleRatio != 1 would cause a double-zoom artifact.
          canvas.width = physW;
          canvas.height = physH;
          ctx.drawImage(cached, 0, 0, physW, physH);
          committedScaleRef.current = targetScale;
          setCommittedScale(targetScale);
          setIsRendered(true);
        }
        return;
      }

      // ── Full render via pdfjs into an OffscreenCanvas ─────────────────
      try {
        // Cancel any still-running pdfjs task before starting a new one.
        if (renderTaskRef.current) {
          renderTaskRef.current.cancel();
          renderTaskRef.current = null;
        }

        const page = await pdfDocument.getPage(pageNumber);
        // Check generation AFTER the async getPage() call — a newer render
        // may have started while we were waiting.
        if (renderGenRef.current !== gen) return;
        pageProxyRef.current = page;

        const viewport = page.getViewport({ scale: targetScale });

        // Create an OffscreenCanvas so the visible canvas is never touched
        // until rendering is 100% complete.
        let offscreen: OffscreenCanvas | HTMLCanvasElement;
        try {
          // OffscreenCanvas is GPU-accelerated on both WebView2 and WKWebView.
          offscreen = new OffscreenCanvas(physW, physH);
        } catch {
          // Fallback: a detached <canvas> element (never appended to the DOM).
          const tmp = document.createElement("canvas");
          tmp.width = physW;
          tmp.height = physH;
          offscreen = tmp;
        }

        const offCtx = offscreen.getContext("2d") as CanvasRenderingContext2D | null;
        if (!offCtx) return;
        // Apply HiDPI scaling to the offscreen context.
        offCtx.setTransform(dpr, 0, 0, dpr, 0, 0);

        renderTaskRef.current = page.render({
          // canvas: null instructs pdfjs to render via canvasContext (offscreen).
          // canvasContext is the legacy/offscreen path; canvas=null is required
          // when supplying a context that is not backed by an HTMLCanvasElement.
          canvas: null,
          canvasContext: offCtx,
          viewport,
        });
        await renderTaskRef.current.promise;
        renderTaskRef.current = null;

        // Stale check after the long async render — a newer dispatch may have won.
        if (renderGenRef.current !== gen) return;

        // ── Swap: commit offscreen result to the visible canvas ──────────
        // canvas.width/height are set here to resize the physical buffer.
        // canvas.style.width/height are intentionally NOT set — the CSS size
        // is controlled exclusively by the inner scale-div (React state) so it
        // stays in sync with the transform. Setting style sizes here while
        // the parent scaleRatio != 1 would produce a double-zoom for 1–2 frames.
        const ctx = canvas.getContext("2d");
        if (!ctx) return;

        canvas.width = physW;
        canvas.height = physH;
        ctx.drawImage(offscreen as CanvasImageSource, 0, 0);

        // Cache rendered bitmap for future scroll-back-in (no re-render needed)
        try {
          const bitmap = await createImageBitmap(offscreen as ImageBitmapSource);
          lruPageCache.set(pageNumber, targetScale, bitmap);
        } catch {
          // createImageBitmap may fail in some environments — silently skip
        }

        // Update committed scale → triggers state update → scaleRatio resets to 1
        committedScaleRef.current = targetScale;
        setCommittedScale(targetScale);
        setIsRendered(true);
      } catch (err: unknown) {
        // RenderingCancelledException fires when we call renderTask.cancel().
        // This is expected during rapid zoom; suppress it to avoid console noise.
        if (err instanceof Error) {
          const isCancellation =
            err.name === "RenderingCancelledException" ||
            err.message === "Rendering cancelled";
          if (!isCancellation) {
            console.error(`[PdfPage] Render error on page ${pageNumber}:`, err);
          }
        }
      }
    },
    // renderPage is stable across scale changes — scale is passed as a parameter.
    [pdfDocument, pageNumber, naturalWidth, naturalHeight]
  );

  // ── Hard reset: new page or document ──────────────────────────────────
  /**
   * Triggered when pageNumber or pdfDocument changes (NOT on scale change).
   * Clears any debounce, cancels any in-flight render, resets committed scale
   * to the current scale (so scaleRatio = 1), and renders immediately.
   */
  useEffect(() => {
    if (debounceRef.current) {
      clearTimeout(debounceRef.current);
      debounceRef.current = null;
    }
    if (renderTaskRef.current) {
      renderTaskRef.current.cancel();
      renderTaskRef.current = null;
    }

    renderGenRef.current += 1;
    const gen = renderGenRef.current;

    // Show placeholder only on a full page/doc change, not on scale change
    setIsRendered(false);

    // Reset committed scale so inner container is correctly sized on first paint
    committedScaleRef.current = scale;
    setCommittedScale(scale);

    renderPage(scale, gen);

    return () => {
      // Invalidate any in-flight renders from this effect instance
      renderGenRef.current += 1;
      if (renderTaskRef.current) {
        renderTaskRef.current.cancel();
        renderTaskRef.current = null;
      }
      if (pageProxyRef.current) {
        // Free pdfjs internal resources (decoded font data, image objects, etc.)
        pageProxyRef.current.cleanup();
        pageProxyRef.current = null;
      }
    };
    // scale intentionally omitted — scale changes are handled by the debounce effect.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pageNumber, pdfDocument]);

  // ── Debounced scale update ─────────────────────────────────────────────
  /**
   * Triggered on every scale change. Does NOT clear canvas or set isRendered(false).
   * Instead:
   *   1. Immediately: scaleRatio updates → CSS transform applied (GPU, ~0 ms)
   *   2. After 180 ms: renderPage() fires with the settled scale
   *
   * If scale is already committed (equal to committedScaleRef), we skip the
   * debounce — this covers the initial mount case where both effects run and
   * the hard-reset effect has already set committedScaleRef = scale.
   */
  useEffect(() => {
    if (debounceRef.current) {
      clearTimeout(debounceRef.current);
      debounceRef.current = null;
    }

    // Guard: skip if scale hasn't actually changed from what's committed.
    // This prevents a redundant debounce on initial mount (hard-reset effect
    // sets committedScaleRef.current = scale before this effect runs).
    if (scale === committedScaleRef.current) return;

    debounceRef.current = setTimeout(() => {
      debounceRef.current = null;
      renderGenRef.current += 1;
      renderPage(scale, renderGenRef.current);
    }, 180);

    return () => {
      if (debounceRef.current) {
        clearTimeout(debounceRef.current);
        debounceRef.current = null;
      }
    };
    // renderPage is stable; scale is the only true dependency here.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scale]);

  // ── IntersectionObserver — track which page is in view ────────────────
  useEffect(() => {
    // The outer wrapper div is the parent of the inner scale-div,
    // which is the parent of the canvas. So we need to go up two levels.
    const outerWrapper = canvasRef.current?.parentElement?.parentElement;
    if (!outerWrapper || !onVisibilityChange) return;

    observerRef.current = new IntersectionObserver(
      ([entry]) => {
        onVisibilityChange(pageNumber, entry.isIntersecting);
      },
      { threshold: 0.1 }
    );
    observerRef.current.observe(outerWrapper);

    return () => {
      observerRef.current?.disconnect();
      // Notify parent that this page is no longer visible when unmounting
      onVisibilityChange(pageNumber, false);
    };
  }, [pageNumber, onVisibilityChange]);

  return (
    /*
     * Outer wrapper: sized to cssWidth/cssHeight (TARGET scale).
     * The virtualizer measures this element to compute row heights.
     * overflow:hidden clips the inner container when scaleRatio > 1 so
     * scaled content doesn't visually bleed outside the row boundaries.
     */
    <div
      className="relative flex-shrink-0 shadow-2xl shadow-black/50"
      data-page={pageNumber}
      style={{ width: cssWidth, height: cssHeight, overflow: "hidden" }}
    >
      {/* Placeholder background — only visible before the very first render */}
      {!isRendered && (
        <div
          className="absolute inset-0 bg-white animate-pulse"
          style={{ borderRadius: 1 }}
        />
      )}

      {/*
       * Inner scale container — sized to committedCssWidth/committedCssHeight.
       * CSS transform: scale(scaleRatio) visually stretches it to fill the outer
       * wrapper WITHOUT clearing or resizing the canvas beneath it.
       *
       * transformOrigin: 'top left' keeps the top-left corner anchored so the
       * page doesn't appear to jump during zoom.
       *
       * willChange: 'transform' hints to the compositor to promote this layer
       * to a GPU tile, ensuring the CSS scale is handled off the main thread on
       * both WebView2 (Windows) and WKWebView (macOS).
       *
       * Both the PDF canvas and the annotation overlay live inside this div,
       * so they scale together — no coordinate mismatch between layers.
       */}
      <div
        style={{
          position: "absolute",
          top: 0,
          left: 0,
          width: committedCssWidth,
          height: committedCssHeight,
          transform: scaleRatio !== 1 ? `scale(${scaleRatio})` : undefined,
          transformOrigin: "top left",
          willChange: "transform",
        }}
      >
        {/* Layer 1: PDF canvas.
             width/height are never set via inline style — the canvas fills the
             inner scale-div via position:absolute + inset:0. This ensures the
             CSS size is always controlled by React state (committedCssWidth/H)
             and is never out of sync with the parent's CSS transform. */}
        <canvas
          ref={canvasRef}
          className="block bg-white"
          style={{
            position: "absolute",
            inset: 0,
            width: "100%",
            height: "100%",
            opacity: isRendered ? 1 : 0,
            transition: "opacity 0.15s ease",
          }}
          aria-label={`PDF page ${pageNumber}`}
        />

        {/* Layer 2: Annotation canvas — transparent fabric.js overlay.
            Shares the same CSS scale transform, keeping strokes aligned
            with PDF content throughout the entire zoom sequence. */}
        {committedCssWidth > 0 && (
          <AnnotationCanvas
            pageNumber={pageNumber}
            scale={scale}
            committedScale={committedScale}
            cssWidth={committedCssWidth}
            cssHeight={committedCssHeight}
          />
        )}
      </div>
    </div>
  );
};

export default React.memo(PdfPage);
