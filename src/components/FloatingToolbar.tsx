import React, { useMemo } from "react";
import {
  useToolStore,
  TOOL_LABELS,
  TOOL_ICONS,
  SHAPE_LABELS,
  COLOR_PALETTE,
  HIGHLIGHT_PALETTE,
  type Tool,
  type ShapeType,
} from "../store/toolStore";
import { useHistoryStore } from "../store/historyStore";
import { getAvailableFonts, cssFontFamily } from "../lib/fonts";
import { updateTextStyle } from "../lib/textStyle";
import { undo, redo } from "../hooks/useKeyboardShortcuts";

const panel =
  "flex items-center gap-3 px-3 py-1.5 rounded-xl bg-surface-900/95 backdrop-blur border border-white/10 shadow-xl shadow-black/50";

const Divider = () => <div className="w-px h-6 bg-white/10 flex-shrink-0" />;

const IconBtn: React.FC<{
  onClick: () => void;
  title: string;
  active?: boolean;
  disabled?: boolean;
  children: React.ReactNode;
  className?: string;
}> = ({ onClick, title, active, disabled, children, className = "" }) => (
  <button
    type="button"
    onClick={onClick}
    title={title}
    disabled={disabled}
    className={`min-w-7 h-7 px-1.5 rounded-md flex items-center justify-center text-sm transition-colors cursor-pointer select-none
      ${active ? "bg-accent-400 text-surface-950 font-bold" : "text-white/60 hover:text-white hover:bg-white/10"}
      ${disabled ? "opacity-30 pointer-events-none" : ""} ${className}`}
  >
    {children}
  </button>
);

// ─── Tool button ─────────────────────────────────────────────────────
function ToolBtn({ tool, hotkey }: { tool: Tool; hotkey: string }) {
  const activeTool = useToolStore((s) => s.activeTool);
  const isPanning = useToolStore((s) => s.isPanning);
  const setTool = useToolStore((s) => s.setTool);
  const active = isPanning ? tool === "hand" : activeTool === tool;
  return (
    <button
      type="button"
      onClick={() => setTool(tool)}
      title={`${TOOL_LABELS[tool]} (${hotkey.toUpperCase()})`}
      className={`relative flex flex-col items-center gap-0.5 w-10 py-1.5 rounded-lg text-xs font-medium transition-all duration-100 cursor-pointer select-none
        ${active ? "bg-accent-400 text-surface-950 shadow-md shadow-accent-400/30" : "text-white/55 hover:text-white hover:bg-white/10"}`}
    >
      <span className="text-sm leading-none font-serif">{TOOL_ICONS[tool]}</span>
      <kbd className={`text-[9px] font-mono ${active ? "text-surface-950/70" : "text-white/30"}`}>{hotkey.toUpperCase()}</kbd>
    </button>
  );
}

// ─── Color swatches ──────────────────────────────────────────────────
const Swatches: React.FC<{ colors: string[]; value: string; onChange: (c: string) => void }> = ({
  colors,
  value,
  onChange,
}) => (
  <div className="flex items-center gap-2">
    {colors.map((c, i) => (
      <button
        key={c}
        type="button"
        onClick={() => onChange(c)}
        title={`${c} (${i + 1})`}
        className={`w-5 h-5 rounded-full transition-all duration-100 cursor-pointer flex-shrink-0 border border-white/15
          ${value.toLowerCase() === c.toLowerCase() ? "ring-2 ring-offset-2 ring-offset-surface-900 ring-white scale-110" : "hover:scale-110"}`}
        style={{ background: c }}
      />
    ))}
    <label
      title="Màu tuỳ chỉnh"
      className="w-5 h-5 rounded-full cursor-pointer flex-shrink-0 border border-white/20 overflow-hidden relative"
      style={{ background: "conic-gradient(#f38ba8, #fab387, #f9e2af, #a6e3a1, #89dceb, #89b4fa, #cba6f7, #f38ba8)" }}
    >
      <input type="color" value={value || "#000000"} onChange={(e) => onChange(e.target.value)} className="opacity-0 absolute inset-0 cursor-pointer" />
    </label>
  </div>
);

// ─── Size control ────────────────────────────────────────────────────
const SizeControl: React.FC<{ value: number; min: number; max: number; onChange: (v: number) => void; dot?: string; title: string }> = ({
  value,
  min,
  max,
  onChange,
  dot = "rgba(255,255,255,0.75)",
  title,
}) => (
  <div className="flex items-center gap-2" title={`${title} ([ / ])`}>
    <div className="w-7 h-7 flex items-center justify-center">
      <div className="rounded-full" style={{ width: Math.min(26, Math.max(3, value)), height: Math.min(26, Math.max(3, value)), background: dot }} />
    </div>
    <input
      type="range"
      min={min}
      max={max}
      value={value}
      onChange={(e) => onChange(Number(e.target.value))}
      className="w-24 accent-[#89b4fa]"
    />
    <span className="text-[10px] font-mono text-white/40 w-5 text-right tabular-nums">{value}</span>
  </div>
);

