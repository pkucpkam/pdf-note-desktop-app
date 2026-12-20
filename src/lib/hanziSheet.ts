/**
 * Chinese character writing-practice sheets (田字格 / 米字格).
 *
 * Each word gets a header line (index · pinyin · meaning) followed by
 * `rowsPerWord` rows of practice cells:
 *   - the first cell(s) of the first row hold ONE model copy of the word,
 *   - every other cell (and every other row) is empty for copying.
 *
 * Text (Chinese glyphs, pinyin with tone marks, Vietnamese meanings) is drawn
 * with system fonts on a canvas and embedded as PNG — no font files needed and
 * every script renders correctly. Each glyph image is embedded once per
 * document and reused across pages; grid lines are real vectors.
 */
import {
  PDFDocument,
  rgb,
  pushGraphicsState,
  popGraphicsState,
  setStrokingColor,
  setFillingColor,
  setLineWidth,
  setDashPattern,
  moveTo,
  lineTo,
  closePath,
  stroke,
  fill,
  concatTransformationMatrix,
  drawObject,
  type PDFOperator,
  type PDFRef,
} from "pdf-lib";
import { pageDims, parseHex, type TemplateOptions } from "./notebookTemplates";
import { isInstalled } from "./fonts";
import type { HanziWord } from "./hanziParse";

// ─── Options ─────────────────────────────────────────────────────────
export type CellStyle = "tian" | "mi" | "plain";
export type HanziFontKey = "kai" | "song" | "hei";

export interface HanziOptions {
  rowsPerWord: number;
  cellMm: number;
  cellStyle: CellStyle;
  fontKey: HanziFontKey;
}

export const DEFAULT_HANZI: HanziOptions = {
  rowsPerWord: 4,
  cellMm: 16,
  cellStyle: "tian",
  fontKey: "kai",
};

export const CELL_STYLE_LABELS: Record<CellStyle, string> = {
  tian: "田 Điền",
  mi: "米 Mễ",
  plain: "口 Trơn",
};

const FONT_FAMILIES: Record<HanziFontKey, { label: string; families: string[] }> = {
  kai: { label: "楷体 Khải thư", families: ["KaiTi", "STKaiti", "Kaiti SC", "Kaiti TC", "BiauKai", "DFKai-SB", "AR PL UKai CN"] },
  song: { label: "宋体 Tống", families: ["SimSun", "NSimSun", "Songti SC", "STSong", "Noto Serif CJK SC", "Source Han Serif SC"] },
  hei: { label: "黑体 Hắc", families: ["Microsoft YaHei", "SimHei", "PingFang SC", "Heiti SC", "Noto Sans CJK SC", "Source Han Sans SC"] },
};

let fontCache: Record<HanziFontKey, string | null> | null = null;

/** First installed family per style (null = not installed on this machine) */
export function hanziFonts(): { key: HanziFontKey; label: string; family: string | null }[] {
  if (!fontCache) {
    const ctx = document.createElement("canvas").getContext("2d")!;
    fontCache = { kai: null, song: null, hei: null };
    for (const key of Object.keys(FONT_FAMILIES) as HanziFontKey[]) {
      fontCache[key] = FONT_FAMILIES[key].families.find((f) => isInstalled(f, ctx)) ?? null;
    }
  }
  return (Object.keys(FONT_FAMILIES) as HanziFontKey[]).map((key) => ({
    key,
    label: FONT_FAMILIES[key].label,
    family: fontCache![key],
  }));
}

function hanziCss(key: HanziFontKey): string {
  const chosen = hanziFonts().find((f) => f.key === key)?.family;
  const all = [chosen, ...FONT_FAMILIES.kai.families, ...FONT_FAMILIES.song.families, ...FONT_FAMILIES.hei.families]
    .filter(Boolean)
    .map((f) => `"${f}"`);
  return `${[...new Set(all)].join(", ")}, serif`;
}

const LABEL_FONT = `"Segoe UI", "Helvetica Neue", Arial, sans-serif`;

// ─── Layout ──────────────────────────────────────────────────────────
const MM = 72 / 25.4;

type Prim =
  | { t: "rect"; x: number; y: number; w: number; h: number; color: string }
  | { t: "line"; x1: number; y1: number; x2: number; y2: number; width: number; dash: boolean }
  | { t: "glyph"; x: number; y: number; size: number; ch: string }
  | { t: "label"; x: number; y: number; w: number; h: number; index: string; pinyin: string; meaning: string }
  | { t: "title"; x: number; y: number; w: number; h: number; text: string };

export interface HanziLayout {
  pages: Prim[][];
  w: number;
  h: number;
}

