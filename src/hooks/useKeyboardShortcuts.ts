import { useEffect, useRef } from "react";
import { IText } from "fabric";
import { useToolStore } from "../store/toolStore";
import { useAnnotationStore, currentPageJson, serializeCanvas } from "../store/annotationStore";
import { useHistoryStore } from "../store/historyStore";

export async function undo(): Promise<void> {
  const h = useHistoryStore.getState();
  const entry = h.popUndo();
  if (!entry) return;
  h.pushRedo({ page: entry.page, json: currentPageJson(entry.page) });
  await useAnnotationStore.getState().restorePage(entry.page, entry.json);
}

export async function redo(): Promise<void> {
  const h = useHistoryStore.getState();
  const entry = h.popRedo();
  if (!entry) return;
  h.pushUndoKeepRedo({ page: entry.page, json: currentPageJson(entry.page) });
  await useAnnotationStore.getState().restorePage(entry.page, entry.json);
}

/** Delete the selected objects on whichever page has a selection */
export function deleteSelection(): boolean {
  const { canvases, recordAction } = useAnnotationStore.getState();
  for (const [page, canvas] of canvases) {
    const active = canvas.getActiveObjects();
    if (!active.length) continue;
    const a = canvas.getActiveObject();
    if (a instanceof IText && a.isEditing) return false;
    const before = serializeCanvas(canvas);
    canvas.discardActiveObject();
    canvas.remove(...active);
    canvas.requestRenderAll();
    recordAction(page, before);
    return true;
  }
  return false;
}

function isTypingTarget(): boolean {
  const el = document.activeElement as HTMLElement | null;
  if (!el) return false;
  const tag = el.tagName.toLowerCase();
  // fabric's hidden textarea while editing text counts as typing too
  return tag === "input" || tag === "textarea" || tag === "select" || el.isContentEditable;
}

export interface ShortcutActions {
  onOpenFile?: () => void;
  onSaveFile?: () => void;
  onSaveAs?: () => void;
  onNewNotebook?: () => void;
}

/**
 * Global keyboard shortcuts.
 *
 *   Q/W/E/R/T/V/H   pen / highlight / eraser / shape (R again cycles) / text / select / hand
 *   1-9             color
 *   [ ]             size of the active tool
 *   Space (hold)    temporary hand (pan)
 *   Delete/Backspace delete selection
 *   Esc             finish text editing / clear selection
 *   Ctrl+Z, Ctrl+Y / Ctrl+Shift+Z   undo / redo
 *   Ctrl+N, Ctrl+O, Ctrl+S, Ctrl+Shift+S
 */
export function useKeyboardShortcuts(actions: ShortcutActions) {
  const ref = useRef(actions);
  ref.current = actions;

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const key = e.key.toLowerCase();
      const ctrl = e.ctrlKey || e.metaKey;

      // File shortcuts work everywhere, even while typing
      if (ctrl && key === "s") {
        e.preventDefault();
        (e.shiftKey ? ref.current.onSaveAs : ref.current.onSaveFile)?.();
        return;
      }
      if (ctrl && key === "o") { e.preventDefault(); ref.current.onOpenFile?.(); return; }
      if (ctrl && key === "n") { e.preventDefault(); ref.current.onNewNotebook?.(); return; }

      if (key === "escape") {
        for (const c of useAnnotationStore.getState().canvases.values()) {
          const a = c.getActiveObject();
          if (a instanceof IText && a.isEditing) a.exitEditing();
          c.discardActiveObject();
          c.requestRenderAll();
        }
        (document.activeElement as HTMLElement | null)?.blur?.();
        return;
      }

      if (isTypingTarget()) return;
      const tools = useToolStore.getState();

      if (e.code === "Space" && !ctrl) {
        e.preventDefault();
        if (!e.repeat) tools.startPanning();
        return;
      }
      if (ctrl && key === "z") { e.preventDefault(); (e.shiftKey ? redo : undo)(); return; }
      if (ctrl && key === "y") { e.preventDefault(); redo(); return; }
      if (ctrl || e.altKey) return;

      if (key.length === 1 && "qwertvh".includes(key)) {
        e.preventDefault();
        tools.cycleTool(key);
        return;
      }
      if (/^[1-9]$/.test(e.key)) { e.preventDefault(); tools.setColorByKey(e.key); return; }
      if (e.key === "[") { e.preventDefault(); tools.adjustSize(-1); return; }
      if (e.key === "]") { e.preventDefault(); tools.adjustSize(1); return; }
      if (e.key === "Delete" || e.key === "Backspace") {
        if (deleteSelection()) e.preventDefault();
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === "Space") useToolStore.getState().stopPanning();
    };
    const onBlur = () => useToolStore.getState().stopPanning();

    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", onBlur);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", onBlur);
    };
  }, []);
}
