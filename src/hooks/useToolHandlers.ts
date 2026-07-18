import { useEffect, useRef } from "react";
import { IText, type FabricObject } from "fabric";
import type { Canvas as FabricCanvas } from "fabric";
import { useAnnotationStore } from "../store/annotationStore";
import { useToolStore } from "../store/toolStore";
import { buildPenPath, buildHighlightPath, buildShape } from "../utils/drawingUtils";
import type { Tool } from "../store/toolStore";
import { CURSOR_PEN, CURSOR_HIGHLIGHT, CURSOR_ERASER } from "../lib/cursors";

// ─── Helpers ──────────────────────────────────────────────────────────
function serializeCanvas(canvas: FabricCanvas): string {
  return JSON.stringify(canvas.toJSON());
}

// ─── Configure canvas mode based on active tool ──────────────────────
function applyCanvasMode(canvas: FabricCanvas, tool: Tool, isPanning: boolean) {
  if (isPanning) {
    canvas.selection = false;
    canvas.defaultCursor = "grab";
    canvas.hoverCursor = "grab";
    canvas.forEachObject((o) => { o.selectable = false; o.evented = false; });
    return;
  }

  const isSelect = tool === "select";
  canvas.selection = isSelect;

  canvas.forEachObject((o) => {
    o.selectable = isSelect;
    o.evented = isSelect || tool === "eraser";
  });

  const cursors: Record<Tool, string> = {
    pen: CURSOR_PEN,
    highlight: CURSOR_HIGHLIGHT,
    eraser: CURSOR_ERASER,
    shape: "crosshair",
    text: "text",
    select: "default",
  };
  canvas.defaultCursor = cursors[tool] ?? "default";
  canvas.hoverCursor = isSelect ? "move" : cursors[tool];
}

// ─── Pen tool ─────────────────────────────────────────────────────────
function installPenHandlers(
  canvas: FabricCanvas,
  pageNum: number,
  colorRef: React.RefObject<string>,
  swRef: React.RefObject<number>,
  pushHistoryRef: React.RefObject<(n: number, j: string) => void>
): () => void {
  let drawing = false;
  let points: [number, number][] = [];
  let tempObj: FabricObject | null = null;
  let preJson = "";

  const onDown = (opt: any) => {
    drawing = true;
    preJson = serializeCanvas(canvas);
    const { x, y } = opt.absolutePointer;
    points = [[x, y]];
  };

  const onMove = (opt: any) => {
    if (!drawing) return;
    const { x, y } = opt.absolutePointer;
    points.push([x, y]);
    if (tempObj) canvas.remove(tempObj);
    tempObj = buildPenPath(points, swRef.current!, colorRef.current!, false);
    canvas.add(tempObj);
    canvas.renderAll();
  };

  const onUp = () => {
    if (!drawing) return;
    drawing = false;
    if (tempObj) {
      canvas.remove(tempObj);
      if (points.length > 1) {
        const final = buildPenPath(points, swRef.current!, colorRef.current!, true);
        canvas.add(final);
        canvas.renderAll();
        pushHistoryRef.current!(pageNum, preJson);
      }
    }
    points = [];
    tempObj = null;
  };

  canvas.on("mouse:down", onDown);
  canvas.on("mouse:move", onMove);
  canvas.on("mouse:up", onUp);

  return () => {
    canvas.off("mouse:down", onDown);
    canvas.off("mouse:move", onMove);
    canvas.off("mouse:up", onUp);
    if (tempObj) { canvas.remove(tempObj); canvas.renderAll(); }
  };
}

// ─── Highlight tool ───────────────────────────────────────────────────
function installHighlightHandlers(
  canvas: FabricCanvas,
  pageNum: number,
  colorRef: React.RefObject<string>,
  swRef: React.RefObject<number>,
  pushHistoryRef: React.RefObject<(n: number, j: string) => void>
): () => void {
  let drawing = false;
  let points: [number, number][] = [];
  let tempObj: FabricObject | null = null;
  let preJson = "";

  const onDown = (opt: any) => {
    drawing = true;
    preJson = serializeCanvas(canvas);
    const { x, y } = opt.absolutePointer;
    points = [[x, y]];
  };

  const onMove = (opt: any) => {
    if (!drawing) return;
    const { x, y } = opt.absolutePointer;
    points.push([x, y]);
    if (tempObj) canvas.remove(tempObj);
    tempObj = buildHighlightPath(points, swRef.current!, colorRef.current!, false);
    canvas.add(tempObj);
    canvas.renderAll();
  };

  const onUp = () => {
    if (!drawing) return;
    drawing = false;
    if (tempObj) {
      canvas.remove(tempObj);
      if (points.length > 1) {
        const final = buildHighlightPath(points, swRef.current!, colorRef.current!, true);
        canvas.add(final);
        canvas.renderAll();
        pushHistoryRef.current!(pageNum, preJson);
      }
    }
    points = [];
    tempObj = null;
  };

  canvas.on("mouse:down", onDown);
  canvas.on("mouse:move", onMove);
  canvas.on("mouse:up", onUp);

  return () => {
    canvas.off("mouse:down", onDown);
    canvas.off("mouse:move", onMove);
    canvas.off("mouse:up", onUp);
    if (tempObj) { canvas.remove(tempObj); canvas.renderAll(); }
  };
}