// ─── Per-tool option rows ────────────────────────────────────────────
function PenOptions() {
  const { color, setColor, strokeWidth, setStrokeWidth } = useToolStore();
  return (
    <div className={panel}>
      <Swatches colors={Object.values(COLOR_PALETTE)} value={color} onChange={setColor} />
      <Divider />
      <SizeControl value={strokeWidth} min={1} max={20} onChange={setStrokeWidth} dot={color} title="Độ dày nét" />
    </div>
  );
}

function HighlightOptions() {
  const { highlightColor, setHighlightColor, highlightWidth, setHighlightWidth } = useToolStore();
  return (
    <div className={panel}>
      <Swatches colors={HIGHLIGHT_PALETTE} value={highlightColor} onChange={setHighlightColor} />
      <Divider />
      <SizeControl value={highlightWidth} min={4} max={48} onChange={setHighlightWidth} dot={highlightColor} title="Độ rộng" />
      <span className="text-[10px] text-white/30">Giữ Shift để kẻ thẳng</span>
    </div>
  );
}

function EraserOptions() {
  const { eraserSize, setEraserSize } = useToolStore();
  return (
    <div className={panel}>
      <span className="text-xs text-white/50">Tẩy theo nét</span>
      <Divider />
      <SizeControl value={eraserSize} min={4} max={60} onChange={setEraserSize} title="Cỡ tẩy" />
    </div>
  );
}

function ShapeOptions() {
  const { color, setColor, strokeWidth, setStrokeWidth, shapeType, setShapeType } = useToolStore();
  const icons: Record<ShapeType, string> = { rect: "▭", ellipse: "◯", line: "╱", arrow: "↗" };
  return (
    <div className={panel}>
      <div className="flex gap-0.5">
        {(Object.keys(SHAPE_LABELS) as ShapeType[]).map((s) => (
          <IconBtn key={s} onClick={() => setShapeType(s)} title={`${SHAPE_LABELS[s]} (R để đổi)`} active={shapeType === s}>
            {icons[s]}
          </IconBtn>
        ))}
      </div>
      <Divider />
      <Swatches colors={Object.values(COLOR_PALETTE)} value={color} onChange={setColor} />
      <Divider />
      <SizeControl value={strokeWidth} min={1} max={20} onChange={setStrokeWidth} dot={color} title="Độ dày nét" />
    </div>
  );
}

const FONT_SIZES = [8, 10, 12, 14, 16, 18, 20, 24, 28, 32, 40, 48, 64, 72, 96];

