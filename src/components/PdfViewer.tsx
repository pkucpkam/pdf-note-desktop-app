import React, { useEffect, useRef, useState, useCallback, useLayoutEffect } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { usePdfStore } from "../store/pdfStore";
import { useToolStore } from "../store/toolStore";
import PdfPage from "./PdfPage";

const PAGE_GAP = 16;
const PAD = 24;
const OVERSCAN = 2;
const MIN_SCALE = 0.25;
const MAX_SCALE = 5;

interface PdfViewerProps {
  /** Exposes scrollToPage() to the parent (sidebar) */
  scrollToPageRef?: React.MutableRefObject<((n: number) => void) | null>;
}

type Pt = { x: number; y: number };

/**
 * Virtualised page list + all navigation gestures.
 *
 * Gesture routing happens in the CAPTURE phase on the scroll container, i.e.
 * before fabric sees the event:
 *   - Hand tool / Space held / middle mouse → drag to pan (with inertia)
 *   - Touch (unless finger drawing is on) → 1 finger pans, 2 fingers pinch-zoom
 *   - Touches while the stylus is down (or just lifted) → ignored (palm rejection)
 *   - Everything else → falls through to the page canvas (writing)
 */
const PdfViewer: React.FC<PdfViewerProps> = ({ scrollToPageRef }) => {
  const scale = usePdfStore((s) => s.scale);
  const setScale = usePdfStore((s) => s.setScale);
  const setCurrentPage = usePdfStore((s) => s.setCurrentPage);
  const pdfDocument = usePdfStore((s) => s.pdfDocument);
  const pageSizes = usePdfStore((s) => s.pageSizes);
  const docVersion = usePdfStore((s) => s.docVersion);
  const filePath = usePdfStore((s) => s.filePath);
  const activeTool = useToolStore((s) => s.activeTool);
  const isPanning = useToolStore((s) => s.isPanning);

  const containerRef = useRef<HTMLDivElement>(null);
  const [containerWidth, setContainerWidth] = useState(0);
  const [dragging, setDragging] = useState(false);

  // ── Geometry helpers ─────────────────────────────────────────────────
  const pageStart = useCallback(
    (index: number, s: number) => {
      let y = PAD;
      for (let j = 0; j < index; j++) y += Math.floor(pageSizes[j].height * s) + PAGE_GAP;
      return y;
    },
    [pageSizes]
  );
  const maxPageWidth = pageSizes.reduce((m, p) => Math.max(m, p.width), 0);
  const totalHeight = pageSizes.length
    ? pageStart(pageSizes.length, scale) - PAGE_GAP + PAD
    : 0;

  // ── Container width (fit-to-width) ───────────────────────────────────
  useLayoutEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => setContainerWidth(entries[0].contentRect.width));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const fitScale = useCallback(
    () => (maxPageWidth && containerWidth ? Math.min(2, (containerWidth - PAD * 2) / maxPageWidth) : 1),
    [maxPageWidth, containerWidth]
  );

  // Fit to width once per opened file (not on every page insert / resize)
  const fittedFor = useRef<string | null>(null);
  useEffect(() => {
    if (!pageSizes.length || !containerWidth || fittedFor.current === filePath) return;
    fittedFor.current = filePath;
    setScale(fitScale());
  }, [pageSizes, containerWidth, filePath, fitScale, setScale]);

  // ── Zoom anchored at a screen point ──────────────────────────────────
  const pendingScroll = useRef<{ top: number; left: number } | null>(null);

  const zoomAt = useCallback(
    (factor: number, clientX?: number, clientY?: number) => {
      const el = containerRef.current;
      if (!el || !pageSizes.length) return;
      const old = usePdfStore.getState().scale;
      const next = Math.min(MAX_SCALE, Math.max(MIN_SCALE, old * factor));
      if (Math.abs(next - old) < 1e-4) return;

      const rect = el.getBoundingClientRect();
      const px = (clientX ?? rect.left + rect.width / 2) - rect.left;
      const py = (clientY ?? rect.top + rect.height / 2) - rect.top;
      const cur = pendingScroll.current ?? { top: el.scrollTop, left: el.scrollLeft };

      // Which page is under the anchor, and where inside it (in PDF units)?
      const contentY = cur.top + py;
      let i = 0;
      while (i < pageSizes.length - 1 && pageStart(i + 1, old) <= contentY) i++;
      const within = (contentY - pageStart(i, old)) / old;
      const top = pageStart(i, next) + within * next - py;
      const left = (cur.left + px - PAD) * (next / old) + PAD - px;

      pendingScroll.current = { top: Math.max(0, top), left: Math.max(0, left) };
      setScale(next);
    },
    [pageSizes, pageStart, setScale]
  );

  // ── Virtualizer ──────────────────────────────────────────────────────
  const rowVirtualizer = useVirtualizer({
    count: pageSizes.length,
    getScrollElement: () => containerRef.current,
    estimateSize: (index) => {
      const ps = pageSizes[index];
      return ps ? Math.floor(ps.height * scale) + PAGE_GAP : 800;
    },
    overscan: OVERSCAN,
    paddingStart: PAD,
    paddingEnd: PAD,
  });

  // Re-measure on zoom, then apply the anchored scroll in the same frame
  useLayoutEffect(() => {
    rowVirtualizer.measure();
    const el = containerRef.current;
    const p = pendingScroll.current;
    if (el && p) {
      el.scrollTop = p.top;
      el.scrollLeft = p.left;
    }
    pendingScroll.current = null;
  }, [scale, rowVirtualizer]);

  useEffect(() => {
    rowVirtualizer.measure();
  }, [docVersion, rowVirtualizer]);

  // ── Ctrl+wheel / touchpad pinch (needs a non-passive native listener) ─
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey) return;
      e.preventDefault(); // stop the WebView from zooming the whole UI
      const factor = Math.min(2, Math.max(0.5, Math.exp(-e.deltaY * 0.0015)));
      zoomAt(factor, e.clientX, e.clientY);
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [zoomAt]);

  // ── Keyboard zoom ────────────────────────────────────────────────────
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey)) return;
      const tag = (document.activeElement?.tagName ?? "").toLowerCase();
      if (tag === "input" || tag === "textarea") return;
      if (e.key === "=" || e.key === "+") { e.preventDefault(); zoomAt(1.15); }
      else if (e.key === "-") { e.preventDefault(); zoomAt(1 / 1.15); }
      else if (e.key === "0") { e.preventDefault(); setScale(fitScale()); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [zoomAt, setScale, fitScale]);

  // Toolbar zoom buttons dispatch this event
  useEffect(() => {
    const onZoom = (e: Event) => {
      const d = (e as CustomEvent<number | "fit">).detail;
      if (d === "fit") setScale(fitScale());
      else zoomAt(d);
    };
    window.addEventListener("pdfnote:zoom", onZoom);
    return () => window.removeEventListener("pdfnote:zoom", onZoom);
  }, [zoomAt, setScale, fitScale]);

  // ── Gestures: pan / touch / pinch / palm rejection ──────────────────
  const pan = useRef<{ id: number; last: Pt; v: Pt; t: number; inertia: boolean } | null>(null);
  const touches = useRef(new Map<number, Pt>());
  const pinch = useRef<{ dist: number; center: Pt } | null>(null);
  const penDown = useRef(false);
  const penUpAt = useRef(0);
  const inertiaRaf = useRef(0);

  const stopInertia = () => cancelAnimationFrame(inertiaRaf.current);

  const startInertia = (v: Pt) => {
    const el = containerRef.current;
    if (!el || Math.hypot(v.x, v.y) < 0.15) return;
    let vx = v.x, vy = v.y, last = performance.now();
    const step = (now: number) => {
      const dt = Math.min(32, now - last);
      last = now;
      el.scrollLeft -= vx * dt;
      el.scrollTop -= vy * dt;
      const decay = Math.pow(0.994, dt);
      vx *= decay;
      vy *= decay;
      if (Math.hypot(vx, vy) > 0.02) inertiaRaf.current = requestAnimationFrame(step);
    };
    inertiaRaf.current = requestAnimationFrame(step);
  };

  useEffect(() => {
    // Track the stylus globally (fabric captures it, so listen on window)
    const down = (e: PointerEvent) => { if (e.pointerType === "pen") penDown.current = true; };
    const up = (e: PointerEvent) => {
      if (e.pointerType === "pen") { penDown.current = false; penUpAt.current = performance.now(); }
    };
    window.addEventListener("pointerdown", down, true);
    window.addEventListener("pointerup", up, true);
    window.addEventListener("pointercancel", up, true);
    return () => {
      window.removeEventListener("pointerdown", down, true);
      window.removeEventListener("pointerup", up, true);
      window.removeEventListener("pointercancel", up, true);
      stopInertia();
    };
  }, []);

  const beginPan = (e: React.PointerEvent, inertia: boolean) => {
    stopInertia();
    pan.current = { id: e.pointerId, last: { x: e.clientX, y: e.clientY }, v: { x: 0, y: 0 }, t: performance.now(), inertia };
    setDragging(true);
  };

  const pinchState = () => {
    const [a, b] = [...touches.current.values()];
    return { dist: Math.hypot(a.x - b.x, a.y - b.y), center: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } };
  };

  const onPointerDownCapture = (e: React.PointerEvent) => {
    const el = containerRef.current;
    if (!el) return;
    const st = useToolStore.getState();
    const handTool = st.activeTool === "hand" || st.isPanning;

    if (e.pointerType === "touch") {
      if (st.fingerDrawing && !handTool && touches.current.size === 0) return; // finger writes
      e.stopPropagation();
      e.preventDefault();
      // Palm rejection: ignore touches while / right after the pen is writing
      if (penDown.current || performance.now() - penUpAt.current < 500) return;
      touches.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      el.setPointerCapture(e.pointerId);
      if (touches.current.size === 1) beginPan(e, true);
      else if (touches.current.size === 2) {
        pan.current = null;
        pinch.current = pinchState();
      }
      return;
    }

    // Mouse / stylus: the stylus writes unless the hand tool is active
    const wantsPan = e.pointerType === "pen" ? handTool : e.button === 1 || (e.button === 0 && handTool);
    if (!wantsPan) return;
    e.stopPropagation();
    e.preventDefault();
    el.setPointerCapture(e.pointerId);
    beginPan(e, true);
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const el = containerRef.current;
    if (!el) return;
    if (touches.current.has(e.pointerId)) touches.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (pinch.current && touches.current.size >= 2) {
      const now = pinchState();
      el.scrollLeft -= now.center.x - pinch.current.center.x;
      el.scrollTop -= now.center.y - pinch.current.center.y;
      if (pinch.current.dist > 0) zoomAt(now.dist / pinch.current.dist, now.center.x, now.center.y);
      pinch.current = now;
      return;
    }

    const p = pan.current;
    if (!p || p.id !== e.pointerId) return;
    const dx = e.clientX - p.last.x;
    const dy = e.clientY - p.last.y;
    el.scrollLeft -= dx;
    el.scrollTop -= dy;
    const now = performance.now();
    const dt = Math.max(1, now - p.t);
    p.v = { x: 0.7 * (dx / dt) + 0.3 * p.v.x, y: 0.7 * (dy / dt) + 0.3 * p.v.y };
    p.last = { x: e.clientX, y: e.clientY };
    p.t = now;
  };

  const onPointerEnd = (e: React.PointerEvent) => {
    touches.current.delete(e.pointerId);
    if (touches.current.size < 2) pinch.current = null;
    const p = pan.current;
    if (p && p.id === e.pointerId) {
      pan.current = null;
      setDragging(false);
      if (p.inertia && performance.now() - p.t < 80) startInertia(p.v);
    }
    // Lifting one finger of a pinch → continue panning with the other
    if (touches.current.size === 1 && !pan.current) {
      const [[id, pt]] = [...touches.current.entries()];
      pan.current = { id, last: pt, v: { x: 0, y: 0 }, t: performance.now(), inertia: true };
    }
  };

  // ── Current page tracking ────────────────────────────────────────────
  const visiblePages = useRef<Set<number>>(new Set());
  const handlePageVisibility = useCallback(
    (pageNumber: number, isVisible: boolean) => {
      if (isVisible) visiblePages.current.add(pageNumber);
      else visiblePages.current.delete(pageNumber);
      if (visiblePages.current.size > 0) setCurrentPage(Math.min(...visiblePages.current));
    },
    [setCurrentPage]
  );

  const scrollToPage = useCallback(
    (pageNumber: number) => rowVirtualizer.scrollToIndex(pageNumber - 1, { align: "start" }),
    [rowVirtualizer]
  );
  useEffect(() => {
    if (scrollToPageRef) scrollToPageRef.current = scrollToPage;
  }, [scrollToPage, scrollToPageRef]);

  const handMode = activeTool === "hand" || isPanning;
  const virtualItems = rowVirtualizer.getVirtualItems();
  const contentWidth = Math.ceil(maxPageWidth * scale) + PAD * 2;

  return (
    <div
      ref={containerRef}
      className={`flex-1 overflow-auto bg-surface-950 scrollbar-thin ${handMode ? "pan-mode" : ""} ${dragging ? "pan-dragging" : ""}`}
      style={{ touchAction: "none" }}
      onPointerDownCapture={onPointerDownCapture}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerEnd}
      onPointerCancel={onPointerEnd}
      onMouseDown={(e) => { if (e.button === 1) e.preventDefault(); /* no autoscroll */ }}
    >
      <div style={{ height: totalHeight, width: `max(100%, ${contentWidth}px)`, position: "relative" }}>
        <div
          style={{
            position: "absolute",
            top: 0,
            left: 0,
            width: "100%",
            transform: `translateY(${virtualItems[0]?.start ?? 0}px)`,
          }}
        >
          {pdfDocument &&
            virtualItems.map((virtualRow) => {
              const pageNumber = virtualRow.index + 1;
              const ps = pageSizes[virtualRow.index];
              if (!ps) return null;
              return (
                <div
                  key={virtualRow.key}
                  data-index={virtualRow.index}
                  ref={rowVirtualizer.measureElement}
                  style={{ paddingBottom: PAGE_GAP }}
                  className="flex justify-center"
                >
                  <PdfPage
                    key={`${docVersion}:${pageNumber}`}
                    pdfDocument={pdfDocument}
                    pageNumber={pageNumber}
                    scale={scale}
                    naturalWidth={ps.width}
                    naturalHeight={ps.height}
                    onVisibilityChange={handlePageVisibility}
                  />
                </div>
              );
            })}
        </div>
      </div>
    </div>
  );
};

export default PdfViewer;
