import {
  PDFDocument,
  rgb,
  pushGraphicsState,
  popGraphicsState,
  setStrokingColor,
  setFillingColor,
  setLineWidth,
  setLineCap,
  LineCapStyle,
  moveTo,
  lineTo,
  closePath,
  stroke,
  fill,
  type PDFOperator,
} from "pdf-lib";

// ─── Options ─────────────────────────────────────────────────────────
export type TemplateKind = "blank" | "lined" | "grid" | "dots" | "cornell" | "music";
export type PaperSize = "A4" | "A5" | "B5" | "Letter";
export type Orientation = "portrait" | "landscape";

export interface TemplateOptions {
  kind: TemplateKind;
  paper: PaperSize;
  orientation: Orientation;
  /** Line / grid spacing in millimetres */
  spacingMm: number;
  paperColor: string;
  lineColor: string;
  /** Red margin line (lined / grid) */
  margin: boolean;
  /** Exact page size in points — overrides paper/orientation (e.g. "match current page") */
  customSize?: [number, number];
}

export const TEMPLATE_LABELS: Record<TemplateKind, string> = {
  blank: "Trơn",
  lined: "Kẻ ngang",
  grid: "Ô vuông",
  dots: "Chấm bi",
  cornell: "Cornell",
  music: "Khuông nhạc",
};

/** Paper sizes in PDF points (portrait) */
export const PAPER_SIZES: Record<PaperSize, [number, number]> = {
  A4: [595.28, 841.89],
  A5: [419.53, 595.28],
  B5: [498.9, 708.66],
  Letter: [612, 792],
};

export const PAPER_COLORS = [
  { label: "Trắng", value: "#ffffff" },
  { label: "Kem", value: "#fbf6e9" },
  { label: "Xám nhạt", value: "#f2f3f5" },
  { label: "Xanh nhạt", value: "#eef6f1" },
  { label: "Tối", value: "#22252e" },
];

export const LINE_COLORS = [
  { label: "Xanh dương", value: "#a9c4ec" },
  { label: "Xám", value: "#c8ccd4" },
  { label: "Xanh lá", value: "#a8d5b5" },
  { label: "Nâu", value: "#d8c3a5" },
  { label: "Đỏ nhạt", value: "#efb3b3" },
  { label: "Trắng mờ", value: "#4a4f5c" },
];

export const DEFAULT_TEMPLATE: TemplateOptions = {
  kind: "lined",
  paper: "A4",
  orientation: "portrait",
  spacingMm: 8,
  paperColor: "#ffffff",
  lineColor: "#a9c4ec",
  margin: true,
};

const MM = 72 / 25.4;
const MARGIN_RED = "#f2a0a8";

export function pageDims(o: Pick<TemplateOptions, "paper" | "orientation" | "customSize">): [number, number] {
  if (o.customSize) return o.customSize;
  const [w, h] = PAPER_SIZES[o.paper];
  return o.orientation === "portrait" ? [w, h] : [h, w];
}

// ─── Primitives (top-left origin, y down, in points) ─────────────────
type Prim =
  | { t: "rect"; x: number; y: number; w: number; h: number; color: string }
  | { t: "line"; x1: number; y1: number; x2: number; y2: number; width: number; color: string }
  | { t: "dot"; x: number; y: number; d: number; color: string };

