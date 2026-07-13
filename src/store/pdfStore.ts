import { create } from "zustand";
import { getOrCreateFileId } from "../lib/db";
import { addOrUpdateRecentFile, updateLastPage } from "../lib/recentFiles";
import type { PDFDocumentProxy } from "pdfjs-dist";

// ─── Types ────────────────────────────────────────────────────────────────────
export interface PageSize {
  width: number;
  height: number;
}

export interface PdfState {
  /** Absolute path of the currently open PDF file */
  filePath: string | null;
  /** Database ID of the file for annotations */
  fileId: number | null;
  /** Total number of pages in the PDF */
  totalPages: number;
  /** 1-based index of the page currently visible in the viewport */
  currentPage: number;
  /** Zoom scale factor (1.0 = 100%, fit-to-width is calculated dynamically) */
  scale: number;

  /**
   * Shared PDFDocumentProxy — loaded once, used by both PdfViewer and Sidebar.
   * Avoids reading the file twice over Tauri IPC.
   */
  pdfDocument: PDFDocumentProxy | null;

  /**
   * Pre-calculated natural (scale=1.0) page dimensions for all pages.
   * Available immediately after document load, before any rendering.
   * Used to set correct placeholder heights in the virtual list (no layout shift).
   */
  pageSizes: PageSize[];

  /**
   * Recent-file ID (SHA-256 hash of the canonicalized path) for the current file.
   * Set by `setFilePath` via `addOrUpdateRecentFile`. Used to debounce
   * `update_last_page` calls on page navigation.
   */
  recentFileId: string | null;

  // ── Actions ──────────────────────────────────────────────────────────
  setFilePath: (path: string | null) => void;
  setTotalPages: (n: number) => void;
  setCurrentPage: (n: number) => void;
  setScale: (s: number) => void;
  /** Multiply current scale by a factor (used for zoom in/out) */
  zoomBy: (factor: number) => void;
  /** Store the loaded PDFDocumentProxy so both viewer and sidebar can share it */
  setPdfDocument: (doc: PDFDocumentProxy | null) => void;
  /** Store pre-calculated page sizes */
  setPageSizes: (sizes: PageSize[]) => void;
  /** Set the recent-file ID after addOrUpdateRecentFile resolves */
  setRecentFileId: (id: string | null) => void;
}

// Min / max zoom bounds
const MIN_SCALE = 0.25;
const MAX_SCALE = 5.0;

// ─── Debounce timer for update_last_page ─────────────────────────────────────
let _pageUpdateTimer: ReturnType<typeof setTimeout> | null = null;

function schedulePageUpdate(recentFileId: string, page: number) {
  if (_pageUpdateTimer) clearTimeout(_pageUpdateTimer);
  _pageUpdateTimer = setTimeout(async () => {
    try {
      await updateLastPage(recentFileId, page);
    } catch (err) {
      console.warn("[pdfStore] update_last_page failed:", err);
    }
  }, 1000); // 1-second debounce
}

// ─── Store ────────────────────────────────────────────────────────────────────

export const usePdfStore = create<PdfState>((set, get) => ({
  filePath: null,
  fileId: null,
  totalPages: 0,
  currentPage: 1,
  scale: 1.0, // will be overridden to fit-width on first render
  pdfDocument: null,
  pageSizes: [],
  recentFileId: null,

  setFilePath: (path) => {
    // Clear old document when opening a new file
    set({
      filePath: path,
      currentPage: 1,
      totalPages: 0,
      fileId: null,
      pdfDocument: null,
      pageSizes: [],
      recentFileId: null,
    });
    if (path) {
      getOrCreateFileId(path)
        .then((id) => set({ fileId: id }))
        .catch(console.error);
      // Register/update in recent_files immediately on open
      addOrUpdateRecentFile(path)
        .then((rf) => set({ recentFileId: rf.id }))
        .catch((err) =>
          console.warn("[pdfStore] addOrUpdateRecentFile failed:", err)
        );
    }
  },
  setTotalPages: (n) => set({ totalPages: n }),
  setCurrentPage: (n) => {
    set({ currentPage: n });
    // Debounced write to recent_files.last_page
    const { recentFileId } = get();
    if (recentFileId) {
      schedulePageUpdate(recentFileId, n);
    }
  },
  setScale: (s) => set({ scale: Math.min(MAX_SCALE, Math.max(MIN_SCALE, s)) }),
  zoomBy: (factor) =>
    set((state) => ({
      scale: Math.min(MAX_SCALE, Math.max(MIN_SCALE, state.scale * factor)),
    })),
  setPdfDocument: (doc) => set({ pdfDocument: doc }),
  setPageSizes: (sizes) => set({ pageSizes: sizes }),
  setRecentFileId: (id) => set({ recentFileId: id }),
}));
