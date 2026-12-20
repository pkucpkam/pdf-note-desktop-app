import { useRef, useCallback, useState, useEffect } from "react";
import { open, save as saveDialog, ask } from "@tauri-apps/plugin-dialog";
import { writeFile } from "@tauri-apps/plugin-fs";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { usePdfStore } from "./store/pdfStore";
import { useToolStore, TOOL_LABELS } from "./store/toolStore";
import PdfViewer from "./components/PdfViewer";
import Sidebar from "./components/Sidebar";
import FloatingToolbar from "./components/FloatingToolbar";
import RecentFilesList from "./components/RecentFilesList";
import NotebookDialog, { type NotebookDialogResult } from "./components/NotebookDialog";
import { ToastProvider, useToast } from "./components/Toast";
import { useToolHandlers } from "./hooks/useToolHandlers";
import { useKeyboardShortcuts } from "./hooks/useKeyboardShortcuts";
import { useRecentFiles } from "./hooks/useRecentFiles";
import { createNotebookPdf } from "./lib/notebookTemplates";
import { insertPagesAfter, insertHanziAfter, deletePage } from "./lib/pageOps";
import { createHanziPdf } from "./lib/hanziSheet";

const fileName = (p: string) => p.split(/[\\/]/).pop() ?? p;
const zoom = (detail: number | "fit") => window.dispatchEvent(new CustomEvent("pdfnote:zoom", { detail }));

type DialogState = { kind: "create" } | { kind: "insert"; after: number } | null;

const GridBg = () => (
  <div
    className="absolute inset-0 opacity-[0.03]"
    style={{
      backgroundImage: "linear-gradient(#fff 1px, transparent 1px), linear-gradient(90deg, #fff 1px, transparent 1px)",
      backgroundSize: "40px 40px",
    }}
  />
);