export function buildTemplate(o: TemplateOptions, w: number, h: number): Prim[] {
  const out: Prim[] = [];
  const s = Math.max(3, o.spacingMm) * MM;
  const lc = o.lineColor;
  const hline = (y: number, x1 = 0, x2 = w, width = 0.6, color = lc) =>
    out.push({ t: "line", x1, y1: y, x2, y2: y, width, color });
  const vline = (x: number, y1 = 0, y2 = h, width = 0.6, color = lc) =>
    out.push({ t: "line", x1: x, y1, x2: x, y2, width, color });

  if (o.paperColor.toLowerCase() !== "#ffffff") {
    out.push({ t: "rect", x: 0, y: 0, w, h, color: o.paperColor });
  }

  switch (o.kind) {
    case "blank":
      break;

    case "lined": {
      const top = Math.max(18 * MM, s * 2.5);
      for (let y = top; y <= h - 10 * MM; y += s) hline(y);
      if (o.margin) vline(25 * MM, 0, h, 0.8, MARGIN_RED);
      break;
    }

    case "grid": {
      const x0 = (w % s) / 2;
      const y0 = (h % s) / 2;
      for (let x = x0; x <= w; x += s) vline(x, 0, h, 0.4);
      for (let y = y0; y <= h; y += s) hline(y, 0, w, 0.4);
      if (o.margin) vline(x0 + s * 3, 0, h, 0.8, MARGIN_RED);
      break;
    }

    case "dots": {
      const x0 = (w % s) / 2 || s / 2;
      const y0 = (h % s) / 2 || s / 2;
      for (let y = y0; y <= h; y += s)
        for (let x = x0; x <= w; x += s) out.push({ t: "dot", x, y, d: 1.6, color: lc });
      break;
    }

    case "cornell": {
      const header = 22 * MM;
      const summary = h * 0.2;
      const cue = w * 0.3;
      hline(header, 0, w, 1.2);
      hline(h - summary, 0, w, 1.2);
      vline(cue, header, h - summary, 1.2, MARGIN_RED);
      for (let y = header + s; y < h - summary - 2; y += s) hline(y, cue, w);
      for (let y = h - summary + s; y < h - 8 * MM; y += s) hline(y);
      break;
    }

    case "music": {
      const gap = 7; // between staff lines
      const staffH = gap * 4;
      const between = Math.max(s * 2, 30);
      const left = 15 * MM;
      const right = w - 15 * MM;
      for (let y = 20 * MM; y + staffH <= h - 15 * MM; y += staffH + between) {
        for (let i = 0; i < 5; i++) hline(y + i * gap, left, right, 0.7, darker(lc));
      }
      break;
    }
  }
  return out;
}

function darker(hex: string): string {
  const { r, g, b } = parseHex(hex);
  const f = (v: number) => Math.round(v * 255 * 0.75).toString(16).padStart(2, "0");
  return `#${f(r)}${f(g)}${f(b)}`;
}

export function parseHex(hex: string): { r: number; g: number; b: number } {
  const c = hex.replace("#", "");
  const full = c.length === 3 ? c.split("").map((ch) => ch + ch).join("") : c;
  return {
    r: parseInt(full.slice(0, 2), 16) / 255,
    g: parseInt(full.slice(2, 4), 16) / 255,
    b: parseInt(full.slice(4, 6), 16) / 255,
  };
}

