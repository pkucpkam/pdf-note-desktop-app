/**
 * pdfDocumentIO.ts — load & save PDFs with editable annotations.
 *
 * ## Save format
 * Annotations are written into the PDF in two forms:
 *
 *  1. As real PDF vector content (one extra content stream per page), so the
 *     file looks correct in ANY viewer (Acrobat, Edge, Chrome…). Text and any
 *     unknown object types are rasterised at 4× so Vietnamese text renders with
 *     the exact font chosen, without needing to embed font files.
 *  2. As the original fabric.js JSON, stored in the document catalog under
 *     /PdfNoteData, plus a per-page /PdfNoteAnnot record of what we appended.
 *
 * ## Load
 * If the file contains /PdfNoteData, the appended content streams and their
 * resources are stripped (giving the "base" PDF, exactly as before annotating)
 * and the JSON is restored into the canvases — so strokes stay editable across
 * sessions and saving again never bakes them twice.
 */
import {
  PDFDocument,
  PDFName,
  PDFArray,
  PDFDict,
  PDFRef,
  PDFRawStream,
  decodePDFRawStream,
  pushGraphicsState,
  popGraphicsState,
  concatTransformationMatrix,
  setGraphicsState,
  setFillingColor,
  setStrokingColor,
  setLineWidth,
  setLineCap,
  setLineJoin,
  LineCapStyle,
  LineJoinStyle,
  moveTo,
  lineTo,
  appendBezierCurve,
  closePath,
  fill,
  stroke,
  fillAndStroke,
  drawObject,
  rgb,
  type PDFOperator,
  type PDFPage,
} from "pdf-lib";
import {
  Color,
  Path,
  Rect,
  Ellipse,
  Line,
  Group,
  util,
  type FabricObject,
  type TMat2D,
} from "fabric";
import type { PDFDocumentProxy } from "pdfjs-dist";

const DATA_KEY = PDFName.of("PdfNoteData");
const ANNOT_KEY = PDFName.of("PdfNoteAnnot");
const MARKER = "/PdfNoteData";

// ─── Helpers ─────────────────────────────────────────────────────────
function containsAscii(bytes: Uint8Array, needle: string): boolean {
  const n = Array.from(needle, (c) => c.charCodeAt(0));
  const first = n[0];
  outer: for (let i = bytes.indexOf(first); i !== -1 && i <= bytes.length - n.length; i = bytes.indexOf(first, i + 1)) {
    for (let j = 1; j < n.length; j++) if (bytes[i + j] !== n[j]) continue outer;
    return true;
  }
  return false;
}

function contentRefs(page: PDFPage): string[] {
  const raw = page.node.get(PDFName.of("Contents"));
  if (raw instanceof PDFRef) return [raw.toString()];
  const arr = page.node.lookupMaybe(PDFName.of("Contents"), PDFArray);
  return arr ? arr.asArray().map((o) => o.toString()) : [];
}

// ─── Load ────────────────────────────────────────────────────────────
export interface PreparedDocument {
  /** The PDF without our baked annotation layer — what pdf.js renders */
  base: Uint8Array;
  /** Editable annotation JSON per 1-based page */
  pages: Map<number, string>;
}

