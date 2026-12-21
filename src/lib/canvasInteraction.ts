import { IText, Point, util, type Canvas as FabricCanvas, type FabricObject } from "fabric";
import { useToolStore, type Tool, type ShapeType } from "../store/toolStore";
import { useAnnotationStore, serializeCanvas } from "../store/annotationStore";
import { usePdfStore } from "../store/pdfStore";
import { configureObject } from "./canvasMode";
import { textStyleToFabric, fabricToTextStyle } from "./textStyle";
import {
  buildPenPath,
  buildHighlightPath,
  buildShape,
  penStroke,
  traceStroke,
  highlightPathData,
  HIGHLIGHT_OPACITY,
} from "../utils/drawingUtils";

/**
 * Pointer input for one page canvas.
 *
 * Installed ONCE per fabric canvas (on mount). Every event reads the current
 * tool from the store, so switching tools never re-installs listeners.
 *
 * Input-device rules ("hand vs. write"):
 *   - pen (stylus): always writes; real pressure drives stroke width.
 *     Holding the stylus' eraser end / eraser button erases.
 *   - mouse: writes with the left button only (middle button pans — handled
 *     by the viewer).
 *   - touch: ignored here unless "finger drawing" is on. By default the viewer
 *     intercepts touches before they reach the canvas and turns them into
 *     scrolling / pinch-zoom, so a resting palm never leaves marks.
 *
 * Live previews are painted on our own "ink" canvas layered above fabric's,
 * created with `desynchronized: true` so strokes reach the screen without
 * waiting for the compositor (lower latency — the ink stays under the tip).
 * The final object is added once on pointer-up; the preview is only cleared
 * after fabric has painted it, so there is no flash between the two.
 */

type Pt = { x: number; y: number };

type Session =
  | { kind: "pen"; id: number; points: number[][]; simulate: boolean }
  | { kind: "highlight"; id: number; points: number[][] }
  | { kind: "eraser"; id: number; last: Pt; before: string; changed: boolean }
  | { kind: "shape"; id: number; start: Pt; end: Pt; shift: boolean };

// ─── Eraser hit testing (pixel-accurate, independent of bounding boxes) ───
const scratch = document.createElement("canvas");
const scratchCtx = scratch.getContext("2d", { willReadFrequently: true })!;

function hitTest(obj: FabricObject, x: number, y: number, r: number): boolean {
  const b = obj.getBoundingRect();
  if (x + r < b.left || x - r > b.left + b.width || y + r < b.top || y - r > b.top + b.height) {
    return false;
  }
  const k = 2; // supersample so hairlines still register
  const size = Math.ceil(2 * r * k) + 2;
  scratch.width = size;
  scratch.height = size;
  scratchCtx.setTransform(k, 0, 0, k, (r - x) * k + 1, (r - y) * k + 1);
  obj.render(scratchCtx);
  const data = scratchCtx.getImageData(0, 0, size, size).data;
  const c = size / 2;
  const rr = r * k * (r * k);
  for (let py = 0; py < size; py++) {
    const dy = py + 0.5 - c;
    for (let px = 0; px < size; px++) {
      const dx = px + 0.5 - c;
      if (dx * dx + dy * dy <= rr && data[(py * size + px) * 4 + 3] > 8) return true;
    }
  }
  return false;
}

