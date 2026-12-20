import { create } from "zustand";
import { readFile, writeFile } from "@tauri-apps/plugin-fs";
import { addOrUpdateRecentFile, updateLastPage } from "../lib/recentFiles";
import { pdfjsLib } from "../lib/pdfWorker";
import { lruPageCache } from "../lib/lruPageCache";
import { prepareForEditing, buildAnnotatedPdf } from "../lib/pdfDocumentIO";
import { useAnnotationStore } from "./annotationStore";
import type { PDFDocumentProxy } from "pdfjs-dist";

// ─── Types ────────────────────────────────────────────────────────────────────
export interface PageSize {
  width: number;
  height: number;
}

export type DocStatus = "idle" | "loading" | "ready" | "error";

export interface PdfState {
  filePath: string | null;
  status: DocStatus;
  error: string | null;
  totalPages: number;
  currentPage: number;
  scale: number;
  /** PDF bytes WITHOUT our baked annotation layer (what pdf.js renders) */
  baseBytes: Uint8Array | null;
  pdfDocument: PDFDocumentProxy | null;
  pageSizes: PageSize[];
  /** Bumped on every structural change (page insert/delete) → pages remount */
  docVersion: number;
  /** Unsaved changes */
  isDirty: boolean;
  isSaving: boolean;
  recentFileId: string | null;

  openFile: (path: string) => Promise<void>;
  closeFile: () => void;
  /** Swap in new base bytes after a structural edit (pages added/removed) */
  replaceBase: (bytes: Uint8Array, remap: (oldPage: number) => number | null) => Promise<void>;
  /** Write annotations into the PDF. Pass a path for "Save as". */
  save: (targetPath?: string) => Promise<void>;
  setCurrentPage: (n: number) => void;
  setScale: (s: number) => void;
  zoomBy: (factor: number) => void;
  setDirty: (v: boolean) => void;
}

const MIN_SCALE = 0.25;
const MAX_SCALE = 5.0;
const clampScale = (s: number) => Math.min(MAX_SCALE, Math.max(MIN_SCALE, s));

let _pageUpdateTimer: ReturnType<typeof setTimeout> | null = null;
function schedulePageUpdate(recentFileId: string, page: number) {
  if (_pageUpdateTimer) clearTimeout(_pageUpdateTimer);
  _pageUpdateTimer = setTimeout(() => {
    updateLastPage(recentFileId, page).catch((err) =>
      console.warn("[pdfStore] update_last_page failed:", err)
    );
  }, 1000);
}

/** Load bytes into pdf.js and measure every page (scale 1) */
async function loadPdfjs(bytes: Uint8Array) {
  // pdf.js transfers (detaches) the buffer it is given — always pass a copy.
  const task = pdfjsLib.getDocument({
    data: bytes.slice(),
    disableRange: true,
    disableStream: true,
  });
  const doc = await task.promise;
  loadingTasks.set(doc, task as unknown as { destroy: () => Promise<void> });
  const sizes = await Promise.all(
    Array.from({ length: doc.numPages }, async (_, i) => {
      const vp = (await doc.getPage(i + 1)).getViewport({ scale: 1 });
      return { width: vp.width, height: vp.height };
    })
  );
  return { doc, sizes };
}

/**
 * pdf.js 6 frees a document through its loading task (PDFDocumentProxy has
 * no destroy()). Remember each document's task so we can release its worker.
 * Never let cleanup throw: it runs right before opening the next file.
 */
const loadingTasks = new WeakMap<PDFDocumentProxy, { destroy: () => Promise<void> }>();

function destroyDoc(doc: PDFDocumentProxy | null | undefined) {
  if (!doc) return;
  try {
    const task = loadingTasks.get(doc);
    loadingTasks.delete(doc);
    task?.destroy().catch(() => {});
  } catch (err) {
    console.warn("[pdfStore] failed to free document", err);
  }
}

let openToken = 0;

