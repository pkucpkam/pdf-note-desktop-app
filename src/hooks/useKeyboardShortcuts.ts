import { useEffect, useCallback } from "react";
import { useToolStore } from "../store/toolStore";
import { useAnnotationStore } from "../store/annotationStore";
import { usePdfStore } from "../store/pdfStore";

/**
 * Global keyboard shortcut handler for the annotation tool system.
 * Registers a single `keydown`/`keyup` listener on `window`.
 *
 * Shortcuts:
 *   Q/W/E/R/T/V   — switch tool (R again → cycle shape sub-type)
 *   1-9            — set color from palette
 *   [              — decrease stroke width by 1
 *   ]              — increase stroke width by 1
 *   Space (hold)   — temporary pan mode
 *   Delete/Backspace — delete selected object(s) (Select tool)
 *   Ctrl+Z         — undo
 *   Ctrl+Shift+Z   — redo
 *   Ctrl+O         — open file (handled in App.tsx — not duplicated here)
 *   Ctrl+S         — save file
 */
export function useKeyboardShortcuts(onOpenFile?: () => void, onSaveFile?: () => void) {
  const {
    cycleTool,
    setColorByKey,
    adjustStrokeWidth,
    startPanning,
    stopPanning,
    activeTool,
    popUndo,
    popRedo,
    pushHistory,
    pushRedo,
  } = useToolStore();

  const { getCanvas } = useAnnotationStore();
  const { currentPage } = usePdfStore();

  // ── Undo ────────────────────────────────────────────────────────────
  const handleUndo = useCallback(async () => {
    const canvas = getCanvas(currentPage);
    if (!canvas) return;
    const beforeState = popUndo(currentPage);
    if (!beforeState) return;
    // Push current state to redo BEFORE overwriting it
    const currentState = JSON.stringify(canvas.toJSON());
    pushRedo(currentPage, currentState);
    await canvas.loadFromJSON(JSON.parse(beforeState));
    // Re-apply selection mode after load
    canvas.selection = activeTool === "select";
    canvas.forEachObject((o) => {
      o.selectable = activeTool === "select";
      o.evented = activeTool === "select" || activeTool === "eraser";
    });
    canvas.renderAll();
  }, [getCanvas, currentPage, popUndo, pushRedo, activeTool]);

  // ── Redo ────────────────────────────────────────────────────────────
  const handleRedo = useCallback(async () => {
    const canvas = getCanvas(currentPage);
    if (!canvas) return;
    const nextState = popRedo(currentPage);
    if (!nextState) return;
    // Push current state to undo before overwriting
    const currentState = JSON.stringify(canvas.toJSON());
    pushHistory(currentPage, currentState);
    await canvas.loadFromJSON(JSON.parse(nextState));
    canvas.selection = activeTool === "select";
    canvas.forEachObject((o) => {
      o.selectable = activeTool === "select";
      o.evented = activeTool === "select" || activeTool === "eraser";
    });
    canvas.renderAll();
  }, [getCanvas, currentPage, popRedo, pushHistory, activeTool]);

  // ── Delete selected objects ──────────────────────────────────────────
  const handleDelete = useCallback(() => {
    const canvas = getCanvas(currentPage);
    if (!canvas) return;
    const active = canvas.getActiveObjects();
    if (!active.length) return;
    const preJson = JSON.stringify(canvas.toJSON());
    active.forEach((o) => canvas.remove(o));
    canvas.discardActiveObject();
    canvas.renderAll();
    pushHistory(currentPage, preJson);
  }, [getCanvas, currentPage, pushHistory]);

  // ── keydown ─────────────────────────────────────────────────────────
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (document.activeElement?.tagName ?? "").toLowerCase();
      // Don't intercept when typing in an input or contenteditable
      if (tag === "input" || tag === "textarea" || (document.activeElement as HTMLElement)?.isContentEditable) return;

      // Space — start panning
      if (e.code === "Space" && !e.ctrlKey && !e.metaKey) {
        e.preventDefault();
        startPanning();
        return;
      }

      // Ctrl+Z — undo
      if (e.ctrlKey && !e.shiftKey && e.key === "z") {
        e.preventDefault();
        handleUndo();
        return;
      }

      // Ctrl+Shift+Z — redo
      if (e.ctrlKey && e.shiftKey && e.key === "z") {
        e.preventDefault();
        handleRedo();
        return;
      }

      // Ctrl+O — open file
      if (e.ctrlKey && e.key === "o") {
        e.preventDefault();
        onOpenFile?.();
        return;
      }

      // Ctrl+S — save file
      if (e.ctrlKey && e.key.toLowerCase() === "s") {
        e.preventDefault();
        onSaveFile?.();
        return;
      }

      // Don't handle other ctrl combos
      if (e.ctrlKey || e.metaKey || e.altKey) return;

      const key = e.key.toLowerCase();

      // Tool keys Q/W/E/R/T/V
      if ("qwertv".includes(key) && key.length === 1) {
        e.preventDefault();
        cycleTool(key);
        return;
      }

      // Color palette 1-9
      if (/^[1-9]$/.test(e.key)) {
        e.preventDefault();
        setColorByKey(e.key);
        return;
      }

      // Stroke width [ and ]
      if (e.key === "[") { e.preventDefault(); adjustStrokeWidth(-1); return; }
      if (e.key === "]") { e.preventDefault(); adjustStrokeWidth(1); return; }

      // Delete / Backspace — remove selected objects
      if (e.key === "Delete" || e.key === "Backspace") {
        e.preventDefault();
        handleDelete();
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === "Space") stopPanning();
    };

    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
    };
  }, [
    cycleTool,
    setColorByKey,
    adjustStrokeWidth,
    startPanning,
    stopPanning,
    handleUndo,
    handleRedo,
    handleDelete,
    onOpenFile,
    onSaveFile,
  ]);
}