function TextOptions() {
  const text = useToolStore((s) => s.text);
  const fonts = useMemo(() => getAvailableFonts(), []);
  const groups = useMemo(() => {
    const g = new Map<string, typeof fonts>();
    for (const f of fonts) g.set(f.group, [...(g.get(f.group) ?? []), f]);
    return [...g];
  }, [fonts]);
  const known = fonts.some((f) => f.family === text.fontFamily);

  // Keep focus on the text being edited when using the toolbar
  const keep = (e: React.MouseEvent) => e.preventDefault();

  return (
    <div className="flex flex-col items-center gap-1.5">
      <div className={panel} onMouseDown={keep}>
        <select
          value={text.fontFamily}
          onChange={(e) => updateTextStyle({ fontFamily: e.target.value })}
          onMouseDown={(e) => e.stopPropagation()}
          title="Phông chữ"
          className="h-7 w-44 px-2 rounded-md bg-black/30 border border-white/10 text-sm text-white outline-none cursor-pointer"
          style={{ fontFamily: cssFontFamily(text.fontFamily) }}
        >
          {!known && <option value={text.fontFamily}>{text.fontFamily}</option>}
          {groups.map(([group, list]) => (
            <optgroup key={group} label={group}>
              {list.map((f) => (
                <option key={f.family} value={f.family} style={{ fontFamily: cssFontFamily(f.family) }}>
                  {f.label}
                </option>
              ))}
            </optgroup>
          ))}
        </select>

        <div className="flex items-center gap-0.5">
          <IconBtn onClick={() => updateTextStyle({ fontSize: text.fontSize - 2 })} title="Nhỏ hơn ([)">−</IconBtn>
          <input
            list="pdfnote-font-sizes"
            value={text.fontSize}
            onChange={(e) => {
              const v = Number(e.target.value);
              if (v > 0) updateTextStyle({ fontSize: v });
            }}
            onMouseDown={(e) => e.stopPropagation()}
            className="w-11 h-7 text-center rounded-md bg-black/30 border border-white/10 text-sm text-white outline-none tabular-nums"
            title="Cỡ chữ"
          />
          <datalist id="pdfnote-font-sizes">
            {FONT_SIZES.map((s) => <option key={s} value={s} />)}
          </datalist>
          <IconBtn onClick={() => updateTextStyle({ fontSize: text.fontSize + 2 })} title="Lớn hơn (])">+</IconBtn>
        </div>

        <Divider />
        <div className="flex gap-0.5">
          <IconBtn onClick={() => updateTextStyle({ bold: !text.bold })} title="Đậm" active={text.bold} className="font-bold">B</IconBtn>
          <IconBtn onClick={() => updateTextStyle({ italic: !text.italic })} title="Nghiêng" active={text.italic} className="italic font-serif">I</IconBtn>
          <IconBtn onClick={() => updateTextStyle({ underline: !text.underline })} title="Gạch chân" active={text.underline} className="underline">U</IconBtn>
        </div>
      </div>

      <div className={panel} onMouseDown={keep}>
        <span className="text-[10px] uppercase tracking-wider text-white/35">Chữ</span>
        <Swatches colors={Object.values(COLOR_PALETTE)} value={text.color} onChange={(c) => updateTextStyle({ color: c })} />
        <Divider />
        <span className="text-[10px] uppercase tracking-wider text-white/35">Nền</span>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => updateTextStyle({ bgColor: "" })}
            title="Không nền"
            className={`w-5 h-5 rounded-full cursor-pointer border border-white/20 relative overflow-hidden ${text.bgColor === "" ? "ring-2 ring-offset-2 ring-offset-surface-900 ring-white" : ""}`}
            style={{ background: "#2a2a3e" }}
          >
            <span className="absolute left-1/2 top-[-2px] h-6 w-[1.5px] bg-danger rotate-45" />
          </button>
          <Swatches colors={HIGHLIGHT_PALETTE.slice(0, 5)} value={text.bgColor} onChange={(c) => updateTextStyle({ bgColor: c })} />
        </div>
      </div>
    </div>
  );
}

// ─── Floating Toolbar ────────────────────────────────────────────────
export default function FloatingToolbar({ visible }: { visible: boolean }) {
  const activeTool = useToolStore((s) => s.activeTool);
  const isPanning = useToolStore((s) => s.isPanning);
  const fingerDrawing = useToolStore((s) => s.fingerDrawing);
  const setFingerDrawing = useToolStore((s) => s.setFingerDrawing);
  const canUndo = useHistoryStore((s) => s.undo.length > 0);
  const canRedo = useHistoryStore((s) => s.redo.length > 0);

  if (!visible) return null;

  const toolsRow: [Tool, string][] = [
    ["pen", "q"],
    ["highlight", "w"],
    ["eraser", "e"],
    ["shape", "r"],
    ["text", "t"],
    ["select", "v"],
    ["hand", "h"],
  ];

  const tool = isPanning ? "hand" : activeTool;

  return (
    <div className="fixed bottom-8 left-1/2 -translate-x-1/2 z-50 flex flex-col items-center gap-1.5 animate-slide-up">
      {tool === "pen" && <PenOptions />}
      {tool === "highlight" && <HighlightOptions />}
      {tool === "eraser" && <EraserOptions />}
      {tool === "shape" && <ShapeOptions />}
      {tool === "text" && <TextOptions />}

      <div className="flex items-center gap-0.5 px-2 py-1.5 rounded-2xl bg-surface-900/95 backdrop-blur border border-white/10 shadow-2xl shadow-black/60">
        {toolsRow.map(([t, key]) => <ToolBtn key={t} tool={t} hotkey={key} />)}

        <div className="w-px h-7 bg-white/10 mx-1.5 flex-shrink-0" />

        <IconBtn onClick={() => undo()} title="Hoàn tác (Ctrl+Z)" disabled={!canUndo}>↶</IconBtn>
        <IconBtn onClick={() => redo()} title="Làm lại (Ctrl+Y)" disabled={!canRedo}>↷</IconBtn>

        <div className="w-px h-7 bg-white/10 mx-1.5 flex-shrink-0" />

        <IconBtn
          onClick={() => setFingerDrawing(!fingerDrawing)}
          active={fingerDrawing}
          title={
            fingerDrawing
              ? "Đang cho phép vẽ bằng ngón tay. Bấm để chỉ bút stylus mới viết (ngón tay sẽ cuộn/zoom)."
              : "Chỉ bút stylus/chuột viết — ngón tay dùng để cuộn & zoom (chống chạm lòng bàn tay). Bấm để cho phép vẽ bằng tay."
          }
        >
          {fingerDrawing ? "👆✍" : "👆↕"}
        </IconBtn>
      </div>
    </div>
  );
}