export async function prepareForEditing(bytes: Uint8Array): Promise<PreparedDocument> {
  if (!containsAscii(bytes, MARKER)) return { base: bytes, pages: new Map() };

  try {
    const doc = await PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false });
    const ctx = doc.context;
    const pages = new Map<number, string>();

    // 1. Read the embedded JSON
    const dataRef = doc.catalog.get(DATA_KEY);
    const dataStream = dataRef ? ctx.lookup(dataRef) : undefined;
    if (dataStream instanceof PDFRawStream) {
      const text = new TextDecoder().decode(decodePDFRawStream(dataStream).decode());
      const parsed = JSON.parse(text) as { pages?: Record<string, unknown> };
      for (const [k, v] of Object.entries(parsed.pages ?? {})) pages.set(Number(k), JSON.stringify(v));
    }
    doc.catalog.delete(DATA_KEY);
    if (dataRef instanceof PDFRef) ctx.delete(dataRef);

    // 2. Strip the baked layer from every page
    for (const page of doc.getPages()) {
      const node = page.node;
      const rec = node.lookupMaybe(ANNOT_KEY, PDFDict);
      if (!rec) continue;

      const added = rec.lookupMaybe(PDFName.of("Contents"), PDFArray);
      if (added) {
        const remove = new Set(added.asArray().map((o) => o.toString()));
        const contents = node.lookupMaybe(PDFName.of("Contents"), PDFArray);
        if (contents) {
          const kept = contents.asArray().filter((o) => !remove.has(o.toString()));
          node.set(PDFName.of("Contents"), ctx.obj(kept));
        }
        for (const o of added.asArray()) if (o instanceof PDFRef) ctx.delete(o);
      }

      const resources = node.Resources();
      for (const kind of ["XObject", "ExtGState"]) {
        const names = rec.lookupMaybe(PDFName.of(kind), PDFArray);
        const dict = resources?.lookupMaybe(PDFName.of(kind), PDFDict);
        if (!names || !dict) continue;
        for (const name of names.asArray()) {
          if (!(name instanceof PDFName)) continue;
          const ref = dict.get(name);
          if (ref instanceof PDFRef) ctx.delete(ref);
          dict.delete(name);
        }
      }
      node.delete(ANNOT_KEY);
    }

    const base = await doc.save({ useObjectStreams: false });
    return { base, pages };
  } catch (err) {
    console.error("[pdfDocumentIO] failed to read embedded annotations, opening as plain PDF", err);
    return { base: bytes, pages: new Map() };
  }
}

// ─── Save ────────────────────────────────────────────────────────────
interface PageWriter {
  doc: PDFDocument;
  page: PDFPage;
  ops: PDFOperator[];
  xobjects: PDFName[];
  gstates: PDFName[];
  gsCache: Map<string, PDFName>;
}

function parseColor(c: unknown): { r: number; g: number; b: number; a: number } | null {
  if (typeof c !== "string" || !c || c === "transparent" || c === "none") return null;
  const [r, g, b, a] = new Color(c).getSource();
  if (a === 0) return null;
  return { r: r / 255, g: g / 255, b: b / 255, a };
}

function graphicsState(w: PageWriter, fillA: number, strokeA: number): PDFOperator[] {
  if (fillA >= 0.999 && strokeA >= 0.999) return [];
  const key = `${fillA.toFixed(3)}|${strokeA.toFixed(3)}`;
  let name = w.gsCache.get(key);
  if (!name) {
    name = w.page.node.newExtGState("GS", w.doc.context.obj({ Type: "ExtGState", ca: fillA, CA: strokeA }));
    w.gsCache.set(key, name);
    w.gstates.push(name);
  }
  return [setGraphicsState(name)];
}

const tp = (m: TMat2D, x: number, y: number): [number, number] => [
  m[0] * x + m[2] * y + m[4],
  m[1] * x + m[3] * y + m[5],
];

