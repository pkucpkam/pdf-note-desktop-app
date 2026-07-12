import { useEffect, useRef } from "react";
import { Canvas as FabricCanvas } from "fabric";
import { useAnnotationStore } from "../store/annotationStore";
import { useToolStore } from "../store/toolStore";
import { usePdfStore } from "../store/pdfStore";

interface AnnotationCanvasProps {
  /** 1-based page number — used as the registry key in the annotation store */
  pageNumber: number;
  /**
   * The current (target) zoom scale factor of the PDF.
   * Used for the initial zoom set on mount and after resize commits.
   */
  scale: number;
  /**
   * The scale at which the PDF canvas was *last painted* (committedScale from PdfPage).
   * The AnnotationCanvas resize — setDimensions() + setZoom() + renderAll() —
   * fires only when this value changes, i.e. after the debounced offscreen
   * render completes and the visible canvas has been swapped.
   *
   * During the CSS-transform zoom phase (between scale changes and their commit),
   * committedScale stays constant, so fabric is NOT resized. The whole inner
   * scale-div (including this canvas) is scaled by CSS transform instead,
   * keeping annotation strokes pixel-perfectly aligned without any resize flicker.
   */
  committedScale: number;
  /**
   * CSS logical width of the PDF page canvas at committedScale (in pixels,
   * no devicePixelRatio applied). Matches PdfPage's committedCssWidth.
   * The fabric canvas will be sized to this value so strokes align with
   * PDF content at the committed resolution.
   */
  cssWidth: number;
  /** CSS logical height of the PDF page canvas at committedScale */
  cssHeight: number;
}

/**
 * AnnotationCanvas — a transparent fabric.js canvas overlay that sits
 * exactly on top of the PDF page canvas.
 *
 * Layout contract (enforced by parent PdfPage):
 *   Both this component and the PDF canvas live inside an inner scale-div
 *   that applies CSS transform: scale(scaleRatio) during zoom transitions.
 *   This means annotation strokes scale together with the PDF content
 *   without any coordinate mismatch, for the full duration of the zoom.
 *
 * Resize contract:
 *   cssWidth/cssHeight (= committedCssWidth/committedCssHeight from PdfPage)
 *   only change when committedScale changes — i.e. after the offscreen render
 *   completes and the new frame is committed. At that point we call
 *   setDimensions() + setZoom() + renderAll() to refresh the fabric canvas
 *   to the new committed resolution. This avoids spurious resize flashes.
 *
 * Lifecycle with virtualized rendering:
 *   - On mount  → create fabric.Canvas, register in annotationStore,
 *                 then restore any cached annotation JSON.
 *   - On resize → call setDimensions() only when committedScale changes.
 *   - On unmount → annotationStore.unregisterCanvas() serializes to JSON
 *                  before disposing, so strokes survive virtual list cycles.
 *
 * Pan mode:
 *   When `isPanning` is true, pointer-events are disabled so native
 *   scroll takes over, giving a hand-pan feeling.
 */
