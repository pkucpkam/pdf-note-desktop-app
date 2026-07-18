import { useToolStore, TOOL_LABELS, TOOL_ICONS, SHAPE_LABELS, COLOR_PALETTE } from "../store/toolStore";
import type { Tool } from "../store/toolStore";

// ─── Tool button ─────────────────────────────────────────────────────
interface ToolBtnProps {
  tool: Tool;
  hotkey: string;
}
function ToolBtn({ tool, hotkey }: ToolBtnProps) {
  const { activeTool, setTool } = useToolStore();
  const active = activeTool === tool;
  return (
    <button
      onClick={() => setTool(tool)}
      title={`${TOOL_LABELS[tool]} (${hotkey.toUpperCase()})`}
      className={`
        relative flex flex-col items-center gap-0.5 px-2.5 py-1.5 rounded-lg
        text-xs font-medium transition-all duration-100 cursor-pointer select-none
        ${active
          ? "bg-accent-400 text-surface-950 shadow-md shadow-accent-400/30"
          : "text-white/50 hover:text-white hover:bg-white/10"
        }
      `}
    >
      <span className="text-sm leading-none">{TOOL_ICONS[tool]}</span>
      <kbd className={`text-[9px] font-mono ${active ? "text-surface-950/70" : "text-white/30"}`}>
        {hotkey.toUpperCase()}
      </kbd>
    </button>
  );
}

// ─── Color swatch ─────────────────────────────────────────────────────
function ColorSwatch() {
  const { color, setColor } = useToolStore();
  return (
    <div className="flex items-center gap-3">
      {Object.entries(COLOR_PALETTE).map(([key, c]) => (
        <button
          key={key}
          onClick={() => setColor(c)}
          title={`Color ${key}`}
          className={`
            w-5 h-5 rounded-full transition-all duration-100 cursor-pointer flex-shrink-0
            ${color === c ? "ring-2 ring-offset-2 ring-offset-surface-900 ring-white scale-110" : "hover:scale-110 opacity-80 hover:opacity-100"}
          `}
          style={{ background: c === "#1e1e2e" ? "#e0e0f0" : c }}
        />
      ))}
    </div>
  );
}

// ─── Stroke width control ─────────────────────────────────────────────
function StrokeControl() {
  const { strokeWidth, adjustStrokeWidth } = useToolStore();
  return (
    <div className="flex items-center gap-1.5">
      <button
        onClick={() => adjustStrokeWidth(-1)}
        className="w-5 h-5 rounded text-white/50 hover:text-white hover:bg-white/10 text-sm leading-none flex items-center justify-center transition-colors cursor-pointer"
        title="Decrease width ([)"
      >−</button>
      {/* Visual stroke preview */}
      <div className="flex items-center justify-center w-8">
        <div
          className="rounded-full bg-white/70"
          style={{
            width: Math.min(28, Math.max(3, strokeWidth * 2.5)),
            height: Math.min(28, Math.max(3, strokeWidth * 2.5)),
          }}
        />
      </div>
      <button
        onClick={() => adjustStrokeWidth(1)}
        className="w-5 h-5 rounded text-white/50 hover:text-white hover:bg-white/10 text-sm leading-none flex items-center justify-center transition-colors cursor-pointer"
        title="Increase width (])"
      >+</button>
      <span className="text-[10px] font-mono text-white/30 w-4 text-right tabular-nums">
        {strokeWidth}
      </span>
    </div>
  );
}

// ─── Text Options Row ─────────────────────────────────────────────────
/**
 * Extra row of controls shown when the text tool is active.
 * Provides: text color, background color, and font size.
 */
