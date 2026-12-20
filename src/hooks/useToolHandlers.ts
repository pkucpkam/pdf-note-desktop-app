import { useEffect } from "react";
import { useAnnotationStore } from "../store/annotationStore";
import { useToolStore } from "../store/toolStore";
import { applyCanvasMode } from "../lib/canvasMode";

/**
 * Keeps every mounted page canvas in the mode of the active tool
 * (what can be picked, cursors, selection box).
 *
 * Pointer handling itself is installed once per canvas in AnnotationCanvas
 * (see lib/canvasInteraction.ts) and reads the active tool at event time, so
 * nothing needs re-installing here.
 */
export function useToolHandlers() {
  const canvases = useAnnotationStore((s) => s.canvases);
  const activeTool = useToolStore((s) => s.activeTool);

  useEffect(() => {
    for (const canvas of canvases.values()) applyCanvasMode(canvas, activeTool);
  }, [canvases, activeTool]);
}
