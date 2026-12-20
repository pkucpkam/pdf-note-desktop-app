import { useEffect, useRef } from "react";
import { Canvas as FabricCanvas } from "fabric";
import { useAnnotationStore } from "../store/annotationStore";
import { useToolStore } from "../store/toolStore";
import { applyCanvasMode } from "../lib/canvasMode";
import { attachInteraction } from "../lib/canvasInteraction";

interface AnnotationCanvasProps {
  /** 1-based page number — registry key in the annotation store */
  pageNumber: number;
  /** Target zoom (used for the initial zoom on mount) */
  scale: number;
  /**
   * Scale at which the PDF canvas was last painted. The fabric canvas is only
   * resized when this changes (after PdfPage's debounced re-render), so it
   * stays aligned with the PDF bitmap during CSS-transform zooming.
   */
  committedScale: number;
  cssWidth: number;
  cssHeight: number;
}

/**
 * Transparent fabric.js overlay on top of one PDF page.
 *
 * Coordinates inside fabric are normalised to scale 1.0 (= PDF points via the
 * pdf.js viewport) by `setZoom(scale)`, so annotations are resolution
 * independent and map 1:1 to the PDF on save.
 *
 * Input handling lives in lib/canvasInteraction.ts; pan/hand/touch gestures
 * are intercepted by PdfViewer before they ever reach this canvas.
 */
const AnnotationCanvas: React.FC<AnnotationCanvasProps> = ({
  pageNumber,
  scale,
  committedScale,
  cssWidth,
  cssHeight,
}) => {
  const canvasElRef = useRef<HTMLCanvasElement>(null);
  const fabricRef = useRef<FabricCanvas | null>(null);

  // ── Mount: create canvas, restore annotations, attach input ──────────
  useEffect(() => {
    const el = canvasElRef.current;
    if (!el || cssWidth === 0 || cssHeight === 0) return;

    const fc = new FabricCanvas(el, {
      backgroundColor: undefined,
      selection: false,
      enableRetinaScaling: true,
      // Pointer events give us pointerType (pen / touch / mouse) + pressure
      enablePointerEvents: true,
      renderOnAddRemove: true,
      // Keep the active object in place in the stack when selected
      preserveObjectStacking: true,
      // Faster pointer handling: we never need offscreen rendering
      skipOffscreen: false,
      // Our own eraser circle replaces the cursor; avoid touch defaults
      allowTouchScrolling: false,
      width: cssWidth,
      height: cssHeight,
    });
    fc.setZoom(scale);
    fabricRef.current = fc;

    const store = useAnnotationStore.getState();
    store.registerCanvas(pageNumber, fc);
    applyCanvasMode(fc, useToolStore.getState().activeTool);
    const detach = attachInteraction(fc, pageNumber);

    const cachedJson = store.getPageJson(pageNumber);
    if (cachedJson) {
      fc.loadFromJSON(JSON.parse(cachedJson))
        .then(() => {
          if (fabricRef.current !== fc) return;
          applyCanvasMode(fc, useToolStore.getState().activeTool);
          fc.requestRenderAll();
        })
        .catch((err) => console.error(`[AnnotationCanvas] restore page ${pageNumber} failed:`, err));
    }

    return () => {
      detach();
      fabricRef.current = null;
      useAnnotationStore.getState().unregisterCanvas(pageNumber, fc);
    };
    // Mount/unmount only — resize is handled below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pageNumber]);

  // ── Committed resize ─────────────────────────────────────────────────
  useEffect(() => {
    const fc = fabricRef.current;
    if (!fc || cssWidth === 0 || cssHeight === 0) return;
    fc.setDimensions({ width: cssWidth, height: cssHeight });
    fc.setZoom(committedScale);
    fc.requestRenderAll();
  }, [cssWidth, cssHeight, committedScale]);

  return (
    <div
      style={{
        position: "absolute",
        top: 0,
        left: 0,
        width: cssWidth,
        height: cssHeight,
      }}
    >
      <canvas
        ref={canvasElRef}
        style={{ position: "absolute", top: 0, left: 0 }}
        aria-label={`Annotation layer page ${pageNumber}`}
      />
    </div>
  );
};

export default AnnotationCanvas;
