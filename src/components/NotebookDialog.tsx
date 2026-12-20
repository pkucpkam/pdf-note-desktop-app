import React, { useEffect, useRef, useState } from "react";
import {
  TEMPLATE_LABELS,
  PAPER_SIZES,
  PAPER_COLORS,
  LINE_COLORS,
  drawTemplatePreview,
  pageDims,
  loadLastTemplate,
  saveLastTemplate,
  type TemplateKind,
  type TemplateOptions,
  type PaperSize,
} from "../lib/notebookTemplates";

// ─── Live template preview ───────────────────────────────────────────
const TemplatePreview: React.FC<{ opts: TemplateOptions; width: number; className?: string }> = ({
  opts,
  width,
  className,
}) => {
  const ref = useRef<HTMLCanvasElement>(null);
  const [w, h] = pageDims(opts);
  const height = Math.round((width * h) / w);

  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const dpr = window.devicePixelRatio || 1;
    c.width = Math.round(width * dpr);
    c.height = Math.round(height * dpr);
    const ctx = c.getContext("2d")!;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    drawTemplatePreview(ctx, opts, width);
  }, [opts, width, height]);

  return <canvas ref={ref} className={className} style={{ width, height }} />;
};

// ─── Small UI atoms ──────────────────────────────────────────────────
const Label: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div className="text-[10px] uppercase tracking-wider text-white/35 font-medium mb-1.5">{children}</div>
);