// ─── Eraser tool ──────────────────────────────────────────────────────
function installEraserHandlers(
  canvas: FabricCanvas,
  pageNum: number,
  pushHistoryRef: React.RefObject<(n: number, j: string) => void>
): () => void {
  let erasing = false;
  let preJson = "";

  const eraseAt = (opt: any) => {
    const { absolutePointer } = opt;
    const targets = canvas.getObjects().filter((o) =>
      o.containsPoint(absolutePointer)
    );
    if (targets.length) {
      targets.forEach((o) => canvas.remove(o));
      canvas.renderAll();
    }
  };

  const onDown = (opt: any) => {
    erasing = true;
    preJson = serializeCanvas(canvas);
    eraseAt(opt);
  };

  const onMove = (opt: any) => {
    if (!erasing) return;
    eraseAt(opt);
  };

  const onUp = () => {
    if (erasing) {
      pushHistoryRef.current!(pageNum, preJson);
      erasing = false;
    }
  };

  // Visual feedback — dim object under cursor
  const onOver = (opt: any) => {
    if (opt.target) {
      opt.target.set({ opacity: 0.35 });
      canvas.renderAll();
    }
  };
  const onOut = (opt: any) => {
    if (opt.target) {
      opt.target.set({ opacity: 1 });
      canvas.renderAll();
    }
  };

  canvas.on("mouse:down", onDown);
  canvas.on("mouse:move", onMove);
  canvas.on("mouse:up", onUp);
  canvas.on("mouse:over", onOver);
  canvas.on("mouse:out", onOut);

  return () => {
    canvas.off("mouse:down", onDown);
    canvas.off("mouse:move", onMove);
    canvas.off("mouse:up", onUp);
    canvas.off("mouse:over", onOver);
    canvas.off("mouse:out", onOut);
  };
}

// ─── Shape tool ───────────────────────────────────────────────────────
function installShapeHandlers(
  canvas: FabricCanvas,
  pageNum: number,
  colorRef: React.RefObject<string>,
  swRef: React.RefObject<number>,
  shapeTypeRef: React.RefObject<string>,
  pushHistoryRef: React.RefObject<(n: number, j: string) => void>
): () => void {
  let drawing = false;
  let start = { x: 0, y: 0 };
  let shiftHeld = false;
  let tempObj: FabricObject | null = null;
  let preJson = "";

  const onKeyDown = (e: KeyboardEvent) => { shiftHeld = e.shiftKey; };
  const onKeyUp = (e: KeyboardEvent) => { shiftHeld = e.shiftKey; };
  window.addEventListener("keydown", onKeyDown);
  window.addEventListener("keyup", onKeyUp);

  const onDown = (opt: any) => {
    // If clicking an existing object, don't start drawing
    if (opt.target) return;
    drawing = true;
    preJson = serializeCanvas(canvas);
    start = opt.absolutePointer;
  };

  const onMove = (opt: any) => {
    if (!drawing) return;
    const { x, y } = opt.absolutePointer;
    if (tempObj) canvas.remove(tempObj);
    tempObj = buildShape(
      start.x, start.y, x, y,
      shapeTypeRef.current as any,
      colorRef.current!,
      swRef.current!,
      shiftHeld,
      false
    );
    canvas.add(tempObj);
    canvas.renderAll();
  };

  const onUp = (opt: any) => {
    if (!drawing) return;
    drawing = false;
    if (tempObj) canvas.remove(tempObj);
    const { x, y } = opt.absolutePointer;
    const dx = Math.abs(x - start.x);
    const dy = Math.abs(y - start.y);
    if (dx > 3 || dy > 3) {
      const final = buildShape(
        start.x, start.y, x, y,
        shapeTypeRef.current as any,
        colorRef.current!,
        swRef.current!,
        shiftHeld,
        true
      );
      canvas.add(final);
      canvas.renderAll();
      pushHistoryRef.current!(pageNum, preJson);
    }
    tempObj = null;
  };

  canvas.on("mouse:down", onDown);
  canvas.on("mouse:move", onMove);
  canvas.on("mouse:up", onUp);

  return () => {
    canvas.off("mouse:down", onDown);
    canvas.off("mouse:move", onMove);
    canvas.off("mouse:up", onUp);
    window.removeEventListener("keydown", onKeyDown);
    window.removeEventListener("keyup", onKeyUp);
    if (tempObj) { canvas.remove(tempObj); canvas.renderAll(); }
  };
}

