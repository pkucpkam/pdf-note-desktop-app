import { create } from "zustand";
import type { Canvas as FabricCanvas } from "fabric";
import { saveAnnotation } from "../lib/db";

// ─── Types ────────────────────────────────────────────────────────────
interface AnnotationStore {
  /**
   * Registry of fabric.Canvas instances, keyed by 1-based page number.
   * Only contains canvases for pages currently in the virtual viewport.
   */
  canvases: Map<number, FabricCanvas>;

  /**
   * In-memory JSON cache keyed by 1-based page number.
   * When a page scrolls out of the virtual viewport and its AnnotationCanvas
   * unmounts, we serialize the fabric canvas to JSON here before disposing.
   * When the page scrolls back in, the new AnnotationCanvas reads from this
   * cache to restore all strokes — no DB round-trip needed.
   */
  annotationJsonCache: Map<number, string>;

  /** Register a fabric.Canvas for a given page */
  registerCanvas: (pageNumber: number, canvas: FabricCanvas) => void;

  /** Unregister and dispose the fabric.Canvas for a given page */
  unregisterCanvas: (pageNumber: number) => void;

  /** Get the fabric.Canvas for a specific page (returns undefined if not mounted) */
  getCanvas: (pageNumber: number) => FabricCanvas | undefined;

  /** Get cached annotation JSON for a page (if any) */
  getAnnotationJson: (pageNumber: number) => string | undefined;

  /** Manually update the annotation JSON cache for a page */
  setAnnotationJson: (pageNumber: number, json: string) => void;

  /** Trigger a debounced save for a specific page */
  triggerSave: (fileId: number, pageNumber: number, canvasJson: string) => void;
}

// Module-level timeout registry for debouncing per page
const saveTimeouts = new Map<number, number>();

export const useAnnotationStore = create<AnnotationStore>((set, get) => ({
  canvases: new Map(),
  annotationJsonCache: new Map(),

  registerCanvas: (pageNumber, canvas) =>
    set((state) => {
      const next = new Map(state.canvases);
      next.set(pageNumber, canvas);
      return { canvases: next };
    }),

  unregisterCanvas: (pageNumber) =>
    set((state) => {
      const next = new Map(state.canvases);
      const existing = next.get(pageNumber);

      // Serialize annotations to in-memory cache before disposing the canvas.
      // This ensures strokes survive the page being unmounted by the virtual list.
      if (existing) {
        try {
          const json = JSON.stringify(existing.toJSON());
          const cacheNext = new Map(state.annotationJsonCache);
          cacheNext.set(pageNumber, json);
          try { existing.dispose(); } catch { /* ignore */ }
          next.delete(pageNumber);
          return { canvases: next, annotationJsonCache: cacheNext };
        } catch {
          try { existing.dispose(); } catch { /* ignore */ }
        }
      }
      next.delete(pageNumber);
      return { canvases: next };
    }),

  getCanvas: (pageNumber) => get().canvases.get(pageNumber),

  getAnnotationJson: (pageNumber) => get().annotationJsonCache.get(pageNumber),

  setAnnotationJson: (pageNumber, json) =>
    set((state) => {
      const next = new Map(state.annotationJsonCache);
      next.set(pageNumber, json);
      return { annotationJsonCache: next };
    }),

  triggerSave: (fileId, pageNumber, canvasJson) => {
    if (saveTimeouts.has(pageNumber)) {
      clearTimeout(saveTimeouts.get(pageNumber)!);
    }

    const timeoutId = window.setTimeout(() => {
      saveAnnotation(fileId, pageNumber, canvasJson).catch((err) => {
        console.error(`Failed to save annotation for page ${pageNumber}:`, err);
      });
      saveTimeouts.delete(pageNumber);
    }, 1000);

    saveTimeouts.set(pageNumber, timeoutId);
  },
}));