function Segmented<T extends string>({
  value,
  options,
  onChange,
}: {
  value: T;
  options: { value: T; label: string }[];
  onChange: (v: T) => void;
}) {
  return (
    <div className="flex rounded-lg bg-black/30 p-0.5 gap-0.5">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          onClick={() => onChange(o.value)}
          className={`flex-1 px-2.5 py-1 rounded-md text-xs transition-colors cursor-pointer ${
            value === o.value ? "bg-accent-400 text-surface-950 font-semibold" : "text-white/60 hover:text-white hover:bg-white/5"
          }`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

const Swatches: React.FC<{
  value: string;
  options: { label: string; value: string }[];
  onChange: (v: string) => void;
}> = ({ value, options, onChange }) => (
  <div className="flex gap-2 items-center">
    {options.map((o) => (
      <button
        key={o.value}
        type="button"
        title={o.label}
        onClick={() => onChange(o.value)}
        className={`w-6 h-6 rounded-full border border-white/20 cursor-pointer transition-transform ${
          value === o.value ? "ring-2 ring-accent-400 ring-offset-2 ring-offset-surface-900 scale-110" : "hover:scale-110"
        }`}
        style={{ background: o.value }}
      />
    ))}
    <input
      type="color"
      value={value}
      onChange={(e) => onChange(e.target.value)}
      title="Màu tuỳ chỉnh"
      className="w-6 h-6 rounded-full cursor-pointer bg-transparent border-0 p-0"
    />
  </div>
);

// ─── Dialog ──────────────────────────────────────────────────────────
export interface NotebookDialogResult {
  opts: TemplateOptions;
  count: number;
  title: string;
}

interface NotebookDialogProps {
  mode: "create" | "insert";
  /** Insert mode: size of the current page, offered as "same as current page" */
  currentPageSize?: [number, number];
  onCancel: () => void;
  onSubmit: (r: NotebookDialogResult) => Promise<void> | void;
}

const KINDS: TemplateKind[] = ["blank", "lined", "grid", "dots", "cornell", "music"];

const NotebookDialog: React.FC<NotebookDialogProps> = ({ mode, currentPageSize, onCancel, onSubmit }) => {
  const [opts, setOpts] = useState<TemplateOptions>(() => {
    const last = loadLastTemplate();
    return mode === "insert" && currentPageSize ? { ...last, customSize: currentPageSize } : last;
  });
  const [count, setCount] = useState(mode === "create" ? 50 : 1);
  const [title, setTitle] = useState(() => {
    const d = new Date();
    return `Ghi chú ${d.getDate()}-${d.getMonth() + 1}-${d.getFullYear()}`;
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const patch = (p: Partial<TemplateOptions>) => setOpts((o) => ({ ...o, ...p }));

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape" && !busy) onCancel(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onCancel, busy]);

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      saveLastTemplate(opts);
      await onSubmit({ opts, count: Math.max(1, Math.min(500, count || 1)), title: title.trim() || "Ghi chú" });
    } catch (err) {
      setError(String(err));
    } finally {
      // e.g. the save-location picker was cancelled — dialog stays usable
      setBusy(false);
    }
  };

  const showSpacing = opts.kind !== "blank" && opts.kind !== "music";
  const showMargin = opts.kind === "lined" || opts.kind === "grid";
  const sizeValue: PaperSize | "match" = opts.customSize ? "match" : opts.paper;

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60 backdrop-blur-sm animate-fade-in"
      onMouseDown={(e) => { if (e.target === e.currentTarget && !busy) onCancel(); }}
    >
      <div className="w-[860px] max-w-[95vw] max-h-[92vh] overflow-auto scrollbar-thin rounded-2xl bg-surface-900 border border-white/10 shadow-2xl shadow-black/60 animate-slide-up">
        <div className="px-6 pt-5 pb-3 border-b border-white/5">
          <h2 className="text-lg font-semibold text-white">
            {mode === "create" ? "Tạo sổ ghi chép mới" : "Chèn trang mới"}
          </h2>
          <p className="text-xs text-white/40 mt-0.5">
            {mode === "create"
              ? "Chọn mẫu giấy, khổ giấy và màu nền — file PDF sẽ được tạo để bạn viết lên."
              : "Trang mới sẽ được chèn ngay sau trang đã chọn."}
          </p>
        </div>

        <div className="flex gap-6 p-6">
          {/* ── Left: options ─────────────────────────────── */}
          <div className="flex-1 flex flex-col gap-5 min-w-0">
            <div>
              <Label>Mẫu giấy</Label>
              <div className="grid grid-cols-6 gap-2">
                {KINDS.map((k) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => patch({ kind: k })}
                    className={`flex flex-col items-center gap-1.5 p-1.5 rounded-lg cursor-pointer transition-all ${
                      opts.kind === k ? "bg-accent-400/15 ring-2 ring-accent-400" : "hover:bg-white/5"
                    }`}
                  >
                    <TemplatePreview
                      opts={{ ...opts, kind: k, customSize: undefined, orientation: "portrait", paper: "A4" }}
                      width={64}
                      className="rounded shadow-md"
                    />
                    <span className={`text-[11px] ${opts.kind === k ? "text-accent-400 font-semibold" : "text-white/60"}`}>
                      {TEMPLATE_LABELS[k]}
                    </span>
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div>
                <Label>Khổ giấy</Label>
                <Segmented<PaperSize | "match">
                  value={sizeValue}
                  options={[
                    ...(mode === "insert" && currentPageSize ? [{ value: "match" as const, label: "Như trang này" }] : []),
                    ...(Object.keys(PAPER_SIZES) as PaperSize[]).map((p) => ({ value: p, label: p })),
                  ]}
                  onChange={(v) =>
                    v === "match"
                      ? patch({ customSize: currentPageSize })
                      : patch({ paper: v, customSize: undefined })
                  }
                />
              </div>
              <div>
                <Label>Hướng giấy</Label>
                <Segmented
                  value={opts.orientation}
                  options={[
                    { value: "portrait", label: "Dọc" },
                    { value: "landscape", label: "Ngang" },
                  ]}
                  onChange={(v) => patch({ orientation: v, customSize: undefined })}
                />
              </div>
            </div>

            {showSpacing && (
              <div>
                <Label>Khoảng cách dòng / ô: {opts.spacingMm} mm</Label>
                <input
                  type="range"
                  min={4}
                  max={15}
                  step={0.5}
                  value={opts.spacingMm}
                  onChange={(e) => patch({ spacingMm: Number(e.target.value) })}
                  className="w-full accent-[#89b4fa]"
                />
              </div>
            )}

            <div className="grid grid-cols-2 gap-4">
              <div>
                <Label>Màu giấy</Label>
                <Swatches value={opts.paperColor} options={PAPER_COLORS} onChange={(v) => patch({ paperColor: v })} />
              </div>
              {opts.kind !== "blank" && (
                <div>
                  <Label>Màu dòng kẻ</Label>
                  <Swatches value={opts.lineColor} options={LINE_COLORS} onChange={(v) => patch({ lineColor: v })} />
                </div>
              )}
            </div>

            {showMargin && (
              <label className="flex items-center gap-2 text-xs text-white/70 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={opts.margin}
                  onChange={(e) => patch({ margin: e.target.checked })}
                  className="accent-[#89b4fa]"
                />
                Kẻ lề đỏ
              </label>
            )}

            <div className="grid grid-cols-2 gap-4">
              {mode === "create" && (
                <div>
                  <Label>Tên sổ</Label>
                  <input
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    className="w-full px-3 py-1.5 rounded-lg bg-black/30 border border-white/10 text-sm text-white outline-none focus:border-accent-400"
                  />
                </div>
              )}
              <div>
                <Label>Số trang</Label>
                <input
                  type="number"
                  min={1}
                  max={500}
                  value={count}
                  onChange={(e) => setCount(Number(e.target.value))}
                  className="w-full px-3 py-1.5 rounded-lg bg-black/30 border border-white/10 text-sm text-white outline-none focus:border-accent-400"
                />
              </div>
            </div>
          </div>

          {/* ── Right: big preview ─────────────────────────── */}
          <div className="w-[260px] flex-shrink-0 flex flex-col items-center gap-2">
            <Label>Xem trước</Label>
            <div className="flex-1 flex items-center justify-center w-full rounded-xl bg-black/30 p-4">
              <TemplatePreview
                opts={opts}
                width={opts.orientation === "landscape" && !opts.customSize ? 228 : 180}
                className="rounded shadow-xl shadow-black/50"
              />
            </div>
          </div>
        </div>

        {error && <p className="px-6 pb-2 text-xs text-danger">{error}</p>}

        <div className="flex justify-end gap-2 px-6 py-4 border-t border-white/5">
          <button
            type="button"
            onClick={onCancel}
            disabled={busy}
            className="px-4 py-2 rounded-lg text-sm text-white/60 hover:text-white hover:bg-white/5 cursor-pointer"
          >
            Huỷ
          </button>
          <button
            type="button"
            onClick={submit}
            disabled={busy}
            className="px-5 py-2 rounded-lg text-sm font-semibold bg-accent-400 text-surface-950 hover:bg-accent-500 active:scale-95 transition-all cursor-pointer disabled:opacity-50"
          >
            {busy ? "Đang tạo…" : mode === "create" ? "Tạo sổ" : `Chèn ${count} trang`}
          </button>
        </div>
      </div>
    </div>
  );
};

export default NotebookDialog;
