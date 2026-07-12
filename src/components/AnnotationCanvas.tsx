import { useEffect, useRef } from "react";
import { Canvas as FabricCanvas } from "fabric";
import { useAnnotationStore } from "../store/annotationStore";
import { useToolStore } from "../store/toolStore";

interface AnnotationCanvasProps {
  /** 1-based page number — used as the registry key in the annotation store */
  pageNumber: number;
  /**
   * CSS logical width of the PDF page canvas (in pixels, no devicePixelRatio applied).
   * The fabric canvas will match this exactly so strokes align with PDF content.
   */
  cssWidth: number;
  /** CSS logical height of the PDF page canvas */
  cssHeight: number;
}

/**
 * AnnotationCanvas — a transparent fabric.js canvas overlay that sits
 * exactly on top of the PDF page canvas.
 *
 * Layout contract (enforced by parent PdfPage):
 *   position: absolute; top: 0; left: 0
 *
 * Transparency contract:
 *   fabric canvas background is set to undefined (fully transparent).
 *   The PDF canvas shows through until the user draws something.
 *
 * Lifecycle:
 *   - On mount  → create fabric.Canvas, register in annotationStore
 *   - On resize → call setDimensions() to resize without disposing
 *   - On unmount → unregisterCanvas (disposes the fabric.Canvas)
 *
 * Pan mode:
 *   When `isPanning` is true, pointer-events are disabled so native
 *   scroll takes over, giving a hand-pan feeling.
 */
const AnnotationCanvas: React.FC<AnnotationCanvasProps> = ({
  pageNumber,
  cssWidth,
  cssHeight,
}) => {
  // Raw <canvas> element that fabric will take over
  const canvasElRef = useRef<HTMLCanvasElement>(null);
  // Fabric.Canvas instance — kept in a ref so resize effect can access it
  const fabricRef = useRef<FabricCanvas | null>(null);

  const { registerCanvas, unregisterCanvas } = useAnnotationStore();
  // Read isPanning to disable pointer events during Space-hold pan
  const isPanning = useToolStore((s) => s.isPanning);

  // ── Mount: initialise fabric.Canvas ────────────────────────────────
  useEffect(() => {
    const el = canvasElRef.current;
    if (!el || cssWidth === 0 || cssHeight === 0) return;

    // Create fabric canvas over our raw <canvas> element
    const fc = new FabricCanvas(el, {
      // Transparent background — PDF canvas shows through
      backgroundColor: undefined,
      // Selection disabled by default; useToolHandlers enables it for "select" tool
      selection: false,
      // Enable retina / HiDPI rendering (fabric handles devicePixelRatio internally)
      enableRetinaScaling: true,
      // Render after each add/remove — kept true for live preview paths
      renderOnAddRemove: true,
      // Width and height in CSS (logical) pixels
      width: cssWidth,
      height: cssHeight,
    });

    fabricRef.current = fc;
    registerCanvas(pageNumber, fc);

    return () => {
      // Unregister disposes the fabric.Canvas and frees its resources
      unregisterCanvas(pageNumber);
      fabricRef.current = null;
    };
    // Only run on mount / unmount — resize is handled by the separate effect below
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pageNumber]);

  // ── Resize: update fabric canvas dimensions when page scale changes ─
  useEffect(() => {
    const fc = fabricRef.current;
    if (!fc || cssWidth === 0 || cssHeight === 0) return;

    // setDimensions keeps existing objects and just adjusts the viewport
    fc.setDimensions({ width: cssWidth, height: cssHeight });
    fc.renderAll();
  }, [cssWidth, cssHeight]);

  return (
    /*
     * Wrapper div — same size as the PDF canvas.
     * pointer-events: none on the wrapper so we can control them on the canvas specifically.
     * During pan mode, disable everything so the scroll container is accessible.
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
          // Disable pointer events during pan mode so native scroll works
          pointerEvents: isPanning ? "none" : "auto",
        }}
        aria-label={`Annotation layer page ${pageNumber}`}
      />
    </div>
  );
};

export default AnnotationCanvas;