// ─── Text tool ────────────────────────────────────────────────────────
function installTextHandlers(
  canvas: FabricCanvas,
  pageNum: number,
  colorRef: React.RefObject<string>,
  fontSizeRef: React.RefObject<number>,
  textBgColorRef: React.RefObject<string>,
  pushHistoryRef: React.RefObject<(n: number, j: string) => void>
): () => void {
  const onDown = (opt: any) => {
    // If clicking an existing text → let fabric handle (enters edit mode)
    if (opt.target instanceof IText) return;

    const { x, y } = opt.absolutePointer;
    const preJson = serializeCanvas(canvas);

    const textObj = new IText("", {
      left: x,
      top: y,
      fontSize: fontSizeRef.current!,
      fill: colorRef.current!,
      textBackgroundColor: textBgColorRef.current! || "",
      fontFamily: "Inter, sans-serif",
      selectable: true,
      evented: true,
      hasControls: true,
    });

    canvas.add(textObj);
    canvas.setActiveObject(textObj);
    textObj.enterEditing();
    canvas.renderAll();

    // One-time listener: check if text is empty when editing exits
    const onExited = () => {
      canvas.off("text:editing:exited", onExited);
      if (!textObj.text || textObj.text.trim() === "") {
        canvas.remove(textObj);
        canvas.renderAll();
      } else {
        pushHistoryRef.current!(pageNum, preJson);
      }
    };
    canvas.on("text:editing:exited", onExited);
  };

  canvas.on("mouse:down", onDown);
  return () => {
    canvas.off("mouse:down", onDown);
  };
}

// ─── Select tool ─────────────────────────────────────────────────────
function installSelectHandlers(): () => void {
  // Select tool has no extra handlers — fabric's built-in selection handles everything
  return () => {};
}

// ═══════════════════════════════════════════════════════════════════════
// Main hook — installs the right handlers on every registered canvas
// whenever the active tool changes.
// ═══════════════════════════════════════════════════════════════════════
export function useToolHandlers() {
  const { canvases } = useAnnotationStore();
  const {
    activeTool,
    isPanning,
    color,
    strokeWidth,
    shapeType,
    textFontSize,
    textBgColor,
    pushHistory,
  } = useToolStore();

  // Use refs for frequently-changing values so handlers don't need reinstalling
  const colorRef = useRef(color);
  const swRef = useRef(strokeWidth);
  const shapeTypeRef = useRef(shapeType);
  const pushHistoryRef = useRef(pushHistory);
  const fontSizeRef = useRef(textFontSize);
  const textBgColorRef = useRef(textBgColor);

  useEffect(() => { colorRef.current = color; }, [color]);
  useEffect(() => { swRef.current = strokeWidth; }, [strokeWidth]);
  useEffect(() => { shapeTypeRef.current = shapeType; }, [shapeType]);
  useEffect(() => { pushHistoryRef.current = pushHistory; }, [pushHistory]);
  useEffect(() => { fontSizeRef.current = textFontSize; }, [textFontSize]);
  useEffect(() => { textBgColorRef.current = textBgColor; }, [textBgColor]);

  // Re-install handlers when tool or canvases change
  useEffect(() => {
    const cleanups: (() => void)[] = [];

    for (const [pageNum, canvas] of canvases) {
      // Configure canvas mode (selection, cursor, etc.)
      applyCanvasMode(canvas, activeTool, isPanning);

      if (isPanning) {
        cleanups.push(() => {});
        continue;
      }

      let cleanup: () => void;
      switch (activeTool) {
        case "pen":
          cleanup = installPenHandlers(canvas, pageNum, colorRef, swRef, pushHistoryRef);
          break;
        case "highlight":
          cleanup = installHighlightHandlers(canvas, pageNum, colorRef, swRef, pushHistoryRef);
          break;
        case "eraser":
          cleanup = installEraserHandlers(canvas, pageNum, pushHistoryRef);
          break;
        case "shape":
          cleanup = installShapeHandlers(canvas, pageNum, colorRef, swRef, shapeTypeRef, pushHistoryRef);
          break;
        case "text":
          cleanup = installTextHandlers(canvas, pageNum, colorRef, fontSizeRef, textBgColorRef, pushHistoryRef);
          break;
        case "select":
          cleanup = installSelectHandlers();
          break;
        default:
          cleanup = () => {};
      }
      cleanups.push(cleanup);
    }

    return () => {
      cleanups.forEach((fn) => fn());
    };
  }, [canvases, activeTool, isPanning]);
}