/** Max rows that fit one word on a page — the UI clamps to this */
export function maxRowsPerWord(ho: Pick<HanziOptions, "cellMm">, paper: TemplateOptions): number {
  const [, h] = pageDims(paper);
  return Math.max(1, Math.floor((h - 26 * MM - 8 * MM - 14 * MM) / (ho.cellMm * MM)));
}

export function layoutHanziPages(
  words: HanziWord[],
  ho: HanziOptions,
  paper: TemplateOptions,
  title?: string
): HanziLayout {
  const [w, h] = pageDims(paper);
  const cell = ho.cellMm * MM;
  const cols = Math.max(1, Math.floor((w - 20 * MM) / cell));
  const gridW = cols * cell;
  const x0 = (w - gridW) / 2;
  const top = 14 * MM;
  const bottom = h - 12 * MM;
  const headerH = 8 * MM;
  const gap = 4 * MM;
  const rows = Math.min(ho.rowsPerWord, maxRowsPerWord(ho, paper));
  const blockH = headerH + rows * cell;

  const pages: Prim[][] = [];
  let cur: Prim[] = [];
  let y = top;
  let hasWord = false;

  const newPage = () => {
    cur = [];
    if (paper.paperColor.toLowerCase() !== "#ffffff") cur.push({ t: "rect", x: 0, y: 0, w, h, color: paper.paperColor });
    pages.push(cur);
    y = top;
    hasWord = false;
  };
  newPage();

  if (title) {
    cur.push({ t: "title", x: x0, y, w: gridW, h: 11 * MM, text: title });
    y += 13 * MM;
  }

  const list = words.length ? words : [{ hanzi: "", pinyin: "", meaning: "" }];
  list.forEach((word, i) => {
    if (hasWord && y + blockH > bottom) newPage();
    hasWord = true;

    if (word.hanzi || word.pinyin || word.meaning) {
      cur.push({ t: "label", x: x0, y, w: gridW, h: headerH, index: `${i + 1}.`, pinyin: word.pinyin, meaning: word.meaning });
    }
    const gy = y + headerH;
    const gh = rows * cell;

    // Cell borders (solid)
    for (let r = 0; r <= rows; r++) cur.push({ t: "line", x1: x0, y1: gy + r * cell, x2: x0 + gridW, y2: gy + r * cell, width: 0.8, dash: false });
    for (let c = 0; c <= cols; c++) cur.push({ t: "line", x1: x0 + c * cell, y1: gy, x2: x0 + c * cell, y2: gy + gh, width: 0.8, dash: false });

    // Guides (dashed)
    if (ho.cellStyle !== "plain") {
      for (let r = 0; r < rows; r++) {
        const my = gy + r * cell + cell / 2;
        cur.push({ t: "line", x1: x0, y1: my, x2: x0 + gridW, y2: my, width: 0.4, dash: true });
      }
      for (let c = 0; c < cols; c++) {
        const mx = x0 + c * cell + cell / 2;
        cur.push({ t: "line", x1: mx, y1: gy, x2: mx, y2: gy + gh, width: 0.4, dash: true });
      }
      if (ho.cellStyle === "mi") {
        for (let r = 0; r < rows; r++)
          for (let c = 0; c < cols; c++) {
            const cx = x0 + c * cell, cy = gy + r * cell;
            cur.push({ t: "line", x1: cx, y1: cy, x2: cx + cell, y2: cy + cell, width: 0.4, dash: true });
            cur.push({ t: "line", x1: cx + cell, y1: cy, x2: cx, y2: cy + cell, width: 0.4, dash: true });
          }
      }
    }

    // One model copy of the word at the start of the first row
    const chars = Array.from(word.hanzi).filter((ch) => ch.trim());
    chars.slice(0, cols).forEach((ch, c) => {
      cur.push({ t: "glyph", x: x0 + c * cell, y: gy, size: cell, ch });
    });
    y = gy + gh + gap;
  });

  return { pages, w, h };
}

// ─── Drawing (shared by preview and PDF rasterisation) ───────────────
function isDark(hex: string): boolean {
  const { r, g, b } = parseHex(hex);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b < 0.45;
}

export interface Ink {
  model: string;
  text: string;
  muted: string;
  accent: string;
  line: string;
}

export function inkFor(paper: TemplateOptions): Ink {
  return isDark(paper.paperColor)
    ? { model: "#ececf1", text: "#e6e6ea", muted: "#8a8f9c", accent: "#ff9aa2", line: paper.lineColor }
    : { model: "#1e1e2e", text: "#2b2d36", muted: "#9aa0ab", accent: "#c8102e", line: paper.lineColor };
}