export const usePdfStore = create<PdfState>((set, get) => ({
  filePath: null,
  status: "idle",
  error: null,
  totalPages: 0,
  currentPage: 1,
  scale: 1.0,
  baseBytes: null,
  pdfDocument: null,
  pageSizes: [],
  docVersion: 0,
  isDirty: false,
  isSaving: false,
  recentFileId: null,

  openFile: async (path) => {
    const token = ++openToken;
    destroyDoc(get().pdfDocument);
    lruPageCache.clear();
    set({
      filePath: path,
      status: "loading",
      error: null,
      currentPage: 1,
      totalPages: 0,
      pdfDocument: null,
      pageSizes: [],
      baseBytes: null,
      isDirty: false,
      recentFileId: null,
    });
    useAnnotationStore.getState().resetForDocument(new Map());

    addOrUpdateRecentFile(path)
      .then((rf) => token === openToken && set({ recentFileId: rf.id }))
      .catch((err) => console.warn("[pdfStore] addOrUpdateRecentFile failed:", err));

    try {
      const raw = await readFile(path);
      const { base, pages } = await prepareForEditing(raw);
      const { doc, sizes } = await loadPdfjs(base);
      if (token !== openToken) { destroyDoc(doc); return; }
      useAnnotationStore.getState().resetForDocument(pages);
      set((s) => ({
        baseBytes: base,
        pdfDocument: doc,
        pageSizes: sizes,
        totalPages: doc.numPages,
        status: "ready",
        docVersion: s.docVersion + 1,
      }));
    } catch (err) {
      if (token !== openToken) return;
      console.error("[pdfStore] failed to open", err);
      set({ status: "error", error: String(err) });
    }
  },

  closeFile: () => {
    openToken++;
    destroyDoc(get().pdfDocument);
    lruPageCache.clear();
    useAnnotationStore.getState().resetForDocument(new Map());
    set({
      filePath: null,
      status: "idle",
      error: null,
      pdfDocument: null,
      baseBytes: null,
      pageSizes: [],
      totalPages: 0,
      isDirty: false,
    });
  },

  replaceBase: async (bytes, remap) => {
    const old = get().pdfDocument;
    const { doc, sizes } = await loadPdfjs(bytes);
    lruPageCache.clear();
    // Renumber annotations in the same tick as the document swap
    useAnnotationStore.getState().remapPages(remap);
    set((s) => ({
      baseBytes: bytes,
      pdfDocument: doc,
      pageSizes: sizes,
      totalPages: doc.numPages,
      currentPage: Math.min(s.currentPage, doc.numPages),
      docVersion: s.docVersion + 1,
      isDirty: true,
    }));
    // Let the old pages unmount before freeing the old document
    setTimeout(() => destroyDoc(old), 1000);
  },

  save: async (targetPath) => {
    const { filePath, baseBytes, pdfDocument, isSaving } = get();
    const path = targetPath ?? filePath;
    if (!path || !baseBytes || !pdfDocument || isSaving) return;
    set({ isSaving: true });
    try {
      const ann = useAnnotationStore.getState();
      ann.flushAll();
      const bytes = await buildAnnotatedPdf(baseBytes, useAnnotationStore.getState().cache, pdfDocument);
      await writeFile(path, bytes);
      set({ isDirty: false });
      if (targetPath && targetPath !== filePath) {
        set({ filePath: targetPath });
        addOrUpdateRecentFile(targetPath)
          .then((rf) => set({ recentFileId: rf.id }))
          .catch(() => {});
      }
    } finally {
      set({ isSaving: false });
    }
  },

  setCurrentPage: (n) => {
    if (n === get().currentPage) return;
    set({ currentPage: n });
    const { recentFileId } = get();
    if (recentFileId) schedulePageUpdate(recentFileId, n);
  },
  setScale: (s) => set({ scale: clampScale(s) }),
  zoomBy: (factor) => set((st) => ({ scale: clampScale(st.scale * factor) })),
  setDirty: (v) => {
    if (get().isDirty !== v) set({ isDirty: v });
  },
}));
