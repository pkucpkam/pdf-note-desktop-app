import { create } from "zustand";
import { Path, Rect, Ellipse, Line, version as fabricVersion } from "fabric";
import type { Canvas as FabricCanvas, FabricObject } from "fabric";
import { useHistoryStore } from "./historyStore";
import { usePdfStore } from "./pdfStore";
import { applyCanvasMode } from "../lib/canvasMode";
import { useToolStore } from "./toolStore";

/**
 * Annotation state for the open document.
 *
 *  - `canvases`: live fabric canvases, only for pages mounted by the virtual list.
 *  - `cache`:    fabric JSON for every page that has ever had annotations. This
 *                is the source of truth for unmounted pages and is what gets
 *                written into the PDF on save.
 *
 * `version` is bumped whenever page numbering changes (insert/delete page) or a
 * new document is opened. A canvas remembers the version it was mounted under;
 * when an *old-version* canvas unmounts it must NOT write its JSON back into
 * the cache, because its page number no longer means the same page.
 */
interface AnnotationStore {
  canvases: Map<number, FabricCanvas>;
  cache: Map<number, string>;
  version: number;

  registerCanvas: (pageNumber: number, canvas: FabricCanvas) => void;
  unregisterCanvas: (pageNumber: number, canvas: FabricCanvas) => void;
  getCanvas: (pageNumber: number) => FabricCanvas | undefined;
  getPageJson: (pageNumber: number) => string | undefined;

  /** Serialize every mounted canvas into the cache */
  flushAll: () => void;
  /** Replace all annotation state (new document opened) */
  resetForDocument: (pages: Map<number, string>) => void;
  /**
   * Renumber pages after a structural change. `map(oldPage)` returns the new
   * page number, or null if the page was deleted.
   */
  remapPages: (map: (oldPage: number) => number | null) => void;

  /** Record a user action on a page: pushes the "before" snapshot to undo history */
  recordAction: (pageNumber: number, beforeJson: string) => void;
  /** Replace a page's annotations (undo/redo), mounted or not */
  restorePage: (pageNumber: number, json: string) => Promise<void>;
}

const canvasVersion = new WeakMap<FabricCanvas, number>();

/**
 * Per-object JSON cache. A page snapshot is taken before every stroke (for
 * undo), and re-stringifying hundreds of ink paths each time made every
 * pen-up hitch — worst when writing many short strokes. Ink/shape objects are
 * immutable except for their transform & paint, so their JSON is reused until
 * that signature changes. Text is always serialized fresh.
 */
const objJson = new WeakMap<FabricObject, { sig: string; json: string }>();

function objSignature(o: FabricObject): string {
  return [
    o.left, o.top, o.width, o.height, o.scaleX, o.scaleY, o.angle, o.skewX, o.skewY,
    o.flipX, o.flipY, o.originX, o.originY, o.opacity, o.visible,
    o.fill, o.stroke, o.strokeWidth,
  ].join("|");
}

function serializeObject(o: FabricObject): string {
  const cacheable =
    (o instanceof Path || o instanceof Rect || o instanceof Ellipse || o instanceof Line) &&
    !o.clipPath && typeof o.fill !== "object" && typeof o.stroke !== "object";
  if (!cacheable) return JSON.stringify(o.toObject());
  const sig = objSignature(o);
  const hit = objJson.get(o);
  if (hit && hit.sig === sig) return hit.json;
  const json = JSON.stringify(o.toObject());
  objJson.set(o, { sig, json });
  return json;
}

export function serializeCanvas(canvas: FabricCanvas): string {
  const objects = canvas.getObjects().filter((o) => !o.excludeFromExport);
  return `{"version":${JSON.stringify(fabricVersion)},"objects":[${objects.map(serializeObject).join(",")}]}`;
}

const EMPTY_PAGE = JSON.stringify({ version: "6", objects: [] });

export const useAnnotationStore = create<AnnotationStore>((set, get) => ({
  canvases: new Map(),
  cache: new Map(),
  version: 0,

  registerCanvas: (pageNumber, canvas) => {
    canvasVersion.set(canvas, get().version);
    set((s) => {
      const next = new Map(s.canvases);
      next.set(pageNumber, canvas);
      return { canvases: next };
    });
  },

  unregisterCanvas: (pageNumber, canvas) => {
    const s = get();
    const sameVersion = canvasVersion.get(canvas) === s.version;
    let cache = s.cache;
    if (sameVersion) {
      try {
        cache = new Map(cache);
        cache.set(pageNumber, serializeCanvas(canvas));
      } catch (err) {
        console.error(`[annotations] failed to serialize page ${pageNumber}`, err);
      }
    }
    const canvases = new Map(s.canvases);
    // Only drop the registry entry if it still points at THIS canvas — a newer
    // canvas for the same page number may already have registered.
    if (canvases.get(pageNumber) === canvas) canvases.delete(pageNumber);
    try { canvas.dispose(); } catch { /* ignore */ }
    set({ canvases, cache });
  },

  getCanvas: (pageNumber) => get().canvases.get(pageNumber),

  getPageJson: (pageNumber) => get().cache.get(pageNumber),

  flushAll: () => {
    const { canvases, cache, version } = get();
    const next = new Map(cache);
    for (const [page, canvas] of canvases) {
      if (canvasVersion.get(canvas) !== version) continue;
      next.set(page, serializeCanvas(canvas));
    }
    set({ cache: next });
  },

  resetForDocument: (pages) => {
    useHistoryStore.getState().clear();
    set((s) => ({ cache: new Map(pages), version: s.version + 1 }));
  },

  remapPages: (map) => {
    get().flushAll();
    const next = new Map<number, string>();
    for (const [page, json] of get().cache) {
      const np = map(page);
      if (np !== null) next.set(np, json);
    }
    // Undo snapshots refer to old page numbers — drop them.
    useHistoryStore.getState().clear();
    set((s) => ({ cache: next, version: s.version + 1 }));
  },

  recordAction: (pageNumber, beforeJson) => {
    useHistoryStore.getState().push({ page: pageNumber, json: beforeJson });
    usePdfStore.getState().setDirty(true);
  },

  restorePage: async (pageNumber, json) => {
    const canvas = get().canvases.get(pageNumber);
    if (canvas) {
      const zoom = canvas.getZoom();
      await canvas.loadFromJSON(JSON.parse(json || EMPTY_PAGE));
      canvas.setZoom(zoom);
      applyCanvasMode(canvas, useToolStore.getState().activeTool);
      canvas.requestRenderAll();
    } else {
      set((s) => {
        const cache = new Map(s.cache);
        cache.set(pageNumber, json);
        return { cache };
      });
    }
    usePdfStore.getState().setDirty(true);
  },
}));

/** Current JSON of a page, whether mounted or cached */
export function currentPageJson(pageNumber: number): string {
  const { canvases, cache } = useAnnotationStore.getState();
  const canvas = canvases.get(pageNumber);
  if (canvas) return serializeCanvas(canvas);
  return cache.get(pageNumber) ?? EMPTY_PAGE;
}