/** Path construction ops for a fabric object, in page (viewport) coordinates */
function geometryOps(obj: FabricObject, m: TMat2D): PDFOperator[] | null {
  const ops: PDFOperator[] = [];
  const M = (x: number, y: number) => ops.push(moveTo(...tp(m, x, y)));
  const L = (x: number, y: number) => ops.push(lineTo(...tp(m, x, y)));
  const C = (a: number, b: number, c: number, d: number, e: number, f: number) =>
    ops.push(appendBezierCurve(...tp(m, a, b), ...tp(m, c, d), ...tp(m, e, f)));

  if (obj instanceof Path) {
    const ox = obj.pathOffset.x;
    const oy = obj.pathOffset.y;
    let cx = 0, cy = 0, sx = 0, sy = 0;
    for (const seg of obj.path as unknown as (string | number)[][]) {
      const cmd = String(seg[0]).toUpperCase();
      const n = seg.slice(1).map(Number);
      if (cmd === "M") { cx = sx = n[0] - ox; cy = sy = n[1] - oy; M(cx, cy); }
      else if (cmd === "L") { cx = n[0] - ox; cy = n[1] - oy; L(cx, cy); }
      else if (cmd === "C") {
        C(n[0] - ox, n[1] - oy, n[2] - ox, n[3] - oy, n[4] - ox, n[5] - oy);
        cx = n[4] - ox; cy = n[5] - oy;
      } else if (cmd === "Q") {
        const qx = n[0] - ox, qy = n[1] - oy, ex = n[2] - ox, ey = n[3] - oy;
        C(cx + (2 / 3) * (qx - cx), cy + (2 / 3) * (qy - cy), ex + (2 / 3) * (qx - ex), ey + (2 / 3) * (qy - ey), ex, ey);
        cx = ex; cy = ey;
      } else if (cmd === "Z") { ops.push(closePath()); cx = sx; cy = sy; }
    }
    return ops;
  }
  if (obj instanceof Rect) {
    const w = obj.width / 2, h = obj.height / 2;
    M(-w, -h); L(w, -h); L(w, h); L(-w, h); ops.push(closePath());
    return ops;
  }
  if (obj instanceof Ellipse) {
    const rx = obj.rx, ry = obj.ry, k = 0.5522847498;
    M(rx, 0);
    C(rx, ry * k, rx * k, ry, 0, ry);
    C(-rx * k, ry, -rx, ry * k, -rx, 0);
    C(-rx, -ry * k, -rx * k, -ry, 0, -ry);
    C(rx * k, -ry, rx, -ry * k, rx, 0);
    ops.push(closePath());
    return ops;
  }
  if (obj instanceof Line) {
    const p = obj.calcLinePoints();
    M(p.x1, p.y1); L(p.x2, p.y2);
    return ops;
  }
  return null;
}

const CAP: Record<string, LineCapStyle> = { butt: LineCapStyle.Butt, round: LineCapStyle.Round, square: LineCapStyle.Projecting };
const JOIN: Record<string, LineJoinStyle> = { miter: LineJoinStyle.Miter, round: LineJoinStyle.Round, bevel: LineJoinStyle.Bevel };

async function writeObject(w: PageWriter, obj: FabricObject): Promise<void> {
  if (!obj.visible || (obj.opacity ?? 1) <= 0) return;

  if (obj instanceof Group) {
    for (const child of obj.getObjects()) await writeObject(w, child);
    return;
  }

  const m = obj.calcTransformMatrix();
  const geo = geometryOps(obj, m);
  if (geo) {
    const op = obj.opacity ?? 1;
    const f = obj instanceof Line ? null : parseColor(obj.fill);
    const s = obj.strokeWidth > 0 ? parseColor(obj.stroke) : null;
    if (!f && !s) return;
    const scale = Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2]));
    const lw = obj.strokeWidth * (obj.strokeUniform ? 1 : scale);
    const out: PDFOperator[] = [pushGraphicsState()];
    out.push(...graphicsState(w, f ? f.a * op : 1, s ? s.a * op : 1));
    if (f) out.push(setFillingColor(rgb(f.r, f.g, f.b)));
    if (s) {
      out.push(
        setStrokingColor(rgb(s.r, s.g, s.b)),
        setLineWidth(lw),
        setLineCap(CAP[obj.strokeLineCap] ?? LineCapStyle.Butt),
        setLineJoin(JOIN[obj.strokeLineJoin] ?? LineJoinStyle.Miter)
      );
    }
    out.push(...geo, f && s ? fillAndStroke() : f ? fill() : stroke(), popGraphicsState());
    w.ops.push(...out);
    return;
  }

  // Text & anything else: rasterise at 4× (exact font, full Unicode)
  const br = obj.getBoundingRect();
  if (br.width < 0.5 || br.height < 0.5) return;
  const mult = 4;
  const pad = 2;
  const W = Math.ceil((br.width + pad * 2) * mult);
  const H = Math.ceil((br.height + pad * 2) * mult);
  const c = document.createElement("canvas");
  c.width = W;
  c.height = H;
  const ctx = c.getContext("2d")!;
  ctx.scale(mult, mult);
  ctx.translate(pad - br.left, pad - br.top);
  obj.objectCaching = false;
  obj.render(ctx);
  const blob = await new Promise<Blob | null>((res) => c.toBlob(res, "image/png"));
  if (!blob) return;
  const img = await w.doc.embedPng(new Uint8Array(await blob.arrayBuffer()));
  const name = w.page.node.newXObject("PNImg", img.ref);
  w.xobjects.push(name);
  const left = br.left - pad, top = br.top - pad;
  const ww = W / mult, hh = H / mult;
  w.ops.push(pushGraphicsState(), concatTransformationMatrix(ww, 0, 0, -hh, left, top + hh), drawObject(name), popGraphicsState());
}

