import { useEffect, useRef } from "react";
import { Canvas as FabricCanvas } from "fabric";
import { useAnnotationStore } from "../store/annotationStore";
import { useToolStore } from "../store/toolStore";
import { usePdfStore } from "../store/pdfStore";

interface AnnotationCanvasProps {
  /** 1-based page number — used as the registry key in the annotation store */
  pageNumber: number;
  /** The current zoom scale factor of the PDF */
  scale: number;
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
  scale,
  cssWidth,
  cssHeight,
}) => {
  // Raw <canvas> element that fabric will take over
  const canvasElRef = useRef<HTMLCanvasElement>(null);
  // Fabric.Canvas instance — kept in a ref so resize effect can access it
  const fabricRef = useRef<FabricCanvas | null>(null);

  const { registerCanvas, unregisterCanvas, triggerSave } = useAnnotationStore();
  // Read isPanning to disable pointer events during Space-hold pan
  const isPanning = useToolStore((s) => s.isPanning);
  // Database file ID for saving annotations
  const fileId = usePdfStore((s) => s.fileId);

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
    
    // Set initial zoom so drawing coordinates are always normalized to scale=1.0
    fc.setZoom(scale);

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

  // ── Auto-save: listen to fabric events ─────────────────────────────
  useEffect(() => {
    const fc = fabricRef.current;
    if (!fc || fileId === null) return;

    const handleSave = () => {
      // Serialize fabric canvas to JSON string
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

  // ── Resize: update fabric canvas dimensions when page scale changes ─
  useEffect(() => {
    const fc = fabricRef.current;
    if (!fc || cssWidth === 0 || cssHeight === 0) return;

    // setDimensions keeps existing objects and just adjusts the viewport element
    fc.setDimensions({ width: cssWidth, height: cssHeight });
    // setZoom scales the internal fabric coordinate system to match the PDF
    fc.setZoom(scale);
    fc.renderAll();
  }, [cssWidth, cssHeight, scale]);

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
