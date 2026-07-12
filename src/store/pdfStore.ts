import { create } from "zustand";

// ─── Types ────────────────────────────────────────────────────────────
export interface PdfState {
  /** Absolute path of the currently open PDF file */
  filePath: string | null;
  /** Total number of pages in the PDF */
  totalPages: number;
  /** 1-based index of the page currently visible in the viewport */
  currentPage: number;
  /** Zoom scale factor (1.0 = 100%, fit-to-width is calculated dynamically) */
  scale: number;

  // ── Actions ──────────────────────────────────────────────────────────
  setFilePath: (path: string | null) => void;
  setTotalPages: (n: number) => void;
  setCurrentPage: (n: number) => void;
  setScale: (s: number) => void;
  /** Multiply current scale by a factor (used for zoom in/out) */
  zoomBy: (factor: number) => void;
}

// Min / max zoom bounds
const MIN_SCALE = 0.25;
const MAX_SCALE = 5.0;

export const usePdfStore = create<PdfState>((set) => ({
  filePath: null,
  totalPages: 0,
  currentPage: 1,
  scale: 1.0, // will be overridden to fit-width on first render

  setFilePath: (path) => set({ filePath: path, currentPage: 1, totalPages: 0 }),
  setTotalPages: (n) => set({ totalPages: n }),
  setCurrentPage: (n) => set({ currentPage: n }),
  setScale: (s) => set({ scale: Math.min(MAX_SCALE, Math.max(MIN_SCALE, s)) }),
  zoomBy: (factor) =>
    set((state) => ({
      scale: Math.min(MAX_SCALE, Math.max(MIN_SCALE, state.scale * factor)),
    })),
}));