function invert(t: number[]): number[] {
  const [a, b, c, d, e, f] = t;
  const det = a * d - b * c;
  return [d / det, -b / det, -c / det, a / det, (c * f - d * e) / det, (b * e - a * f) / det];
}

/**
 * Build the PDF to write to disk: `base` + baked annotation layer + embedded JSON.
 * `pages` maps 1-based page number → fabric JSON.
 */
export async function buildAnnotatedPdf(
  base: Uint8Array,
  pages: Map<number, string>,
  pdfjsDoc: PDFDocumentProxy
): Promise<Uint8Array> {
  const doc = await PDFDocument.load(base, { ignoreEncryption: true });
  const pdfPages = doc.getPages();
  const data: Record<string, unknown> = {};

  for (const [pageNum, json] of [...pages].sort((a, b) => a[0] - b[0])) {
    const page = pdfPages[pageNum - 1];
    if (!page) continue;
    const parsed = JSON.parse(json) as { objects?: unknown[] };
    if (!parsed.objects?.length) continue;
    data[pageNum] = parsed;

    // fabric scene coords == pdf.js viewport coords at scale 1 (handles crop
    // box offsets and /Rotate). Map them back to PDF user space.
    const vp = (await pdfjsDoc.getPage(pageNum)).getViewport({ scale: 1 });
    const inv = invert(vp.transform);

    const objects = (await util.enlivenObjects(parsed.objects as object[])) as FabricObject[];
    const before = new Set(contentRefs(page));
    page.node.normalize();

    const w: PageWriter = { doc, page, ops: [], xobjects: [], gstates: [], gsCache: new Map() };
    w.ops.push(pushGraphicsState(), concatTransformationMatrix(inv[0], inv[1], inv[2], inv[3], inv[4], inv[5]));
    for (const obj of objects) await writeObject(w, obj);
    w.ops.push(popGraphicsState());

    const streamRef = doc.context.register(doc.context.contentStream(w.ops));
    page.node.addContentStream(streamRef);

    const addedRefs: PDFRef[] = [];
    const contents = page.node.lookupMaybe(PDFName.of("Contents"), PDFArray);
    for (const o of contents?.asArray() ?? []) {
      if (o instanceof PDFRef && !before.has(o.toString())) addedRefs.push(o);
    }
    page.node.set(
      ANNOT_KEY,
      doc.context.obj({ Contents: addedRefs, XObject: w.xobjects, ExtGState: w.gstates })
    );
  }

  const payload = JSON.stringify({ app: "pdf-note", version: 1, pages: data });
  doc.catalog.set(DATA_KEY, doc.context.register(doc.context.flateStream(payload)));
  doc.setModificationDate(new Date());
  // No object streams: keeps the /PdfNoteData marker greppable for fast detection on open.
  return doc.save({ useObjectStreams: false });
}