function drawGlyph(ctx: CanvasRenderingContext2D, p: Extract<Prim, { t: "glyph" }>, fontCss: string, ink: Ink) {
  ctx.save();
  ctx.fillStyle = ink.model;
  ctx.font = `${p.size * 0.78}px ${fontCss}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";
  const m = ctx.measureText(p.ch);
  const asc = m.actualBoundingBoxAscent || p.size * 0.6;
  const desc = m.actualBoundingBoxDescent || p.size * 0.1;
  ctx.fillText(p.ch, p.x + p.size / 2, p.y + p.size / 2 + (asc - desc) / 2);
  ctx.restore();
}

function fitText(ctx: CanvasRenderingContext2D, text: string, maxW: number): string {
  if (ctx.measureText(text).width <= maxW) return text;
  let s = text;
  while (s.length > 1 && ctx.measureText(s + "…").width > maxW) s = s.slice(0, -1);
  return s + "…";
}

function drawLabel(ctx: CanvasRenderingContext2D, p: Extract<Prim, { t: "label" }>, ink: Ink) {
  ctx.save();
  ctx.textBaseline = "alphabetic";
  const base = p.y + p.h * 0.72;
  let x = p.x;
  ctx.font = `600 8.5pt ${LABEL_FONT}`;
  ctx.fillStyle = ink.muted;
  ctx.fillText(p.index, x, base);
  x += ctx.measureText(p.index).width + 6;
  if (p.pinyin) {
    ctx.font = `600 11pt ${LABEL_FONT}`;
    ctx.fillStyle = ink.accent;
    const t = fitText(ctx, p.pinyin, p.w * 0.5);
    ctx.fillText(t, x, base);
    x += ctx.measureText(t).width + 10;
  }
  if (p.meaning) {
    ctx.font = `10.5pt ${LABEL_FONT}`;
    ctx.fillStyle = ink.text;
    const prefix = p.pinyin ? "— " : "";
    ctx.fillText(fitText(ctx, prefix + p.meaning, p.x + p.w - x), x, base);
  }
  ctx.restore();
}

function drawTitle(ctx: CanvasRenderingContext2D, p: Extract<Prim, { t: "title" }>, ink: Ink) {
  ctx.save();
  ctx.font = `700 15pt ${LABEL_FONT}`;
  ctx.fillStyle = ink.text;
  ctx.textBaseline = "alphabetic";
  ctx.fillText(fitText(ctx, p.text, p.w), p.x, p.y + p.h * 0.72);
  ctx.restore();
}

/** Draw one page in point units onto a canvas (used by the live preview) */
export function drawHanziPage(ctx: CanvasRenderingContext2D, layout: HanziLayout, pageIndex: number, cssW: number, ho: HanziOptions, paper: TemplateOptions) {
  const k = cssW / layout.w;
  const ink = inkFor(paper);
  const fontCss = hanziCss(ho.fontKey);
  ctx.save();
  ctx.scale(k, k);
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, layout.w, layout.h);
  for (const p of layout.pages[pageIndex] ?? []) {
    if (p.t === "rect") { ctx.fillStyle = p.color; ctx.fillRect(p.x, p.y, p.w, p.h); }
    else if (p.t === "line") {
      ctx.strokeStyle = ink.line;
      ctx.lineWidth = Math.max(p.width, 0.5 / k);
      ctx.setLineDash(p.dash ? [2, 2] : []);
      ctx.beginPath();
      ctx.moveTo(p.x1, p.y1);
      ctx.lineTo(p.x2, p.y2);
      ctx.stroke();
    } else if (p.t === "glyph") drawGlyph(ctx, p, fontCss, ink);
    else if (p.t === "label") drawLabel(ctx, p, ink);
    else if (p.t === "title") drawTitle(ctx, p, ink);
  }
  ctx.restore();
}

// ─── PDF ─────────────────────────────────────────────────────────────
async function rasterise(
  doc: PDFDocument,
  wPt: number,
  hPt: number,
  pxPerPt: number,
  draw: (ctx: CanvasRenderingContext2D) => void
): Promise<PDFRef> {
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.ceil(wPt * pxPerPt));
  c.height = Math.max(1, Math.ceil(hPt * pxPerPt));
  const ctx = c.getContext("2d")!;
  ctx.scale(pxPerPt, pxPerPt);
  draw(ctx);
  const blob = await new Promise<Blob | null>((res) => c.toBlob(res, "image/png"));
  if (!blob) throw new Error("Không tạo được ảnh chữ");
  const img = await doc.embedPng(new Uint8Array(await blob.arrayBuffer()));
  return img.ref;
}

/**
 * Append (or insert at 0-based `at`) practice pages to `doc`.
 * Returns the number of pages added.
 */
export async function addHanziPages(
  doc: PDFDocument,
  words: HanziWord[],
  ho: HanziOptions,
  paper: TemplateOptions,
  title?: string,
  at?: number
): Promise<number> {
  const layout = layoutHanziPages(words, ho, paper, title);
  const { w, h } = layout;
  const ink = inkFor(paper);
  const fontCss = hanziCss(ho.fontKey);
  const glyphRefs = new Map<string, PDFRef>();
  const Y = (y: number) => h - y;
  const lc = parseHex(ink.line);

  for (let pi = 0; pi < layout.pages.length; pi++) {
    const prims = layout.pages[pi];
    const page = at === undefined ? doc.addPage([w, h]) : doc.insertPage(at + pi, [w, h]);
    const ops: PDFOperator[] = [pushGraphicsState()];
    let imgN = 0;
    const place = (ref: PDFRef, x: number, y: number, iw: number, ih: number) => {
      const name = page.node.newXObject(`HZ${imgN++}`, ref);
      ops.push(pushGraphicsState(), concatTransformationMatrix(iw, 0, 0, ih, x, Y(y + ih)), drawObject(name), popGraphicsState());
    };

    for (const p of prims) {
      if (p.t !== "rect") continue;
      const c = parseHex(p.color);
      ops.push(setFillingColor(rgb(c.r, c.g, c.b)), moveTo(p.x, Y(p.y)), lineTo(p.x + p.w, Y(p.y)),
        lineTo(p.x + p.w, Y(p.y + p.h)), lineTo(p.x, Y(p.y + p.h)), closePath(), fill());
    }

    ops.push(setStrokingColor(rgb(lc.r, lc.g, lc.b)));
    for (const dash of [false, true]) {
      const lines = prims.filter((p): p is Extract<Prim, { t: "line" }> => p.t === "line" && p.dash === dash);
      if (!lines.length) continue;
      ops.push(setLineWidth(lines[0].width), setDashPattern(dash ? [2, 2] : [], 0));
      for (const l of lines) ops.push(moveTo(l.x1, Y(l.y1)), lineTo(l.x2, Y(l.y2)));
      ops.push(stroke());
    }
    ops.push(setDashPattern([], 0));

    for (const p of prims) {
      if (p.t === "glyph") {
        const key = p.ch;
        let ref = glyphRefs.get(key);
        if (!ref) {
          // ~300 dpi for a 16 mm cell
          ref = await rasterise(doc, p.size, p.size, 200 / p.size, (ctx) =>
            drawGlyph(ctx, { ...p, x: 0, y: 0 }, fontCss, ink)
          );
          glyphRefs.set(key, ref);
        }
        place(ref, p.x, p.y, p.size, p.size);
      } else if (p.t === "label") {
        place(await rasterise(doc, p.w, p.h, 4, (ctx) => drawLabel(ctx, { ...p, x: 0, y: 0 }, ink)), p.x, p.y, p.w, p.h);
      } else if (p.t === "title") {
        place(await rasterise(doc, p.w, p.h, 4, (ctx) => drawTitle(ctx, { ...p, x: 0, y: 0 }, ink)), p.x, p.y, p.w, p.h);
      }
    }

    ops.push(popGraphicsState());
    page.node.addContentStream(doc.context.register(doc.context.contentStream(ops)));
  }
  return layout.pages.length;
}

export async function createHanziPdf(
  words: HanziWord[],
  ho: HanziOptions,
  paper: TemplateOptions,
  title: string
): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setTitle(title);
  doc.setCreator("PDF Note");
  await addHanziPages(doc, words, ho, paper, title);
  return doc.save();
}

export async function insertHanziPages(
  bytes: Uint8Array,
  index: number,
  words: HanziWord[],
  ho: HanziOptions,
  paper: TemplateOptions
): Promise<{ bytes: Uint8Array; count: number }> {
  const doc = await PDFDocument.load(bytes, { ignoreEncryption: true });
  const count = await addHanziPages(doc, words, ho, paper, undefined, index);
  return { bytes: await doc.save(), count };
}

// ─── Persist last settings / list ────────────────────────────────────
export function loadHanziState(): { options: HanziOptions; text: string } {
  try {
    const { traceCount: _old, ...o } = JSON.parse(localStorage.getItem("hanziOptions") ?? "{}");
    return { options: { ...DEFAULT_HANZI, ...o }, text: localStorage.getItem("hanziText") ?? "" };
  } catch {
    return { options: { ...DEFAULT_HANZI }, text: "" };
  }
}

export function saveHanziState(options: HanziOptions, text: string): void {
  localStorage.setItem("hanziOptions", JSON.stringify(options));
  localStorage.setItem("hanziText", text);
}