function AppInner() {
  const filePath = usePdfStore((s) => s.filePath);
  const status = usePdfStore((s) => s.status);
  const error = usePdfStore((s) => s.error);
  const currentPage = usePdfStore((s) => s.currentPage);
  const totalPages = usePdfStore((s) => s.totalPages);
  const scale = usePdfStore((s) => s.scale);
  const isDirty = usePdfStore((s) => s.isDirty);
  const isSaving = usePdfStore((s) => s.isSaving);
  const pageSizes = usePdfStore((s) => s.pageSizes);
  const activeTool = useToolStore((s) => s.activeTool);
  const isPanning = useToolStore((s) => s.isPanning);
  const toast = useToast();

  const [dialog, setDialog] = useState<DialogState>(null);
  const scrollToPageRef = useRef<((n: number) => void) | null>(null);
  const pendingSeekPageRef = useRef<number | null>(null);

  const { recentFiles, loading: recentLoading, refresh: refreshRecent, remove: removeRecent, togglePin: togglePinRecent } =
    useRecentFiles();

  // ── Unsaved-changes guard ──────────────────────────────────────────
  const confirmDiscard = useCallback(async () => {
    if (!usePdfStore.getState().isDirty) return true;
    return ask("Bạn có thay đổi chưa lưu. Bỏ qua các thay đổi này?", {
      title: "Chưa lưu",
      kind: "warning",
      okLabel: "Bỏ qua thay đổi",
      cancelLabel: "Quay lại",
    });
  }, []);

  useEffect(() => {
    const unlisten = getCurrentWindow().onCloseRequested(async (event) => {
      if (!(await confirmDiscard())) event.preventDefault();
    });
    return () => { unlisten.then((f) => f()); };
  }, [confirmDiscard]);

  // ── Open ───────────────────────────────────────────────────────────
  const openPath = useCallback(
    async (path: string, seekPage: number | null = null) => {
      if (!(await confirmDiscard())) return;
      pendingSeekPageRef.current = seekPage && seekPage > 1 ? seekPage : null;
      await usePdfStore.getState().openFile(path);
      refreshRecent();
    },
    [confirmDiscard, refreshRecent]
  );

  const handleOpenFile = useCallback(async () => {
    try {
      const selected = await open({ multiple: false, filters: [{ name: "PDF", extensions: ["pdf"] }] });
      if (selected && typeof selected === "string") await openPath(selected);
    } catch (err) {
      toast.show("Không mở được file: " + String(err), "error");
    }
  }, [openPath, toast]);

  // Seek to the last-read page once the document is ready
  useEffect(() => {
    if (status !== "ready") return;
    const target = pendingSeekPageRef.current;
    if (!target) return;
    pendingSeekPageRef.current = null;
    const t = setTimeout(() => scrollToPageRef.current?.(target), 150);
    return () => clearTimeout(t);
  }, [status]);

  // ── Save ───────────────────────────────────────────────────────────
  const handleSave = useCallback(
    async (saveAs = false) => {
      const st = usePdfStore.getState();
      if (st.status !== "ready" || !st.filePath) return;
      try {
        let target: string | undefined;
        if (saveAs) {
          const chosen = await saveDialog({
            defaultPath: st.filePath,
            filters: [{ name: "PDF", extensions: ["pdf"] }],
          });
          if (!chosen) return;
          target = chosen.toLowerCase().endsWith(".pdf") ? chosen : `${chosen}.pdf`;
        }
        await st.save(target);
        toast.show(`Đã lưu ${fileName(usePdfStore.getState().filePath ?? "")}`);
        refreshRecent();
      } catch (err) {
        console.error("[App] save failed", err);
        toast.show("Lỗi khi lưu PDF: " + String(err), "error");
      }
    },
    [toast, refreshRecent]
  );

  // ── New notebook / insert pages ────────────────────────────────────
  const handleNewNotebook = useCallback(async () => {
    if (!(await confirmDiscard())) return;
    setDialog({ kind: "create" });
  }, [confirmDiscard]);

  const handleDialogSubmit = useCallback(
    async ({ opts, count, title, hanzi }: NotebookDialogResult) => {
      if (dialog?.kind === "create") {
        const safe = title.replace(/[\\/:*?"<>|]/g, "-");
        const chosen = await saveDialog({
          defaultPath: `${safe}.pdf`,
          filters: [{ name: "PDF", extensions: ["pdf"] }],
        });
        if (!chosen) return;
        const path = chosen.toLowerCase().endsWith(".pdf") ? chosen : `${chosen}.pdf`;
        const bytes = hanzi
          ? await createHanziPdf(hanzi.words, hanzi.options, opts, title)
          : await createNotebookPdf(opts, count, title);
        await writeFile(path, bytes);
        setDialog(null);
        usePdfStore.getState().setDirty(false);
        await openPath(path);
        toast.show(hanzi ? `Đã tạo vở chép ${hanzi.words.length} từ` : `Đã tạo sổ "${title}" (${count} trang)`);
      } else if (dialog?.kind === "insert") {
        const added = hanzi
          ? await insertHanziAfter(dialog.after, hanzi.words, hanzi.options, opts)
          : (await insertPagesAfter(dialog.after, opts, count), count);
        setDialog(null);
        const target = dialog.after + 1;
        setTimeout(() => scrollToPageRef.current?.(target), 200);
        toast.show(`Đã chèn ${added} trang — nhớ Ctrl+S để lưu`);
      }
    },
    [dialog, openPath, toast]
  );

  const handleInsertAfter = useCallback((n: number) => setDialog({ kind: "insert", after: n }), []);

  const handleDeletePage = useCallback(
    async (n: number) => {
      const ok = await ask(`Xoá trang ${n} cùng toàn bộ ghi chú trên trang đó?`, {
        title: "Xoá trang",
        kind: "warning",
        okLabel: "Xoá",
        cancelLabel: "Huỷ",
      });
      if (!ok) return;
      try {
        await deletePage(n);
        toast.show(`Đã xoá trang ${n}`);
      } catch (err) {
        toast.show(String(err), "error");
      }
    },
    [toast]
  );

  // ── Tools & shortcuts ──────────────────────────────────────────────
  useToolHandlers();
  useKeyboardShortcuts({
    onOpenFile: handleOpenFile,
    onSaveFile: () => handleSave(false),
    onSaveAs: () => handleSave(true),
    onNewNotebook: handleNewNotebook,
  });

  const handleSidebarPageClick = useCallback((n: number) => scrollToPageRef.current?.(n), []);

  const ready = status === "ready";
  const insertSize: [number, number] | undefined =
    dialog?.kind === "insert" && pageSizes[Math.max(0, dialog.after - 1)]
      ? [pageSizes[Math.max(0, dialog.after - 1)].width, pageSizes[Math.max(0, dialog.after - 1)].height]
      : undefined;

  const headerBtn =
    "flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 active:bg-white/15 text-white/70 hover:text-white text-xs font-medium transition-all duration-150 cursor-pointer";
  const kbd = "px-1 py-0.5 rounded text-[10px] bg-black/30 font-mono text-white/40";

  return (
    <div className="flex flex-col h-full w-full bg-surface-950 text-white font-sans">
      {/* ── Top bar ─────────────────────────────────────────────────── */}
      <header className="flex items-center gap-2 px-4 py-2 bg-surface-900 border-b border-white/5 select-none flex-shrink-0">
        <div className="w-5 h-5 rounded bg-gradient-to-br from-accent-400 to-accent-600 flex-shrink-0" />
        <span className="text-sm font-semibold tracking-wide text-white/90 mr-2">PDF Note</span>

        {filePath && (
          <span className="flex items-center gap-1.5 text-xs text-white/40 font-mono truncate max-w-xs" title={filePath}>
            {isDirty && <span className="w-1.5 h-1.5 rounded-full bg-warn flex-shrink-0" title="Chưa lưu" />}
            {fileName(filePath)}
          </span>
        )}

        <div className="flex-1" />

        <button onClick={handleNewNotebook} className={headerBtn}>
          <span>＋ Sổ mới</span>
          <kbd className={kbd}>Ctrl+N</kbd>
        </button>
        <button onClick={handleOpenFile} className={headerBtn}>
          <span>Mở PDF</span>
          <kbd className={kbd}>Ctrl+O</kbd>
        </button>
        {ready && (
          <button
            onClick={() => handleSave(false)}
            disabled={isSaving}
            className={`${headerBtn} ${isDirty ? "!bg-accent-400 !text-surface-950 font-semibold" : ""}`}
            title="Lưu (Ctrl+S) · Lưu thành… (Ctrl+Shift+S)"
          >
            <span>{isSaving ? "Đang lưu…" : "Lưu"}</span>
            <kbd className={`${kbd} ${isDirty ? "!bg-surface-950/20 !text-surface-950/60" : ""}`}>Ctrl+S</kbd>
          </button>
        )}

        {ready && (
          <div className="flex items-center gap-1 ml-2">
            <button onClick={() => zoom(1 / 1.15)} className="w-6 h-6 rounded flex items-center justify-center hover:bg-white/10 text-white/50 hover:text-white text-sm cursor-pointer" title="Thu nhỏ (Ctrl+−)">−</button>
            <button onClick={() => zoom("fit")} className="text-xs font-mono text-white/40 hover:text-white w-12 text-center tabular-nums cursor-pointer" title="Vừa chiều rộng (Ctrl+0)">
              {Math.round(scale * 100)}%
            </button>
            <button onClick={() => zoom(1.15)} className="w-6 h-6 rounded flex items-center justify-center hover:bg-white/10 text-white/50 hover:text-white text-sm cursor-pointer" title="Phóng to (Ctrl++)">+</button>
          </div>
        )}
      </header>

      {/* ── Main ───────────────────────────────────────────────────── */}
      <main className="flex flex-1 overflow-hidden relative">
        <Sidebar onPageClick={handleSidebarPageClick} onInsertAfter={handleInsertAfter} onDeletePage={handleDeletePage} />

        <div className="flex-1 relative overflow-hidden flex">
          {ready ? (
            <div className="absolute inset-0 flex animate-fade-in">
              <PdfViewer scrollToPageRef={scrollToPageRef} />
            </div>
          ) : status === "loading" ? (
            <section className="flex-1 flex flex-col items-center justify-center gap-4 relative overflow-hidden">
              <GridBg />
              <div className="relative z-10 flex flex-col items-center gap-4 animate-slide-up">
                <div className="w-16 h-16 rounded-2xl bg-gradient-to-br from-accent-400 via-accent-500 to-accent-600 flex items-center justify-center shadow-2xl shadow-accent-400/20">
                  <div className="w-6 h-6 rounded-full border-2 border-white/30 border-t-white animate-spin" />
                </div>
                <div className="text-center">
                  <p className="text-white/60 text-sm font-semibold">Đang mở…</p>
                  <p className="text-white/30 text-xs mt-1 font-mono">{filePath && fileName(filePath)}</p>
                </div>
              </div>
            </section>
          ) : status === "error" ? (
            <section className="flex-1 flex flex-col items-center justify-center gap-3 px-8 text-center">
              <span className="text-3xl">⚠️</span>
              <p className="text-danger text-sm font-medium">Không mở được PDF</p>
              <p className="text-white/30 text-xs font-mono break-all max-w-xl">{error}</p>
              <button onClick={handleOpenFile} className={headerBtn}>Chọn file khác</button>
            </section>
          ) : (
            <section className="flex-1 flex flex-col items-center justify-center gap-8 relative overflow-auto animate-fade-in py-8">
              <GridBg />
              <div className="relative z-10 flex flex-col items-center gap-6 animate-slide-up">
                <div className="w-20 h-20 rounded-2xl bg-gradient-to-br from-accent-400 via-accent-500 to-accent-600 flex items-center justify-center shadow-2xl shadow-accent-400/20">
                  <svg width="40" height="40" viewBox="0 0 40 40" fill="none">
                    <rect x="8" y="4" width="22" height="30" rx="3" fill="white" fillOpacity="0.15" stroke="white" strokeOpacity="0.7" strokeWidth="1.5" />
                    <line x1="12" y1="12" x2="26" y2="12" stroke="white" strokeOpacity="0.5" strokeWidth="1.2" />
                    <line x1="12" y1="17" x2="26" y2="17" stroke="white" strokeOpacity="0.5" strokeWidth="1.2" />
                    <line x1="12" y1="22" x2="26" y2="22" stroke="white" strokeOpacity="0.5" strokeWidth="1.2" />
                    <path d="M14 27 C 17 23, 19 30, 22 25 S 26 26, 27 24" stroke="white" strokeWidth="1.6" strokeLinecap="round" />
                  </svg>
                </div>
                <div className="text-center">
                  <h1 className="text-3xl font-bold text-white tracking-tight">PDF Note</h1>
                  <p className="mt-1 text-white/40 text-sm">Viết, vẽ và ghi chú trên PDF — hoặc tạo sổ tay mới</p>
                </div>
                <div className="flex gap-3">
                  <button
                    onClick={handleNewNotebook}
                    className="px-6 py-3 rounded-xl bg-accent-400 text-surface-950 font-semibold text-sm hover:bg-accent-500 active:scale-95 transition-all duration-150 cursor-pointer flex items-center gap-2 shadow-lg shadow-accent-400/20"
                  >
                    <span>＋ Tạo sổ mới</span>
                    <kbd className="px-1.5 py-0.5 rounded text-xs bg-surface-950/20 font-mono">Ctrl+N</kbd>
                  </button>
                  <button
                    onClick={handleOpenFile}
                    className="px-6 py-3 rounded-xl bg-white/10 text-white font-semibold text-sm hover:bg-white/15 active:scale-95 transition-all duration-150 cursor-pointer flex items-center gap-2"
                  >
                    <span>Mở PDF</span>
                    <kbd className="px-1.5 py-0.5 rounded text-xs bg-black/30 font-mono text-white/50">Ctrl+O</kbd>
                  </button>
                </div>
              </div>

              <div className="relative z-10 w-full animate-slide-up" style={{ maxWidth: "min(680px, 90vw)", animationDelay: "0.05s" }}>
                <RecentFilesList
                  recentFiles={recentFiles}
                  loading={recentLoading}
                  onOpen={(path, lastPage) => openPath(path, lastPage)}
                  onRemove={removeRecent}
                  onTogglePin={togglePinRecent}
                />
              </div>

              <div className="relative z-10 flex flex-col items-center gap-1.5 text-white/25 text-xs">
                <p>Q Bút · W Dạ quang · E Tẩy · R Hình · T Chữ · V Chọn · H Kéo trang</p>
                <p>Ctrl+cuộn để zoom · giữ Space / chuột giữa để kéo · Ctrl+Z / Ctrl+Y hoàn tác</p>
                <p>Bút stylus để viết, ngón tay để cuộn & zoom (chống chạm lòng bàn tay)</p>
              </div>
            </section>
          )}
        </div>
        <FloatingToolbar visible={ready} />
      </main>

      {/* ── Status bar ─────────────────────────────────────────────── */}
      <footer className="flex items-center justify-between px-4 py-1.5 bg-surface-900 border-t border-white/5 select-none flex-shrink-0">
        <span className="text-xs text-white/25 font-mono truncate">{filePath ? fileName(filePath) : "Chưa mở file"}</span>
        <div className="flex items-center gap-4 text-xs text-white/25 font-mono">
          {ready && (
            <>
              <span style={{ color: isPanning ? "rgba(137,180,250,0.8)" : undefined }}>
                {isPanning ? "✋ Kéo" : TOOL_LABELS[activeTool]}
              </span>
              <span className="tabular-nums">{Math.round(scale * 100)}%</span>
              <span className="tabular-nums">Trang {currentPage} / {totalPages || "—"}</span>
            </>
          )}
          <span className="flex items-center gap-1.5">
            <span
              className={`w-1.5 h-1.5 rounded-full ${isSaving ? "bg-accent-400 animate-pulse" : isDirty ? "bg-warn" : "bg-ok animate-pulse-soft"}`}
            />
            {isSaving ? "Đang lưu…" : isDirty ? "Chưa lưu" : "Đã lưu"}
          </span>
        </div>
      </footer>

      {dialog && (
        <NotebookDialog
          mode={dialog.kind}
          currentPageSize={insertSize}
          onCancel={() => setDialog(null)}
          onSubmit={handleDialogSubmit}
        />
      )}
    </div>
  );
}

export default function App() {
  return (
    <ToastProvider>
      <AppInner />
    </ToastProvider>
  );
}
