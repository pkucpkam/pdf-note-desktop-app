import { getStroke } from "perfect-freehand";
import { Path, Rect, Ellipse, Line } from "fabric";
import type { FabricObject } from "fabric";
import type { ShapeType } from "../store/toolStore";

// ─── Perfect-freehand → SVG path string ──────────────────────────────
/**
 * Convert perfect-freehand's output (array of [x, y] outline points)
 * to an SVG path string using quadratic bezier curves for smoothness.
 */
export function svgPathFromStroke(stroke: number[][]): string {
  if (stroke.length < 2) return "";
  const [first, ...rest] = stroke;
  const parts: string[] = [
    `M ${first[0].toFixed(1)} ${first[1].toFixed(1)}`,
  ];
  for (let i = 0; i < rest.length - 1; i++) {
    const [x0, y0] = rest[i];
    const [x1, y1] = rest[i + 1];
    parts.push(
      `Q ${x0.toFixed(1)} ${y0.toFixed(1)} ${((x0 + x1) / 2).toFixed(1)} ${((y0 + y1) / 2).toFixed(1)}`
    );
  }
  const last = rest[rest.length - 1];
  parts.push(`L ${last[0].toFixed(1)} ${last[1].toFixed(1)} Z`);
  return parts.join(" ");
}

// ─── Pen outline (perfect-freehand, variable width) ──────────────────
/**
 * Points are [x, y, pressure]. With a stylus we use the real pressure; with a
 * mouse/finger (`simulate = true`) perfect-freehand derives it from velocity.
 */
export function penOutline(
  points: number[][],
  size: number,
  simulate: boolean,
  last: boolean
): string {
  const outline = getStroke(points, {
    size: size * 2.2,
    thinning: simulate ? 0.45 : 0.6,
    smoothing: 0.55,
    streamline: simulate ? 0.5 : 0.35,
    simulatePressure: simulate,
    last,
  });
  return svgPathFromStroke(outline);
}

export function buildPenPath(
  points: number[][],
  size: number,
  color: string,
  simulate: boolean
): Path {
  const d = penOutline(points, size, simulate, true) || "M 0 0";
  return new Path(d, {
    fill: color,
    stroke: "",
    strokeWidth: 0,
    objectCaching: true,
  });
}

// ─── Highlight path (thick round stroke, translucent) ────────────────
export const HIGHLIGHT_OPACITY = 0.38;

export function highlightPathData(points: number[][]): string {
  if (!points.length) return "M 0 0";
  if (points.length === 1) {
    const [x, y] = points[0];
    return `M ${x.toFixed(1)} ${y.toFixed(1)} L ${(x + 0.1).toFixed(1)} ${y.toFixed(1)}`;
  }
  return points
    .map(([x, y], i) => `${i === 0 ? "M" : "L"} ${x.toFixed(1)} ${y.toFixed(1)}`)
    .join(" ");
}

export function buildHighlightPath(points: number[][], width: number, color: string): Path {
  return new Path(highlightPathData(points), {
    fill: "",
    stroke: color,
    strokeWidth: width,
    strokeLineCap: "round" as CanvasLineCap,
    strokeLineJoin: "round" as CanvasLineJoin,
    opacity: HIGHLIGHT_OPACITY,
  });
}

// ─── Snap a point to the nearest 15° angle from start ────────────────
export function snapToAngle(
  sx: number,
  sy: number,
  ex: number,
  ey: number
): { x: number; y: number } {
  const angle = Math.atan2(ey - sy, ex - sx);
  const step = Math.PI / 12; // 15°
  const snapped = Math.round(angle / step) * step;
  const dist = Math.hypot(ex - sx, ey - sy);
  return {
    x: sx + Math.cos(snapped) * dist,
    y: sy + Math.sin(snapped) * dist,
  };
}

// ─── Create a preview/final shape object ─────────────────────────────
export function buildShape(
  sx: number,
  sy: number,
  ex: number,
  ey: number,
  shapeType: ShapeType,
  color: string,
  strokeWidth: number,
  shiftHeld: boolean,
  selectable: boolean
): FabricObject {
  const base = {
    fill: "transparent",
    stroke: color,
    strokeWidth,
    selectable,
    evented: selectable,
    hasControls: selectable,
    strokeUniform: true,
  };

  let endX = ex;
  let endY = ey;

  // ── Rect ────────────────────────────────────────────────────────
  if (shapeType === "rect") {
    let w = Math.abs(ex - sx);
    let h = Math.abs(ey - sy);
    if (shiftHeld) w = h = Math.min(w, h);
    return new Rect({
      left: ex >= sx ? sx : sx - w,
      top: ey >= sy ? sy : sy - h,
      width: w,
      height: h,
      ...base,
    });
  }

  // ── Ellipse ─────────────────────────────────────────────────────
  if (shapeType === "ellipse") {
    let rx = Math.abs(ex - sx) / 2;
    let ry = Math.abs(ey - sy) / 2;
    if (shiftHeld) rx = ry = Math.min(rx, ry);
    return new Ellipse({
      left: ex >= sx ? sx : sx - rx * 2,
      top: ey >= sy ? sy : sy - ry * 2,
      rx,
      ry,
      ...base,
    });
  }

  // ── Line & Arrow — apply angle snap ─────────────────────────────
  if (shiftHeld) {
    const snapped = snapToAngle(sx, sy, ex, ey);
    endX = snapped.x;
    endY = snapped.y;
  }

  if (shapeType === "line") {
    return new Line([sx, sy, endX, endY], {
      stroke: color,
      strokeWidth,
      selectable,
      evented: selectable,
      hasControls: selectable,
      fill: "transparent",
      strokeUniform: true,
    });
  }

  // ── Arrow (Path: line + open arrowhead) ─────────────────────────
  const angle = Math.atan2(endY - sy, endX - sx);
  const headLen = Math.max(strokeWidth * 4, 14);
  const headA = Math.PI / 6; // 30°
  const ax1 = endX - headLen * Math.cos(angle - headA);
  const ay1 = endY - headLen * Math.sin(angle - headA);
  const ax2 = endX - headLen * Math.cos(angle + headA);
  const ay2 = endY - headLen * Math.sin(angle + headA);

  const d = [
    `M ${sx.toFixed(1)} ${sy.toFixed(1)}`,
    `L ${endX.toFixed(1)} ${endY.toFixed(1)}`,
    `M ${ax1.toFixed(1)} ${ay1.toFixed(1)}`,
    `L ${endX.toFixed(1)} ${endY.toFixed(1)}`,
    `L ${ax2.toFixed(1)} ${ay2.toFixed(1)}`,
  ].join(" ");

  return new Path(d, {
    fill: "transparent",
    stroke: color,
    strokeWidth,
    strokeLineCap: "round" as CanvasLineCap,
    strokeLineJoin: "round" as CanvasLineJoin,
    selectable,
    evented: selectable,
    hasControls: selectable,
    strokeUniform: true,
  });
}
