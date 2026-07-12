import { create } from "zustand";
import type { Canvas as FabricCanvas } from "fabric";

// ─── Types ────────────────────────────────────────────────────────────
interface AnnotationStore {
  /**
   * Registry of fabric.Canvas instances, keyed by 1-based page number.
   * Step 4 (tool system) will use this to draw on the correct page.
   */
  canvases: Map<number, FabricCanvas>;

  /** Register a fabric.Canvas for a given page */
  registerCanvas: (pageNumber: number, canvas: FabricCanvas) => void;

  /** Unregister and dispose the fabric.Canvas for a given page */
  unregisterCanvas: (pageNumber: number) => void;

  /** Get the fabric.Canvas for a specific page (returns undefined if not mounted) */
  getCanvas: (pageNumber: number) => FabricCanvas | undefined;
}

export const useAnnotationStore = create<AnnotationStore>((set, get) => ({
  canvases: new Map(),

  registerCanvas: (pageNumber, canvas) =>
    set((state) => {
      const next = new Map(state.canvases);
      next.set(pageNumber, canvas);
      return { canvases: next };
    }),

  unregisterCanvas: (pageNumber) =>
    set((state) => {
      const next = new Map(state.canvases);
      // Dispose the fabric canvas to free WebGL/canvas resources
      const existing = next.get(pageNumber);
      if (existing) {
        try { existing.dispose(); } catch { /* ignore */ }
      }
      next.delete(pageNumber);
      return { canvases: next };
    }),

  getCanvas: (pageNumber) => get().canvases.get(pageNumber),
}));
