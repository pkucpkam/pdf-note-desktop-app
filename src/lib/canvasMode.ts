import { IText, type Canvas as FabricCanvas, type FabricObject } from "fabric";
import type { Tool } from "../store/toolStore";
import { CURSOR_PEN, CURSOR_HIGHLIGHT } from "./cursors";

/**
 * Interactivity rules, applied to every object on every canvas:
 *
 *  - select: everything can be picked, moved, resized.
 *  - text:   only text objects can be picked (to edit them); ink is inert.
 *  - pen / highlight / eraser / shape / hand: NOTHING can be picked.
 *
 * The last rule is the fix for "starting a new stroke inside the bounding box
 * of an old one drags the old one": with drawing tools, fabric is told to skip
 * target finding entirely (`skipTargetFind`), and objects are made inert, so a
 * mousedown always starts a fresh stroke.
 */
export function configureObject(obj: FabricObject, tool: Tool): void {
  const isText = obj instanceof IText;
  const interactive = tool === "select" || (tool === "text" && isText);
  obj.selectable = interactive;
  obj.evented = interactive;
  obj.hoverCursor = tool === "text" && isText ? "text" : "move";
  // Pen-written strokes should never show the rotate/scale handles by accident
  obj.hasControls = tool === "select";
}

export function applyCanvasMode(canvas: FabricCanvas, tool: Tool): void {
  const picksTargets = tool === "select" || tool === "text";
  canvas.selection = tool === "select";
  canvas.skipTargetFind = !picksTargets;
  // In select mode, pick strokes by their actual ink (with a little slack),
  // not their bounding box — clicking the empty inside of a big loop starts a
  // marquee instead of grabbing the loop.
  canvas.perPixelTargetFind = tool === "select";
  canvas.targetFindTolerance = 6;

  if (!picksTargets) {
    const active = canvas.getActiveObject();
    if (active instanceof IText && active.isEditing) active.exitEditing();
    canvas.discardActiveObject();
  }

  canvas.forEachObject((o) => configureObject(o, tool));

  const cursors: Record<Tool, string> = {
    pen: CURSOR_PEN,
    highlight: CURSOR_HIGHLIGHT,
    eraser: "none", // a circle preview is drawn on the canvas instead
    shape: "crosshair",
    text: "text",
    select: "default",
    hand: "grab",
  };
  canvas.defaultCursor = cursors[tool];
  canvas.hoverCursor = tool === "select" ? "move" : cursors[tool];
  canvas.freeDrawingCursor = cursors[tool];
  if (canvas.upperCanvasEl) canvas.upperCanvasEl.style.cursor = cursors[tool];
  canvas.requestRenderAll();
}