export function attachInteraction(canvas: FabricCanvas, pageNumber: number): () => void {
  let session: Session | null = null;
  let suppressTextCreate = false;
  let transformBefore: string | null = null;

  const tools = () => useToolStore.getState();
  const record = (before: string) =>
    useAnnotationStore.getState().recordAction(pageNumber, before);

  // ── Coordinates ──────────────────────────────────────────────────────
  // fabric caches the scene point per event, which is useless for coalesced
  // stylus samples — compute it ourselves (handles CSS zoom transforms too).
  // The page can't move under the pen mid-stroke, so the rect is measured
  // once per stroke instead of on every move.
  let strokeRect: DOMRect | null = null;
  const toScene = (evs: PointerEvent[]): Pt[] => {
    const el = canvas.upperCanvasEl;
    const rect = strokeRect ?? el.getBoundingClientRect();
    const sx = canvas.width / (rect.width || 1);
    const sy = canvas.height / (rect.height || 1);
    const inv = util.invertTransform(canvas.viewportTransform);
    return evs.map((ev) => {
      const p = new Point((ev.clientX - rect.left) * sx, (ev.clientY - rect.top) * sy).transform(inv);
      return { x: p.x, y: p.y };
    });
  };

  const samples = (e: PointerEvent): PointerEvent[] => {
    const co = typeof e.getCoalescedEvents === "function" ? e.getCoalescedEvents() : [];
    return co.length ? co : [e];
  };

  // ── Delegated ink trail (Windows / WebView2) ─────────────────────────
  // What makes native note apps feel glued to the pen: the OS compositor
  // draws a short ink segment from the last point we rendered to where the
  // pen is *right now*, at display refresh rate, bypassing our frame. In
  // WebView2 (Chromium) this is exposed as `navigator.ink`. Feature-detected:
  // where it's missing we fall back to OS-predicted points.
  type InkPresenter = {
    updateInkTrailStartPoint: (e: PointerEvent, style: { color: string; diameter: number }) => void;
  };
  let presenter: InkPresenter | null = null;
  const inkApi = (navigator as unknown as {
    ink?: { requestPresenter: (o: { presentationArea: Element }) => Promise<InkPresenter> };
  }).ink;
  inkApi
    ?.requestPresenter({ presentationArea: canvas.upperCanvasEl })
    .then((p) => { presenter = p; })
    .catch(() => { presenter = null; });

  /** Hand the OS the stroke's current tip so it can extend it until our next frame */
  const extendInkTrail = (e: PointerEvent, color: string, strokeWidth: number, simulate: boolean, pressure: number) => {
    if (!presenter || !e.isTrusted) return;
    const rect = strokeRect ?? canvas.upperCanvasEl.getBoundingClientRect();
    const cssScale = rect.width / (canvas.width || 1);
    // Mirrors perfect-freehand's width at this pressure (see penStroke)
    const thinning = simulate ? 0.45 : 0.6;
    const size = strokeWidth * 2.2 * (1 - thinning * (1 - 2 * pressure));
    const diameter = Math.max(1, size * (canvas.getZoom() || 1) * cssScale);
    try {
      presenter.updateInkTrailStartPoint(e, { color, diameter });
    } catch {
      presenter = null; // e.g. a color the API rejects — stop trying
    }
  };

  /** OS-predicted next samples: drawn in the preview only, to hide latency */
  const predicted = (e: PointerEvent): PointerEvent[] => {
    const pr = typeof e.getPredictedEvents === "function" ? e.getPredictedEvents() : [];
    return pr.slice(0, 2);
  };

  const pressureOf = (ev: PointerEvent) =>
    ev.pointerType === "pen" ? Math.max(0.05, ev.pressure || 0.5) : 0.5;

  const isPointer = (e: Event): e is PointerEvent => typeof PointerEvent !== "undefined" && e instanceof PointerEvent;

  const accepts = (e: Event): boolean => {
    if (!isPointer(e)) return true;
    if (e.pointerType === "touch" && !tools().fingerDrawing) return false;
    if (e.pointerType === "mouse" && e.button !== 0) return false;
    return true;
  };

  /** Stylus eraser end (button 5 / buttons bit 32) temporarily acts as eraser */
  const effectiveTool = (e: Event): Tool => {
    const t = tools().activeTool;
    if (isPointer(e) && e.pointerType === "pen" && (e.buttons & 32 || e.button === 5)) {
      if (t !== "select" && t !== "text" && t !== "hand") return "eraser";
    }
    return t;
  };

  // ── Ink layer (live previews) ────────────────────────────────────────
  const ink = document.createElement("canvas");
  ink.style.cssText = "position:absolute;left:0;top:0;pointer-events:none;";
  canvas.wrapperEl.appendChild(ink);
  const inkCtx =
    (ink.getContext("2d", { desynchronized: true }) as CanvasRenderingContext2D | null) ??
    ink.getContext("2d")!;

  const syncInk = () => {
    const r = canvas.getRetinaScaling();
    const w = Math.round(canvas.width * r);
    const h = Math.round(canvas.height * r);
    if (ink.width !== w || ink.height !== h) {
      ink.width = w;
      ink.height = h;
      ink.style.width = `${canvas.width}px`;
      ink.style.height = `${canvas.height}px`;
    }
    return r;
  };

  let clearAfterRender = false;
  const clearTop = () => {
    clearAfterRender = false;
    inkCtx.setTransform(1, 0, 0, 1, 0, 0);
    inkCtx.clearRect(0, 0, ink.width, ink.height);
  };
  const drawTop = (fn: (ctx: CanvasRenderingContext2D) => void) => {
    const r = syncInk();
    clearTop();
    const v = canvas.viewportTransform;
    inkCtx.setTransform(r, 0, 0, r, 0, 0);
    inkCtx.transform(v[0], v[1], v[2], v[3], v[4], v[5]);
    fn(inkCtx);
    inkCtx.setTransform(1, 0, 0, 1, 0, 0);
  };
  // Drop the preview only once the committed stroke is on the lower canvas.
  const onAfterRender = (opt: { ctx: CanvasRenderingContext2D }) => {
    if (clearAfterRender && !session && opt.ctx === canvas.getContext()) clearTop();
  };

  const eraserRadius = () => tools().eraserSize / 2 / (canvas.getZoom() || 1);
  const drawEraserCursor = (p: Pt) =>
    drawTop((ctx) => {
      const r = eraserRadius();
      const z = canvas.getZoom() || 1;
      ctx.beginPath();
      ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
      ctx.fillStyle = "rgba(255,255,255,0.35)";
      ctx.fill();
      ctx.lineWidth = 1.5 / z;
      ctx.strokeStyle = "rgba(30,30,46,0.75)";
      ctx.stroke();
    });

  const eraseAlong = (from: Pt, to: Pt) => {
    const r = eraserRadius();
    const dist = Math.hypot(to.x - from.x, to.y - from.y);
    const steps = Math.max(1, Math.ceil(dist / (r * 0.5)));
    const objs = canvas.getObjects();
    const hit = new Set<FabricObject>();
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const x = from.x + (to.x - from.x) * t;
      const y = from.y + (to.y - from.y) * t;
      for (const o of objs) {
        if (!hit.has(o) && !(o instanceof IText && o.isEditing) && hitTest(o, x, y, r)) hit.add(o);
      }
    }
    if (hit.size) {
      canvas.remove(...hit);
      canvas.requestRenderAll();
      return true;
    }
    return false;
  };

  // ── Down ─────────────────────────────────────────────────────────────
  const onDownBefore = () => {
    // Clicking on any page ends text editing on every OTHER page.
    suppressTextCreate = false;
    for (const [p, c] of useAnnotationStore.getState().canvases) {
      const a = c.getActiveObject();
      if (a instanceof IText && a.isEditing) {
        suppressTextCreate = true;
        if (p !== pageNumber) {
          a.exitEditing();
          c.discardActiveObject();
          c.requestRenderAll();
        }
      }
    }
  };

  const onDown = (opt: { e: Event; target?: FabricObject }) => {
    const e = opt.e;
    if (session || !accepts(e)) return;
    const tool = effectiveTool(e);
    const pe = e as PointerEvent;
    const id = isPointer(e) ? pe.pointerId : 1;
    strokeRect = canvas.upperCanvasEl.getBoundingClientRect();
    const [p] = toScene([pe]);

    switch (tool) {
      case "pen":
        session = {
          kind: "pen",
          id,
          points: [[p.x, p.y, pressureOf(pe)]],
          simulate: !isPointer(e) || pe.pointerType !== "pen",
        };
        break;
      case "highlight":
        session = { kind: "highlight", id, points: [[p.x, p.y]] };
        break;
      case "eraser":
        session = { kind: "eraser", id, last: p, before: serializeCanvas(canvas), changed: false };
        if (eraseAlong(p, p)) session.changed = true;
        drawEraserCursor(p);
        break;
      case "shape":
        session = { kind: "shape", id, start: p, end: p, shift: pe.shiftKey };
        break;
      case "text":
        strokeRect = null;
        if (opt.target instanceof IText || suppressTextCreate) return;
        createText(p);
        break;
    }
  };

  const createText = (p: Pt) => {
    const before = serializeCanvas(canvas);
    const style = tools().text;
    const t = new IText("", {
      left: p.x,
      top: p.y - style.fontSize * 0.6,
      ...textStyleToFabric(style),
      padding: 3,
      cursorColor: style.color,
      editingBorderColor: "rgba(30,102,245,0.6)",
      borderColor: "rgba(30,102,245,0.6)",
    });
    newTexts.set(t, before);
    canvas.add(t);
    canvas.setActiveObject(t);
    t.enterEditing();
    canvas.requestRenderAll();
  };

  // ── Move ─────────────────────────────────────────────────────────────
  const onMove = (opt: { e: Event }) => {
    const e = opt.e as PointerEvent;
    if (!session) {
      // Hover preview for the eraser
      if (effectiveTool(e) === "eraser" && accepts(e)) drawEraserCursor(toScene([e])[0]);
      return;
    }
    if (isPointer(e) && e.pointerId !== session.id) return;

    const s = session;
    if (s.kind === "pen") {
      const evs = samples(e);
      toScene(evs).forEach((p, i) => s.points.push([p.x, p.y, pressureOf(evs[i])]));
      // With a delegated ink trail the OS covers the gap to the pen far more
      // accurately than prediction, which can overshoot at corners.
      const pr = presenter ? [] : predicted(e);
      let pts = s.points;
      if (pr.length) {
        const lastP = s.points[s.points.length - 1][2];
        pts = s.points.concat(toScene(pr).map((p) => [p.x, p.y, lastP]));
      }
      const { color, strokeWidth } = tools();
      const outline = penStroke(pts, strokeWidth, s.simulate);
      drawTop((ctx) => {
        ctx.fillStyle = color;
        traceStroke(ctx, outline);
        ctx.fill();
      });
      if (isPointer(e)) extendInkTrail(e, color, strokeWidth, s.simulate, s.simulate ? 0.5 : pressureOf(e));
    } else if (s.kind === "highlight") {
      const pts = toScene(samples(e));
      if (e.shiftKey) {
        // Shift → perfectly straight highlight from the start point
        const last = pts[pts.length - 1];
        s.points = [s.points[0], [last.x, last.y]];
      } else {
        pts.forEach((p) => s.points.push([p.x, p.y]));
      }
      const { highlightColor, highlightWidth } = tools();
      const d = highlightPathData(s.points);
      drawTop((ctx) => {
        ctx.globalAlpha = HIGHLIGHT_OPACITY;
        ctx.strokeStyle = highlightColor;
        ctx.lineWidth = highlightWidth;
        ctx.lineCap = "round";
        ctx.lineJoin = "round";
        ctx.stroke(new Path2D(d));
      });
    } else if (s.kind === "eraser") {
      const p = toScene([e])[0];
      if (eraseAlong(s.last, p)) s.changed = true;
      s.last = p;
      drawEraserCursor(p);
    } else if (s.kind === "shape") {
      s.end = toScene([e])[0];
      s.shift = e.shiftKey;
      const { color, strokeWidth, shapeType } = tools();
      const preview = buildShape(s.start.x, s.start.y, s.end.x, s.end.y, shapeType as ShapeType, color, strokeWidth, s.shift, false);
      drawTop((ctx) => preview.render(ctx));
    }
  };

  // ── Up ───────────────────────────────────────────────────────────────
  const onUp = (opt: { e: Event; target?: FabricObject }) => {
    const e = opt.e as PointerEvent;

    // Text tool: a single click on existing text starts editing right away.
    if (!session) {
      const t = opt.target;
      if (tools().activeTool === "text" && t instanceof IText && !t.isEditing) {
        canvas.setActiveObject(t);
        t.enterEditing();
        (t as any).setCursorByClick?.(e);
        canvas.requestRenderAll();
      }
      return;
    }
    if (isPointer(e) && e.pointerId !== session.id) return;

    const s = session;
    session = null;
    strokeRect = null;
    const { color, strokeWidth, highlightWidth, shapeType } = tools();

    if (s.kind === "pen") {
      if (s.points.length === 1) {
        const [x, y, pr] = s.points[0];
        s.points.push([x + 0.05, y + 0.05, pr]); // a tap leaves a dot
      }
      // Pen/highlight/shape only preview on the top layer, so the canvas is
      // untouched until now: snapshot here instead of at pen-down (no lag).
      const before = serializeCanvas(canvas);
      // Repaint the preview without prediction, exactly as the final path
      const outline = penStroke(s.points, strokeWidth, s.simulate);
      drawTop((ctx) => {
        ctx.fillStyle = color;
        traceStroke(ctx, outline);
        ctx.fill();
      });
      canvas.add(buildPenPath(s.points, strokeWidth, color, s.simulate));
      clearAfterRender = true;
      record(before);
    } else if (s.kind === "highlight") {
      const before = serializeCanvas(canvas);
      canvas.add(buildHighlightPath(s.points, highlightWidth, tools().highlightColor));
      clearAfterRender = true;
      record(before);
    } else if (s.kind === "eraser") {
      clearTop();
      if (s.changed) record(s.before);
      if (tools().activeTool === "eraser") drawEraserCursor(s.last);
    } else if (s.kind === "shape") {
      const minDist = 3 / (canvas.getZoom() || 1);
      if (Math.abs(s.end.x - s.start.x) > minDist || Math.abs(s.end.y - s.start.y) > minDist) {
        const before = serializeCanvas(canvas);
        canvas.add(buildShape(s.start.x, s.start.y, s.end.x, s.end.y, shapeType as ShapeType, color, strokeWidth, s.shift, false));
        clearAfterRender = true;
        record(before);
      } else {
        clearTop();
      }
    }
    canvas.requestRenderAll();
  };

  const onLeave = () => {
    // (a lifted pen/finger also "leaves": keep the preview until fabric paints)
    if (!session && !clearAfterRender) clearTop();
  };

  // ── Interactivity of new objects follows the current tool ───────────
  const onAdded = (opt: { target: FabricObject }) => configureObject(opt.target, tools().activeTool);

  // ── Text editing history ─────────────────────────────────────────────
  const newTexts = new WeakMap<IText, string>();
  const editInfo = new WeakMap<IText, { before: string; obj: string; isNew: boolean }>();

  const onEditEnter = (opt: { target: IText }) => {
    const t = opt.target;
    if (editInfo.has(t)) return;
    const newBefore = newTexts.get(t);
    editInfo.set(t, {
      before: newBefore ?? serializeCanvas(canvas),
      obj: JSON.stringify(t.toObject()),
      isNew: newBefore !== undefined,
    });
    newTexts.delete(t);
  };

  const onEditExit = (opt: { target: IText }) => {
    const t = opt.target;
    const info = editInfo.get(t);
    editInfo.delete(t);
    if (!t.text || !t.text.trim()) {
      canvas.remove(t);
      canvas.requestRenderAll();
      if (info && !info.isNew) record(info.before);
      return;
    }
    if (info && (info.isNew || JSON.stringify(t.toObject()) !== info.obj)) record(info.before);
  };

  // ── Select tool: move/resize history ─────────────────────────────────
  const onBeforeTransform = () => {
    transformBefore = serializeCanvas(canvas);
  };
  const onModified = () => {
    if (transformBefore) record(transformBefore);
    transformBefore = null;
  };

  // ── Keep the text toolbar in sync with the selected text ─────────────
  const onSelection = (opt: { selected?: FabricObject[] }) => {
    const t = opt.selected?.[0];
    if (t instanceof IText) tools().setTextStyle(fabricToTextStyle(t));
  };

  const el = canvas.upperCanvasEl;
  el.addEventListener("pointerleave", onLeave);

  const handlers: [string, (o: any) => void][] = [
    ["mouse:down:before", onDownBefore],
    ["mouse:down", onDown],
    ["mouse:move", onMove],
    ["mouse:up", onUp],
    ["after:render", onAfterRender],
    ["object:added", onAdded],
    ["text:editing:entered", onEditEnter],
    ["text:editing:exited", onEditExit],
    ["text:changed", () => usePdfStore.getState().setDirty(true)],
    ["before:transform", onBeforeTransform],
    ["object:modified", onModified],
    ["selection:created", onSelection],
    ["selection:updated", onSelection],
  ];
  for (const [ev, fn] of handlers) canvas.on(ev as any, fn);

  return () => {
    el.removeEventListener("pointerleave", onLeave);
    ink.remove();
    for (const [ev, fn] of handlers) canvas.off(ev as any, fn);
  };
}