// ─── Canvas preview renderer ─────────────────────────────────────────
export function drawTemplatePreview(
  ctx: CanvasRenderingContext2D,
  o: TemplateOptions,
  cssW: number
): void {
  const [w, h] = pageDims(o);
  const k = cssW / w;
  ctx.save();
  ctx.scale(k, k);
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, w, h);
  for (const p of buildTemplate(o, w, h)) {
    if (p.t === "rect") {
      ctx.fillStyle = p.color;
      ctx.fillRect(p.x, p.y, p.w, p.h);
    } else if (p.t === "line") {
      ctx.strokeStyle = p.color;
      ctx.lineWidth = Math.max(p.width, 0.6 / k);
      ctx.beginPath();
      ctx.moveTo(p.x1, p.y1);
      ctx.lineTo(p.x2, p.y2);
      ctx.stroke();
    } else {
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, Math.max(p.d / 2, 0.7 / k), 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();
}

// ─── PDF renderer ────────────────────────────────────────────────────
function templateOperators(o: TemplateOptions, w: number, h: number): PDFOperator[] {
  const ops: PDFOperator[] = [pushGraphicsState()];
  const Y = (y: number) => h - y;
  const prims = buildTemplate(o, w, h);

  for (const p of prims.filter((p) => p.t === "rect")) {
    if (p.t !== "rect") continue;
    const c = parseHex(p.color);
    ops.push(
      setFillingColor(rgb(c.r, c.g, c.b)),
      moveTo(p.x, Y(p.y)),
      lineTo(p.x + p.w, Y(p.y)),
      lineTo(p.x + p.w, Y(p.y + p.h)),
      lineTo(p.x, Y(p.y + p.h)),
      closePath(),
      fill()
    );
  }

  // Lines grouped by (color, width) to minimise state changes
  const groups = new Map<string, Prim[]>();
  for (const p of prims) {
    if (p.t === "rect") continue;
    const key = p.t === "line" ? `l|${p.color}|${p.width}` : `d|${p.color}|${p.d}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(p);
  }
  for (const [key, list] of groups) {
    const [, color, width] = key.split("|");
    const c = parseHex(color);
    ops.push(setStrokingColor(rgb(c.r, c.g, c.b)), setLineWidth(Number(width)));
    // Dots = zero-length round-capped lines: ~30 bytes each instead of a bezier circle
    ops.push(setLineCap(key.startsWith("d") ? LineCapStyle.Round : LineCapStyle.Butt));
    for (const p of list) {
      if (p.t === "line") ops.push(moveTo(p.x1, Y(p.y1)), lineTo(p.x2, Y(p.y2)));
      else if (p.t === "dot") ops.push(moveTo(p.x, Y(p.y)), lineTo(p.x, Y(p.y)));
    }
    ops.push(stroke());
  }
  ops.push(popGraphicsState());
  return ops;
}

function addTemplatePages(doc: PDFDocument, o: TemplateOptions, count: number, at?: number) {
  const [w, h] = pageDims(o);
  // One shared content stream for every page of this template
  const ref = doc.context.register(doc.context.contentStream(templateOperators(o, w, h)));
  for (let i = 0; i < count; i++) {
    const page = at === undefined ? doc.addPage([w, h]) : doc.insertPage(at + i, [w, h]);
    page.node.addContentStream(ref);
  }
}

/** Create a brand-new notebook PDF */
export async function createNotebookPdf(
  o: TemplateOptions,
  pageCount: number,
  title: string
): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setTitle(title);
  doc.setCreator("PDF Note");
  doc.setProducer("PDF Note");
  addTemplatePages(doc, o, Math.max(1, Math.min(500, pageCount)));
  return doc.save();
}

/** Insert template pages into an existing PDF at 0-based `index` */
export async function insertTemplatePages(
  bytes: Uint8Array,
  index: number,
  o: TemplateOptions,
  count: number
): Promise<Uint8Array> {
  const doc = await PDFDocument.load(bytes, { ignoreEncryption: true });
  addTemplatePages(doc, o, count, index);
  return doc.save();
}

/** Delete the page at 0-based `index` */
export async function deletePdfPage(bytes: Uint8Array, index: number): Promise<Uint8Array> {
  const doc = await PDFDocument.load(bytes, { ignoreEncryption: true });
  if (doc.getPageCount() <= 1) throw new Error("Không thể xoá trang duy nhất");
  doc.removePage(index);
  return doc.save();
}

// ─── Remember the last template the user picked ──────────────────────
export function loadLastTemplate(): TemplateOptions {
  try {
    const raw = localStorage.getItem("lastTemplate");
    if (raw) return { ...DEFAULT_TEMPLATE, ...JSON.parse(raw) };
  } catch { /* ignore */ }
  return { ...DEFAULT_TEMPLATE };
}

export function saveLastTemplate(o: TemplateOptions): void {
  const { customSize: _ignored, ...rest } = o;
  localStorage.setItem("lastTemplate", JSON.stringify(rest));
}
