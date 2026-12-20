import { create } from "zustand";

// ─── Tool & Shape types ───────────────────────────────────────────────
export type Tool = "pen" | "highlight" | "eraser" | "shape" | "text" | "select" | "hand";
export type ShapeType = "rect" | "ellipse" | "line" | "arrow";

// Keyboard shortcut → CSS color  (keys 1-9)
export const COLOR_PALETTE: Record<string, string> = {
  "1": "#1e1e2e", // near-black
  "2": "#e64553", // red
  "3": "#1e66f5", // blue
  "4": "#f9e2af", // yellow
  "5": "#40a02b", // green
  "6": "#8839ef", // purple
  "7": "#fe640b", // orange
  "8": "#04a5e5", // cyan
  "9": "#ea76cb", // pink
};

export const HIGHLIGHT_PALETTE = ["#ffe066", "#a6e3a1", "#ffb3d1", "#9fd3ff", "#ffc078", "#d0bfff"];

export const TOOL_KEYS: Record<string, Tool> = {
  q: "pen",
  w: "highlight",
  e: "eraser",
  r: "shape",
  t: "text",
  v: "select",
  h: "hand",
};

export const TOOL_LABELS: Record<Tool, string> = {
  pen: "Bút",
  highlight: "Dạ quang",
  eraser: "Tẩy",
  shape: "Hình",
  text: "Chữ",
  select: "Chọn",
  hand: "Kéo trang",
};

export const TOOL_ICONS: Record<Tool, string> = {
  pen: "✏️",
  highlight: "🖍️",
  eraser: "🧽",
  shape: "📐",
  text: "T",
  select: "↖",
  hand: "✋",
};

/** Tools that create ink — these never pick existing objects as targets. */
export const DRAWING_TOOLS: Tool[] = ["pen", "highlight", "eraser", "shape"];

const SHAPE_CYCLE: ShapeType[] = ["rect", "ellipse", "line", "arrow"];
export const SHAPE_LABELS: Record<ShapeType, string> = {
  rect: "Chữ nhật",
  ellipse: "Elip",
  line: "Đường thẳng",
  arrow: "Mũi tên",
};

export interface TextStyle {
  fontFamily: string;
  fontSize: number;
  bold: boolean;
  italic: boolean;
  underline: boolean;
  color: string;
  bgColor: string; // "" = transparent
}

// ─── Store interface ──────────────────────────────────────────────────
interface ToolState {
  activeTool: Tool;
  color: string;
  highlightColor: string;
  strokeWidth: number;
  highlightWidth: number;
  eraserSize: number;
  shapeType: ShapeType;
  /** true while Space is held — temporary hand tool */
  isPanning: boolean;
  /**
   * When false (default), touch/finger input never draws: it scrolls and
   * pinch-zooms instead, so only the stylus (or mouse) writes. This is the
   * "palm rejection" mode of note-taking apps.
   */
  fingerDrawing: boolean;

  text: TextStyle;

  setTool: (tool: Tool) => void;
  cycleTool: (key: string) => void;
  startPanning: () => void;
  stopPanning: () => void;
  setColor: (color: string) => void;
  setHighlightColor: (color: string) => void;
  setColorByKey: (key: string) => void;
  adjustSize: (delta: number) => void;
  setStrokeWidth: (w: number) => void;
  setHighlightWidth: (w: number) => void;
  setEraserSize: (w: number) => void;
  setShapeType: (s: ShapeType) => void;
  setFingerDrawing: (v: boolean) => void;
  /** Update the text style defaults (does NOT touch the canvas) */
  setTextStyle: (patch: Partial<TextStyle>) => void;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

const savedFinger = typeof localStorage !== "undefined" && localStorage.getItem("fingerDrawing") === "1";
const savedText = (() => {
  try {
    const raw = localStorage.getItem("textStyle");
    return raw ? (JSON.parse(raw) as Partial<TextStyle>) : {};
  } catch {
    return {};
  }
})();

export const useToolStore = create<ToolState>((set, get) => ({
  activeTool: "pen",
  color: COLOR_PALETTE["1"],
  highlightColor: HIGHLIGHT_PALETTE[0],
  strokeWidth: 2,
  highlightWidth: 14,
  eraserSize: 10,
  shapeType: "rect",
  isPanning: false,
  fingerDrawing: savedFinger,
  text: {
    fontFamily: "Arial",
    fontSize: 18,
    bold: false,
    italic: false,
    underline: false,
    color: COLOR_PALETTE["1"],
    bgColor: "",
    ...savedText,
  },

  setTool: (tool) => set({ activeTool: tool }),

  cycleTool: (key) => {
    const { activeTool, shapeType } = get();
    if (key === "r" && activeTool === "shape") {
      const idx = SHAPE_CYCLE.indexOf(shapeType);
      set({ shapeType: SHAPE_CYCLE[(idx + 1) % SHAPE_CYCLE.length] });
    } else if (TOOL_KEYS[key]) {
      set({ activeTool: TOOL_KEYS[key] });
    }
  },

  startPanning: () => set({ isPanning: true }),
  stopPanning: () => set({ isPanning: false }),

  setColor: (color) => set({ color }),
  setHighlightColor: (highlightColor) => set({ highlightColor }),

  setColorByKey: (key) => {
    const c = COLOR_PALETTE[key];
    if (!c) return;
    const tool = get().activeTool;
    if (tool === "text") get().setTextStyle({ color: c });
    else if (tool === "highlight") {
      const h = HIGHLIGHT_PALETTE[Number(key) - 1];
      if (h) set({ highlightColor: h });
    } else set({ color: c });
  },

  adjustSize: (delta) => {
    const { activeTool } = get();
    if (activeTool === "eraser") get().setEraserSize(get().eraserSize + delta * 2);
    else if (activeTool === "highlight") get().setHighlightWidth(get().highlightWidth + delta * 2);
    else if (activeTool === "text") get().setTextStyle({ fontSize: get().text.fontSize + delta * 2 });
    else get().setStrokeWidth(get().strokeWidth + delta);
  },

  setStrokeWidth: (w) => set({ strokeWidth: clamp(w, 1, 30) }),
  setHighlightWidth: (w) => set({ highlightWidth: clamp(w, 4, 60) }),
  setEraserSize: (w) => set({ eraserSize: clamp(w, 2, 80) }),
  setShapeType: (shapeType) => set({ shapeType }),

  setFingerDrawing: (v) => {
    localStorage.setItem("fingerDrawing", v ? "1" : "0");
    set({ fingerDrawing: v });
  },

  setTextStyle: (patch) => {
    const next = { ...get().text, ...patch };
    next.fontSize = clamp(next.fontSize, 6, 200);
    localStorage.setItem("textStyle", JSON.stringify(next));
    set({ text: next });
  },
}));