function TextOptionsRow() {
  const { color, setColor, textFontSize, setTextFontSize, textBgColor, setTextBgColor } = useToolStore();

  const bgOptions: { label: string; value: string; display: string }[] = [
    { label: "Transparent", value: "", display: "transparent" },
    ...Object.entries(COLOR_PALETTE).map(([, c]) => ({
      label: c,
      value: c,
      display: c === "#1e1e2e" ? "#e0e0f0" : c,
    })),
  ];

  return (
    <div className="flex items-center gap-3 px-3 py-2 rounded-xl
                    bg-surface-900/90 backdrop-blur border border-white/10
                    shadow-xl shadow-black/50 animate-slide-up">

      {/* Text color */}
      <div className="flex flex-col items-start gap-1">
        <span className="text-[9px] font-mono text-white/30 uppercase tracking-wider">Màu chữ</span>
        <div className="flex items-center gap-1.5">
          {Object.entries(COLOR_PALETTE).map(([key, c]) => (
            <button
              key={key}
              onClick={() => setColor(c)}
              title={`Text color: ${c}`}
              className={`
                rounded-full transition-all duration-100 cursor-pointer flex-shrink-0
                ${color === c ? "ring-2 ring-offset-1 ring-offset-surface-900 ring-white scale-110" : "hover:scale-110 opacity-70 hover:opacity-100"}
              `}
              style={{
                width: 18, height: 18,
                background: c === "#1e1e2e" ? "#e0e0f0" : c,
              }}
            />
          ))}
        </div>
      </div>

      <div className="w-px h-8 bg-white/10 flex-shrink-0" />

      {/* Background color */}
      <div className="flex flex-col items-start gap-1">
        <span className="text-[9px] font-mono text-white/30 uppercase tracking-wider">Màu nền</span>
        <div className="flex items-center gap-1.5">
          {bgOptions.map((opt) => (
            <button
              key={opt.value || "transparent"}
              onClick={() => setTextBgColor(opt.value)}
              title={opt.value ? `Background: ${opt.value}` : "No background"}
              className={`
                rounded-full transition-all duration-100 cursor-pointer flex-shrink-0 relative overflow-hidden
                ${textBgColor === opt.value ? "ring-2 ring-offset-1 ring-offset-surface-900 ring-white scale-110" : "hover:scale-110 opacity-70 hover:opacity-100"}
              `}
              style={{ width: 18, height: 18, background: opt.display }}
            >
              {/* Transparent indicator */}
              {opt.value === "" && (
                <svg width="18" height="18" viewBox="0 0 18 18" className="absolute inset-0">
                  <rect width="18" height="18" rx="9" fill="#2a2a3e" stroke="rgba(255,255,255,0.15)" strokeWidth="1" />
                  <line x1="3" y1="15" x2="15" y2="3" stroke="#f38ba8" strokeWidth="1.5" />
                </svg>
              )}
            </button>
          ))}
        </div>
      </div>

      <div className="w-px h-8 bg-white/10 flex-shrink-0" />

      {/* Font size */}
      <div className="flex flex-col items-start gap-1">
        <span className="text-[9px] font-mono text-white/30 uppercase tracking-wider">Cỡ chữ</span>
        <div className="flex items-center gap-1">
          <button
            onClick={() => setTextFontSize(textFontSize - 2)}
            className="w-5 h-5 rounded text-white/50 hover:text-white hover:bg-white/10 text-sm leading-none flex items-center justify-center transition-colors cursor-pointer"
            title="Decrease font size"
          >−</button>
          <span className="text-xs font-mono text-white/70 w-7 text-center tabular-nums select-none">
            {textFontSize}
          </span>
          <button
            onClick={() => setTextFontSize(textFontSize + 2)}
            className="w-5 h-5 rounded text-white/50 hover:text-white hover:bg-white/10 text-sm leading-none flex items-center justify-center transition-colors cursor-pointer"
            title="Increase font size"
          >+</button>
        </div>
      </div>
    </div>
  );
}

// ─── Floating Toolbar ─────────────────────────────────────────────────
/**
 * Small floating toolbar that appears when a PDF is open.
 * Shows active tool, color swatches, and stroke width control.
 * Positioned at the bottom-center of the screen.
 */
export default function FloatingToolbar({ visible }: { visible: boolean }) {
  const { activeTool, shapeType, isPanning } = useToolStore();

  if (!visible) return null;

  const displayTool = isPanning ? "Pan" : (
    activeTool === "shape"
      ? `Shape · ${SHAPE_LABELS[shapeType]}`
      : TOOL_LABELS[activeTool]
  );

  const toolsRow: [Tool, string][] = [
    ["pen", "q"],
    ["highlight", "w"],
    ["eraser", "e"],
    ["shape", "r"],
    ["text", "t"],
    ["select", "v"],
  ];

  // Tools that use color/stroke width
  const showColorStroke = !["select", "eraser"].includes(activeTool) && !isPanning && activeTool !== "text";
  const showTextOptions = activeTool === "text" && !isPanning;

  return (
    <div
      className="fixed bottom-8 left-1/2 -translate-x-1/2 z-50
                 flex flex-col items-center gap-1.5 animate-slide-up"
      style={{ pointerEvents: "auto" }}
    >
      {/* Text options row — shown only for text tool */}
      {showTextOptions && <TextOptionsRow />}

      {/* Color + stroke row — shown only for drawing tools */}
      {showColorStroke && (
        <div className="flex items-center gap-3 px-3 py-1.5 rounded-xl
                        bg-surface-900/90 backdrop-blur border border-white/10
                        shadow-xl shadow-black/50">
          <ColorSwatch />
          <div className="w-px h-4 bg-white/10 flex-shrink-0" />
          <StrokeControl />
        </div>
      )}

      {/* Main toolbar pill */}
      <div className="flex items-center gap-0.5 px-2 py-1.5 rounded-2xl
                      bg-surface-900/95 backdrop-blur border border-white/10
                      shadow-2xl shadow-black/60">
        {toolsRow.map(([tool, key]) => (
          <ToolBtn key={tool} tool={tool} hotkey={key} />
        ))}

        {/* Divider */}
        <div className="w-px h-6 bg-white/10 mx-1 flex-shrink-0" />

        {/* Active tool label */}
        <div className="px-2 flex items-center">
          <span
            className="text-[10px] font-mono font-semibold tabular-nums"
            style={{
              color: isPanning ? "#89b4fa" : undefined,
              minWidth: 64,
              textAlign: "center",
            }}
          >
            {isPanning ? "🖐 Pan" : `${TOOL_ICONS[activeTool]} ${displayTool}`}
          </span>
        </div>
      </div>
    </div>
  );
}