const AnnotationCanvas: React.FC<AnnotationCanvasProps> = ({
  pageNumber,
  scale,
  committedScale,
  cssWidth,
  cssHeight,
}) => {
  // Raw <canvas> element that fabric will take over
  const canvasElRef = useRef<HTMLCanvasElement>(null);
  // Fabric.Canvas instance — kept in a ref so resize effect can access it
  const fabricRef = useRef<FabricCanvas | null>(null);

  const { registerCanvas, unregisterCanvas, getAnnotationJson, triggerSave } =
    useAnnotationStore();
  // Read isPanning to disable pointer events during Space-hold pan
  const isPanning = useToolStore((s) => s.isPanning);
  // Database file ID for saving annotations
  const fileId = usePdfStore((s) => s.fileId);

  // ── Mount: initialise fabric.Canvas and restore cached annotations ────
  useEffect(() => {
    const el = canvasElRef.current;
    if (!el || cssWidth === 0 || cssHeight === 0) return;

    // Create fabric canvas over our raw <canvas> element.
    const fc = new FabricCanvas(el, {
      // Transparent background — PDF canvas shows through
      backgroundColor: undefined,
      // Selection disabled by default; useToolHandlers enables it for "select" tool
      selection: false,
      // Enable retina / HiDPI rendering (fabric handles devicePixelRatio internally)
      enableRetinaScaling: true,
      // Render after each add/remove — kept true for live preview paths
      renderOnAddRemove: true,
      width: cssWidth,
      height: cssHeight,
    });

    // Set initial zoom so drawing coordinates are always normalised to scale=1.0.
    // `scale` here equals `committedScale` at mount time (PdfPage resets
    // committedScale = scale in its hard-reset effect before this mounts).
    fc.setZoom(scale);

    fabricRef.current = fc;
    registerCanvas(pageNumber, fc);

    // Restore annotations that were cached when this page last unmounted.
    // Key mechanism for keeping strokes alive across virtual list cycles.
    const cachedJson = getAnnotationJson(pageNumber);
    if (cachedJson) {
      fc.loadFromJSON(JSON.parse(cachedJson))
        .then(() => {
          // Re-apply zoom after deserialization (scale captured at mount time
          // equals committedScale, which is correct for the restored state).
          fc.setZoom(scale);
          fc.renderAll();
        })
        .catch((err) => {
          console.error(
            `[AnnotationCanvas] Failed to restore page ${pageNumber}:`,
            err
          );
        });
    }

    return () => {
      // unregisterCanvas serializes the canvas to annotationJsonCache before
      // disposing — see annotationStore.ts for the implementation.
      unregisterCanvas(pageNumber);
      fabricRef.current = null;
    };
    // Only run on mount / unmount — resize is handled by the separate effect below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pageNumber]);

  // ── Auto-save: listen to fabric events ────────────────────────────────
  useEffect(() => {
    const fc = fabricRef.current;
    if (!fc || fileId === null) return;

    const handleSave = () => {
      const json = JSON.stringify(fc.toJSON());
      triggerSave(fileId, pageNumber, json);
    };

    fc.on("object:added", handleSave);
    fc.on("object:modified", handleSave);
    fc.on("object:removed", handleSave);
    fc.on("path:created", handleSave);

    return () => {
      fc.off("object:added", handleSave);
      fc.off("object:modified", handleSave);
      fc.off("object:removed", handleSave);
      fc.off("path:created", handleSave);
    };
  }, [fileId, pageNumber, triggerSave]);

  // ── Committed resize: update fabric dimensions when a new frame is committed ──
  /**
   * This effect fires only when `committedScale` (and thus cssWidth/cssHeight)
   * actually changes — i.e. after the debounced offscreen render in PdfPage
   * completes and the new frame is swapped into the visible canvas.
   *
   * It does NOT fire on every wheel/pinch tick. During the CSS-transform
   * zoom phase the inner scale-div handles the visual scaling, so fabric
   * can stay at its last committed size without any resize/clear cycle.
   */
  useEffect(() => {
    const fc = fabricRef.current;
    if (!fc || cssWidth === 0 || cssHeight === 0) return;

    fc.setDimensions({ width: cssWidth, height: cssHeight });
    // committedScale == scale at the moment this fires (they're in sync after commit)
    fc.setZoom(committedScale);
    fc.renderAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cssWidth, cssHeight, committedScale]); // NOT `scale` — avoids resize on every tick

  return (
    /*
     * Wrapper div — same size as the committed PDF canvas.
     * pointer-events: none on the wrapper so we can control them on the canvas
     * specifically. During pan mode, disable everything so the scroll container
     * is accessible.
     */
    <div
      style={{
        position: "absolute",
        top: 0,
        left: 0,
        width: cssWidth,
        height: cssHeight,
        pointerEvents: "none",
      }}
    >
      {/* fabric.js takes over this <canvas> element */}
      <canvas
        ref={canvasElRef}
        style={{
          position: "absolute",
          top: 0,
          left: 0,
          pointerEvents: isPanning ? "none" : "auto",
        }}
        aria-label={`Annotation layer page ${pageNumber}`}
      />
    </div>
  );
};

export default AnnotationCanvas;
