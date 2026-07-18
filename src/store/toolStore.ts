import { create } from "zustand";

// ─── Tool & Shape types ───────────────────────────────────────────────
export type Tool = "pen" | "highlight" | "eraser" | "shape" | "text" | "select";
export type ShapeType = "rect" | "ellipse" | "line" | "arrow";

// Keyboard shortcut → CSS color  (keys 1-9)
export const COLOR_PALETTE: Record<string, string> = {
  "1": "#1e1e2e", // near-black
  "2": "#f38ba8", // red
  "3": "#89b4fa", // blue
  "4": "#f9e2af", // yellow
  "5": "#a6e3a1", // green
  "6": "#cba6f7", // purple
  "7": "#fab387", // orange
  "8": "#89dceb", // cyan
  "9": "#f5c2e7", // pink
};

export const COLOR_NAMES: Record<string, string> = {
  "#1e1e2e": "Black",
  "#f38ba8": "Red",
  "#89b4fa": "Blue",
  "#f9e2af": "Yellow",
  "#a6e3a1": "Green",
  "#cba6f7": "Purple",
  "#fab387": "Orange",
  "#89dceb": "Cyan",
  "#f5c2e7": "Pink",
};

export const TOOL_KEYS: Record<string, Tool> = {
  q: "pen",
  w: "highlight",
  e: "eraser",
  r: "shape",
  t: "text",
  v: "select",
};

export const TOOL_LABELS: Record<Tool, string> = {
  pen: "Pen",
  highlight: "Highlight",
  eraser: "Eraser",
  shape: "Shape",
  text: "Text",
  select: "Select",
};

export const TOOL_ICONS: Record<Tool, string> = {
  pen: "✏️",
  highlight: "🖊️",
  eraser: "⬜",
  shape: "📐",
  text: "T",
  select: "↖",
};

const SHAPE_CYCLE: ShapeType[] = ["rect", "ellipse", "line", "arrow"];
export const SHAPE_LABELS: Record<ShapeType, string> = {
  rect: "Rect",
  ellipse: "Ellipse",
  line: "Line",
  arrow: "Arrow",
};

const MAX_HISTORY = 50;

// ─── Store interface ──────────────────────────────────────────────────
interface ToolState {
  activeTool: Tool;
  previousTool: Tool; // restored when Space is released
  color: string;
  strokeWidth: number;
  shapeType: ShapeType;
  isPanning: boolean; // true while Space is held

  // ── Text tool specific ────────────────────────────────────────────
  textFontSize: number;   // font size for text annotations
  textBgColor: string;    // background color for text ("" = transparent)

  // Per-page undo/redo — each entry is a JSON.stringify(canvas.toJSON())
  undoStacks: Map<number, string[]>;
  redoStacks: Map<number, string[]>;

  // ── Tool actions ──────────────────────────────────────────────────
  setTool: (tool: Tool) => void;
  cycleTool: (key: string) => void; // handles R→cycle shapes
  startPanning: () => void;
  stopPanning: () => void;
  setColor: (color: string) => void;
  setColorByKey: (key: string) => void;
  setStrokeWidth: (w: number) => void;
  adjustStrokeWidth: (delta: number) => void;
  setShapeType: (s: ShapeType) => void;
  setTextFontSize: (size: number) => void;
  setTextBgColor: (color: string) => void;

  // ── History actions ───────────────────────────────────────────────
  /** Push a "before" snapshot to the undo stack (call before modifying canvas) */
  pushHistory: (pageNum: number, json: string) => void;
  /** Pop the most-recent undo state; returns it or null if empty */
  popUndo: (pageNum: number) => string | null;
  /** Pop the most-recent redo state */
  popRedo: (pageNum: number) => string | null;
  /** Push a state to the redo stack (call during undo) */
  pushRedo: (pageNum: number, json: string) => void;
  /** Clear redo stack (call whenever a new action is taken) */
  clearRedo: (pageNum: number) => void;
}

// ─── Store implementation ─────────────────────────────────────────────
export const useToolStore = create<ToolState>((set, get) => ({
  activeTool: "select",
  previousTool: "select",
  color: COLOR_PALETTE["3"], // blue default
  strokeWidth: 3,
  shapeType: "rect",
  isPanning: false,
  textFontSize: 18,
  textBgColor: "",
  undoStacks: new Map(),
  redoStacks: new Map(),

  setTool: (tool) =>
    set((s) => ({ activeTool: tool, previousTool: s.activeTool })),

  cycleTool: (key) => {
    const { activeTool, shapeType } = get();
    if (key === "r" && activeTool === "shape") {
      // Already on shape — cycle to next sub-type
      const idx = SHAPE_CYCLE.indexOf(shapeType);
      set({ shapeType: SHAPE_CYCLE[(idx + 1) % SHAPE_CYCLE.length] });
    } else if (TOOL_KEYS[key]) {
      set((s) => ({ activeTool: TOOL_KEYS[key], previousTool: s.activeTool }));
    }
  },

  startPanning: () =>
    set((s) => ({
      isPanning: true,
      previousTool: s.activeTool,
      activeTool: "select",
    })),

  stopPanning: () =>
    set((s) => ({
      isPanning: false,
      activeTool: s.previousTool,
    })),

  setColor: (color) => set({ color }),

  setColorByKey: (key) => {
    const c = COLOR_PALETTE[key];
    if (c) set({ color: c });
  },

  setStrokeWidth: (w) =>
    set({ strokeWidth: Math.min(50, Math.max(1, w)) }),

  adjustStrokeWidth: (delta) =>
    set((s) => ({
      strokeWidth: Math.min(50, Math.max(1, s.strokeWidth + delta)),
    })),

  setShapeType: (shapeType) => set({ shapeType }),

  setTextFontSize: (size) => set({ textFontSize: Math.min(120, Math.max(8, size)) }),

  setTextBgColor: (color) => set({ textBgColor: color }),

  pushHistory: (pageNum, json) =>
    set((s) => {
      const undoStacks = new Map(s.undoStacks);
      const prev = undoStacks.get(pageNum) ?? [];
      undoStacks.set(pageNum, [...prev, json].slice(-MAX_HISTORY));
      // New action clears redo
      const redoStacks = new Map(s.redoStacks);
      redoStacks.set(pageNum, []);
      return { undoStacks, redoStacks };
    }),

  popUndo: (pageNum) => {
    const stack = get().undoStacks.get(pageNum) ?? [];
    if (!stack.length) return null;
    const newStack = stack.slice(0, -1);
    const state = stack[stack.length - 1];
    set((s) => {
      const us = new Map(s.undoStacks);
      us.set(pageNum, newStack);
      return { undoStacks: us };
    });
    return state;
  },

  popRedo: (pageNum) => {
    const stack = get().redoStacks.get(pageNum) ?? [];
    if (!stack.length) return null;
    const newStack = stack.slice(0, -1);
    const state = stack[stack.length - 1];
    set((s) => {
      const rs = new Map(s.redoStacks);
      rs.set(pageNum, newStack);
      return { redoStacks: rs };
    });
    return state;
  },

  pushRedo: (pageNum, json) =>
    set((s) => {
      const redoStacks = new Map(s.redoStacks);
      const prev = redoStacks.get(pageNum) ?? [];
      redoStacks.set(pageNum, [...prev, json].slice(-MAX_HISTORY));
      return { redoStacks };
    }),

  clearRedo: (pageNum) =>
    set((s) => {
      const redoStacks = new Map(s.redoStacks);
      redoStacks.set(pageNum, []);
      return { redoStacks };
    }),
}));
