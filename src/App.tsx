import { useRef, useCallback, useState, useEffect } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import { usePdfStore } from "./store/pdfStore";
import { useToolStore } from "./store/toolStore";
import PdfViewer from "./components/PdfViewer";
import Sidebar from "./components/Sidebar";
import FloatingToolbar from "./components/FloatingToolbar";
import RecentFilesList from "./components/RecentFilesList";
import { ToastProvider } from "./components/Toast";
import { useToolHandlers } from "./hooks/useToolHandlers";
import { useKeyboardShortcuts } from "./hooks/useKeyboardShortcuts";
import { useRecentFiles } from "./hooks/useRecentFiles";
import { useAnnotationStore } from "./store/annotationStore";
import { bakeAnnotationsToPdf } from "./lib/pdfExport";

// ─── Zoom display helper ─────────────────────────────────────────────
function formatZoom(scale: number): string {
  return `${Math.round(scale * 100)}%`;
}

// ─── App Component ───────────────────────────────────────────────────
function App() {
  const { filePath, setFilePath, currentPage, totalPages, scale, zoomBy } =
    usePdfStore();
  const { activeTool, isPanning, color } = useToolStore();
  const canvases = useAnnotationStore((s) => s.canvases);

  const [isSaving, setIsSaving] = useState(false);
  const [pdfViewReady, setPdfViewReady] = useState(false);

  // Ref to PdfViewer's scrollToPage function (set by PdfViewer on mount)
  const scrollToPageRef = useRef<((n: number) => void) | null>(null);

  // Target page to seek to after the PDF finishes loading
  const pendingSeekPageRef = useRef<number | null>(null);

  // Reset view-ready whenever a new file is opened
  useEffect(() => {
    setPdfViewReady(false);
  }, [filePath]);

  // Recent files hook
  const { recentFiles, loading: recentLoading, refresh: refreshRecent, remove: removeRecent, togglePin: togglePinRecent } = useRecentFiles();

  // ── Open file dialog ───────────────────────────────────────────────
  const handleOpenFile = useCallback(async () => {
    try {
      const selected = await open({
        multiple: false,
        filters: [{ name: "PDF Documents", extensions: ["pdf"] }],
      });
      if (selected && typeof selected === "string") {
        pendingSeekPageRef.current = null; // no seek for manually opened files
        setFilePath(selected);
        // Refresh the recents list in the background (addOrUpdateRecentFile
        // is already called inside setFilePath via pdfStore)
        setTimeout(refreshRecent, 500);
      }
    } catch (err) {
      console.error("[App] Failed to open dialog:", err);
    }
  }, [setFilePath, refreshRecent]);

  // ── Open from recent files card ────────────────────────────────────
  const handleOpenRecentFile = useCallback(
    (path: string, lastPage: number) => {
      // Store the target page; PdfViewer will call onReady which triggers the seek
      pendingSeekPageRef.current = lastPage > 1 ? lastPage : null;
      setFilePath(path);
      setTimeout(refreshRecent, 500);
    },
    [setFilePath, refreshRecent]
  );

  // Called by PdfViewer once pages are ready (document loaded + sizes calculated)
  const handlePdfReady = useCallback(() => {
    setPdfViewReady(true);
    const targetPage = pendingSeekPageRef.current;
    if (targetPage && targetPage > 1) {
      pendingSeekPageRef.current = null;
      // Small delay to ensure virtualizer has measured
      setTimeout(() => {
        scrollToPageRef.current?.(targetPage);
      }, 100);
    }
  }, []);

  // ── Save file dialog & Bake PDF ────────────────────────────────────
  const handleSaveFile = useCallback(async () => {
    if (!filePath) return;
    try {
      setIsSaving(true);
      // Overwrite the original file directly
      await bakeAnnotationsToPdf(filePath, filePath, canvases);
      alert("Đã ghi đè nét vẽ vào file PDF thành công!");
    } catch (err) {
      console.error("[App] Failed to save PDF:", err);
      alert("Lỗi khi lưu PDF: " + String(err));
    } finally {
      setIsSaving(false);
    }
  }, [filePath, canvases]);

  // ── Activate tool system & keyboard shortcuts ─────────────────────
  // useToolHandlers installs fabric event handlers based on activeTool
  useToolHandlers();
  // useKeyboardShortcuts handles Q/W/E/R/T/V, 1-9, [ ], Space, Ctrl+Z, etc.
  useKeyboardShortcuts(handleOpenFile, handleSaveFile);

  // ── Sidebar thumbnail click → scroll to page ──────────────────────
  const handleSidebarPageClick = useCallback((n: number) => {
    scrollToPageRef.current?.(n);
  }, []);

  // ── Zoom ──────────────────────────────────────────────────────────
  const zoomIn = useCallback(() => zoomBy(1.1), [zoomBy]);
  const zoomOut = useCallback(() => zoomBy(1 / 1.1), [zoomBy]);

  return (
    <ToastProvider>
      <div className="flex flex-col h-full w-full bg-surface-950 text-white font-sans">

        {/* ── Top bar ────────────────────────────────────────────────── */}
        <header className="flex items-center gap-3 px-4 py-2 bg-surface-900 border-b border-white/5 select-none flex-shrink-0">
          {/* Logo */}
          <div className="w-5 h-5 rounded bg-gradient-to-br from-accent-400 to-accent-600 flex-shrink-0" />
          <span className="text-sm font-semibold tracking-wide text-white/90">
            PDF Annotator
          </span>

          {/* File name */}
          {filePath && (
            <span className="text-xs text-white/35 font-mono truncate max-w-xs">
              {filePath.split(/[\\\/]/).pop()}
            </span>
          )}

          <div className="flex-1" />

          {/* Open file button */}
          <button
            id="btn-open-file"
            onClick={handleOpenFile}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg
                       bg-white/5 hover:bg-white/10 active:bg-white/15
                       text-white/70 hover:text-white
                       text-xs font-medium transition-all duration-150 cursor-pointer"
          >
            <span>Open PDF</span>
            <kbd className="px-1 py-0.5 rounded text-[10px] bg-black/30 font-mono text-white/40">
              Ctrl+O
            </kbd>
          </button>

          {/* Zoom controls — only when a file is open */}
          {filePath && (
            <div className="flex items-center gap-1">
              <button
                onClick={zoomOut}
                className="w-6 h-6 rounded flex items-center justify-center
                           hover:bg-white/10 text-white/50 hover:text-white
                           text-sm transition-colors cursor-pointer"
                title="Zoom out (Ctrl+−)"
              >−</button>
              <span className="text-xs font-mono text-white/40 w-12 text-center tabular-nums">
                {formatZoom(scale)}
              </span>
              <button
                onClick={zoomIn}
                className="w-6 h-6 rounded flex items-center justify-center
                           hover:bg-white/10 text-white/50 hover:text-white
                           text-sm transition-colors cursor-pointer"
                title="Zoom in (Ctrl++)"
              >+</button>
            </div>
          )}
        </header>

        {/* ── Main content ───────────────────────────────────────────── */}
        <main className="flex flex-1 overflow-hidden relative">
          {/* Sidebar — shows thumbnails or placeholder */}
          <Sidebar onPageClick={handleSidebarPageClick} />

          {/* PDF canvas area — wrapper allows crossfade between placeholder and viewer */}
          <div className="flex-1 relative overflow-hidden">

            {/* ── PdfViewer: always mounted (invisibly) when filePath is set
                 so it loads in the background. Fades in when ready. ─── */}
            {filePath && (
              <div
                className="absolute inset-0 flex transition-opacity duration-300"
                style={{ opacity: pdfViewReady ? 1 : 0, pointerEvents: pdfViewReady ? "auto" : "none" }}
              >
                <PdfViewer
                  filePath={filePath}
                  scrollToPageRef={scrollToPageRef}
                  onReady={handlePdfReady}
                />
              </div>
            )}

            {/* ── Placeholder: welcome screen OR loading screen ─────── */}
            <div
              className="absolute inset-0 flex transition-opacity duration-300"
              style={{ opacity: filePath && pdfViewReady ? 0 : 1, pointerEvents: filePath && pdfViewReady ? "none" : "auto" }}
            >
              {filePath ? (
                /* Loading placeholder — same visual weight as welcome screen */
                <section className="flex-1 flex flex-col items-center justify-center gap-6 relative overflow-hidden">
                  <div
                    className="absolute inset-0 opacity-[0.03]"
                    style={{
                      backgroundImage:
                        "linear-gradient(#fff 1px, transparent 1px), linear-gradient(90deg, #fff 1px, transparent 1px)",
                      backgroundSize: "40px 40px",
                    }}
                  />
                  <div className="relative z-10 flex flex-col items-center gap-4 animate-slide-up">
                    <div className="w-16 h-16 rounded-2xl bg-gradient-to-br from-accent-400 via-accent-500 to-accent-600 flex items-center justify-center shadow-2xl shadow-accent-400/20">
                      <div className="w-6 h-6 rounded-full border-2 border-white/30 border-t-white animate-spin" />
                    </div>
                    <div className="text-center">
                      <p className="text-white/60 text-sm font-semibold">Opening PDF…</p>
                      <p className="text-white/30 text-xs mt-1 font-mono">
                        {filePath.split(/[\\/]/).pop()}
                      </p>
                    </div>
                  </div>
                </section>
              ) : (
            <section className="flex-1 flex flex-col items-center justify-center gap-8 relative overflow-hidden animate-fade-in">
              <div
                className="absolute inset-0 opacity-[0.03]"
                style={{
                  backgroundImage:
                    "linear-gradient(#fff 1px, transparent 1px), linear-gradient(90deg, #fff 1px, transparent 1px)",
                  backgroundSize: "40px 40px",
                }}
              />
              <div className="relative z-10 flex flex-col items-center gap-6 animate-slide-up">
                <div className="w-20 h-20 rounded-2xl bg-gradient-to-br from-accent-400 via-accent-500 to-accent-600 flex items-center justify-center shadow-2xl shadow-accent-400/20">
                  <svg width="40" height="40" viewBox="0 0 40 40" fill="none">
                    <rect x="6" y="4" width="22" height="28" rx="3" fill="white" fillOpacity="0.15" stroke="white" strokeOpacity="0.6" strokeWidth="1.5"/>
                    <rect x="10" y="4" width="22" height="28" rx="3" fill="white" fillOpacity="0.08" stroke="white" strokeOpacity="0.4" strokeWidth="1.5"/>
                    <line x1="12" y1="14" x2="24" y2="14" stroke="white" strokeWidth="1.5" strokeLinecap="round"/>
                    <line x1="12" y1="18" x2="24" y2="18" stroke="white" strokeWidth="1.5" strokeLinecap="round"/>
                    <line x1="12" y1="22" x2="20" y2="22" stroke="white" strokeWidth="1.5" strokeLinecap="round"/>
                    <circle cx="30" cy="30" r="7" fill="#89b4fa"/>
                    <line x1="30" y1="27" x2="30" y2="33" stroke="white" strokeWidth="1.5" strokeLinecap="round"/>
                    <line x1="27" y1="30" x2="33" y2="30" stroke="white" strokeWidth="1.5" strokeLinecap="round"/>
                  </svg>
                </div>
                <div className="text-center">
                  <h1 className="text-3xl font-bold text-white tracking-tight">PDF Annotator</h1>
                  <p className="mt-1 text-white/40 text-sm">Open a PDF file to start reading and annotating</p>
                </div>
                <button
                  id="btn-open-file-welcome"
                  onClick={handleOpenFile}
                  className="px-6 py-3 rounded-xl bg-accent-400 text-surface-950 font-semibold text-sm
                             hover:bg-accent-500 active:scale-95 transition-all duration-150 cursor-pointer
                             flex items-center gap-2 shadow-lg shadow-accent-400/20"
                >
                  <span>Open PDF</span>
                  <kbd className="px-1.5 py-0.5 rounded text-xs bg-surface-950/20 font-mono">Ctrl+O</kbd>
                </button>
              </div>

              {/* ── Recent files ────────────────────────────────────── */}
              <div
                className="relative z-10 w-full animate-slide-up"
                style={{
                  maxWidth: "min(680px, 90vw)",
                  animationDelay: "0.05s",
                }}
              >
                <RecentFilesList
                  recentFiles={recentFiles}
                  loading={recentLoading}
                  onOpen={handleOpenRecentFile}
                  onRemove={removeRecent}
                  onTogglePin={togglePinRecent}
                />
              </div>

              <div className="relative z-10 flex flex-col items-center gap-2 text-white/20 text-xs">
                <p>Q=Pen · W=Highlight · E=Eraser · R=Shape · T=Text · V=Select</p>
                <p>Ctrl+Scroll or +/− to zoom · Space to pan · Ctrl+Z to undo</p>
              </div>
            </section>
            )}
            </div>
            {/* /Placeholder */}

          </div>
          <FloatingToolbar visible={pdfViewReady} />
        </main>

        {/* ── Status bar ─────────────────────────────────────────────── */}
        <footer className="flex items-center justify-between px-4 py-1.5 bg-surface-900 border-t border-white/5 select-none flex-shrink-0">
          <div className="flex items-center gap-3">
            <span className="text-xs text-white/25 font-mono">
              {filePath ? filePath.split(/[\\\/]/).pop() : "No file open"}
            </span>
          </div>
          <div className="flex items-center gap-4 text-xs text-white/25 font-mono">
            {filePath && (
              <>
                {/* Active tool indicator */}
                <span
                  className="flex items-center gap-1"
                  style={{
                    color: isPanning ? "rgba(137,180,250,0.7)" : "rgba(255,255,255,0.25)",
                  }}
                >
                  {isPanning ? "🖐 Pan" : activeTool.toUpperCase()}
                </span>
                {/* Color dot */}
                <span
                  className="w-2.5 h-2.5 rounded-full flex-shrink-0 inline-block"
                  style={{ background: color === "#1e1e2e" ? "#e0e0f0" : color }}
                />
                <span className="tabular-nums">{formatZoom(scale)}</span>
                <span className="tabular-nums">
                  Page {currentPage} / {totalPages || "—"}
                </span>
              </>
            )}
            <span className="flex items-center gap-1">
              <span className={`w-1.5 h-1.5 rounded-full ${isSaving ? 'bg-accent-400 animate-spin' : 'bg-ok animate-pulse-soft'}`} />
              {isSaving ? "Saving..." : "Ready"}
            </span>
          </div>
        </footer>
      </div>
    </ToastProvider>
  );
}

export default App;
