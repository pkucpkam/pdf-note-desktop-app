import React, { useEffect, useMemo, useRef } from "react";
import type { TemplateOptions } from "../lib/notebookTemplates";
import { parseVocabulary, SAMPLE_VOCAB, type ParseResult } from "../lib/hanziParse";
import {
  CELL_STYLE_LABELS,
  hanziFonts,
  layoutHanziPages,
  drawHanziPage,
  maxRowsPerWord,
  type CellStyle,
  type HanziOptions,
} from "../lib/hanziSheet";

const Label: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div className="text-[10px] uppercase tracking-wider text-white/35 font-medium mb-1.5">{children}</div>
);

const chip = (on: boolean) =>
  `flex-1 px-2 py-1 rounded-md text-xs transition-colors cursor-pointer ${
    on ? "bg-accent-400 text-surface-950 font-semibold" : "text-white/60 hover:text-white hover:bg-white/5"
  }`;

// ─── Options + vocabulary input ──────────────────────────────────────
interface HanziPanelProps {
  text: string;
  onText: (t: string) => void;
  options: HanziOptions;
  onOptions: (o: HanziOptions) => void;
  paper: TemplateOptions;
  parsed: ParseResult;
}

export const HanziPanel: React.FC<HanziPanelProps> = ({ text, onText, options, onOptions, paper, parsed }) => {
  const fileRef = useRef<HTMLInputElement>(null);
  const fonts = useMemo(() => hanziFonts(), []);
  const maxRows = maxRowsPerWord(options, paper);
  const set = (p: Partial<HanziOptions>) => onOptions({ ...options, ...p });

  // If the chosen style isn't installed (e.g. KaiTi missing), pick one that is
  useEffect(() => {
    if (fonts.some((f) => f.key === options.fontKey && f.family)) return;
    const first = fonts.find((f) => f.family);
    if (first) onOptions({ ...options, fontKey: first.key });
  }, [fonts, options, onOptions]);

  const importFile = async (f: File | undefined) => {
    if (!f) return;
    const content = await f.text();
    onText(text.trim() ? `${text.trim()}\n${content}` : content);
  };

  return (
    <div className="flex flex-col gap-4">
      <div>
        <div className="flex items-center justify-between mb-1.5">
          <div className="text-[10px] uppercase tracking-wider text-white/35 font-medium">Danh sách từ vựng</div>
          <div className="flex gap-1.5">
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              className="px-2.5 py-1 rounded-md bg-white/10 hover:bg-white/15 text-xs text-white/80 cursor-pointer"
            >
              📂 Nhập file
            </button>
            <button
              type="button"
              onClick={() => onText(SAMPLE_VOCAB)}
              className="px-2.5 py-1 rounded-md bg-white/5 hover:bg-white/10 text-xs text-white/60 cursor-pointer"
            >
              Dùng ví dụ
            </button>
            <input
              ref={fileRef}
              type="file"
              accept=".txt,.csv,.tsv,text/plain,text/csv"
              className="hidden"
              onChange={(e) => {
                importFile(e.target.files?.[0]);
                e.target.value = "";
              }}
            />
          </div>
        </div>
        <textarea
          value={text}
          onChange={(e) => onText(e.target.value)}
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            importFile(e.dataTransfer.files?.[0]);
          }}
          spellCheck={false}
          placeholder={"你好 | nǐ hǎo | xin chào\n谢谢\txie4 xie\tcảm ơn\n学习, xué xí, học tập\n\n(dán vào đây, hoặc kéo-thả file .txt / .csv)"}
          className="w-full h-36 px-3 py-2 rounded-lg bg-black/30 border border-white/10 text-sm text-white outline-none focus:border-accent-400 font-mono resize-y scrollbar-thin"
          style={{ userSelect: "text" }}
        />
        <div className="mt-1 text-[11px] flex gap-3">
          <span className={parsed.words.length ? "text-ok" : "text-white/35"}>✓ {parsed.words.length} từ</span>
          {parsed.skipped.length > 0 && (
            <span className="text-warn" title={`Các dòng không có chữ Hán: ${parsed.skipped.join(", ")}`}>
              ⚠ bỏ qua {parsed.skipped.length} dòng (không có chữ Hán)
            </span>
          )}
          <span className="text-white/30 ml-auto">Tab · | · ; · , — pinyin số (ni3) tự đổi dấu</span>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-4">
        <div>
          <Label>Số dòng chép mỗi từ: {Math.min(options.rowsPerWord, maxRows)}</Label>
          <input
            type="range"
            min={1}
            max={Math.min(10, maxRows)}
            value={Math.min(options.rowsPerWord, maxRows)}
            onChange={(e) => set({ rowsPerWord: Number(e.target.value) })}
            className="w-full accent-[#89b4fa]"
          />
        </div>
        <div>
          <Label>Kiểu ô</Label>
          <div className="flex rounded-lg bg-black/30 p-0.5 gap-0.5">
            {(Object.keys(CELL_STYLE_LABELS) as CellStyle[]).map((s) => (
              <button key={s} type="button" onClick={() => set({ cellStyle: s })} className={chip(options.cellStyle === s)}>
                {CELL_STYLE_LABELS[s]}
              </button>
            ))}
          </div>
        </div>
        <div>
          <Label>Cỡ ô: {options.cellMm} mm</Label>
          <input
            type="range"
            min={10}
            max={24}
            value={options.cellMm}
            onChange={(e) => set({ cellMm: Number(e.target.value) })}
            className="w-full accent-[#89b4fa]"
          />
        </div>
        <div className="col-span-2">
          <Label>Font chữ Hán</Label>
          <div className="flex rounded-lg bg-black/30 p-0.5 gap-0.5">
            {fonts.map((f) => (
              <button
                key={f.key}
                type="button"
                disabled={!f.family}
                title={f.family ? f.family : "Máy chưa cài font này"}
                onClick={() => set({ fontKey: f.key })}
                className={`${chip(options.fontKey === f.key)} disabled:opacity-30 disabled:cursor-not-allowed`}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};

// ─── Live preview of page 1 ──────────────────────────────────────────
export const HanziPreview: React.FC<{
  words: ParseResult["words"];
  options: HanziOptions;
  paper: TemplateOptions;
  title?: string;
  width: number;
}> = ({ words, options, paper, title, width }) => {
  const ref = useRef<HTMLCanvasElement>(null);
  const layout = useMemo(() => layoutHanziPages(words, options, paper, title), [words, options, paper, title]);
  const height = Math.round((width * layout.h) / layout.w);

  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const dpr = window.devicePixelRatio || 1;
    c.width = Math.round(width * dpr);
    c.height = Math.round(height * dpr);
    const ctx = c.getContext("2d")!;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    drawHanziPage(ctx, layout, 0, width, options, paper);
  }, [layout, width, height, options, paper]);

  return (
    <div className="flex flex-col items-center gap-2">
      <canvas ref={ref} className="rounded shadow-xl shadow-black/50" style={{ width, height }} />
      <span className="text-[11px] text-white/40">
        {words.length} từ · {layout.pages.length} trang
      </span>
    </div>
  );
};

export function useParsedVocab(text: string): ParseResult {
  return useMemo(() => parseVocabulary(text), [text]);
}
