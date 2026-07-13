/**
 * Toast.tsx — Lightweight toast notification system.
 *
 * Usage:
 *   1. Wrap your app with <ToastProvider>
 *   2. Call useToast().show("message") anywhere inside the tree
 */
import React, {
  createContext,
  useCallback,
  useContext,
  useRef,
  useState,
} from "react";

// ─── Types ────────────────────────────────────────────────────────────────────

type ToastKind = "info" | "error" | "warning";

interface ToastEntry {
  id: number;
  message: string;
  kind: ToastKind;
}

interface ToastContextValue {
  show: (message: string, kind?: ToastKind) => void;
}

// ─── Context ──────────────────────────────────────────────────────────────────

const ToastContext = createContext<ToastContextValue>({
  show: () => undefined,
});

export function useToast(): ToastContextValue {
  return useContext(ToastContext);
}

// ─── Provider ─────────────────────────────────────────────────────────────────

const TOAST_DURATION_MS = 3500;

export const ToastProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const [toasts, setToasts] = useState<ToastEntry[]>([]);
  const counterRef = useRef(0);

  const show = useCallback((message: string, kind: ToastKind = "info") => {
    const id = ++counterRef.current;
    setToasts((prev) => [...prev, { id, message, kind }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, TOAST_DURATION_MS);
  }, []);

  const dismiss = useCallback((id: number) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  return (
    <ToastContext.Provider value={{ show }}>
      {children}

      {/* Toast container — fixed bottom-right */}
      <div
        style={{
          position: "fixed",
          bottom: "1.5rem",
          right: "1.5rem",
          zIndex: 9999,
          display: "flex",
          flexDirection: "column",
          gap: "0.5rem",
          pointerEvents: "none",
        }}
        aria-live="polite"
        aria-label="Notifications"
      >
        {toasts.map((t) => (
          <div
            key={t.id}
            role="alert"
            onClick={() => dismiss(t.id)}
            style={{
              pointerEvents: "auto",
              cursor: "pointer",
              display: "flex",
              alignItems: "center",
              gap: "0.5rem",
              padding: "0.65rem 1rem",
              borderRadius: "0.75rem",
              backdropFilter: "blur(16px)",
              WebkitBackdropFilter: "blur(16px)",
              background:
                t.kind === "error"
                  ? "rgba(239,68,68,0.15)"
                  : t.kind === "warning"
                  ? "rgba(251,191,36,0.15)"
                  : "rgba(255,255,255,0.08)",
              border:
                t.kind === "error"
                  ? "1px solid rgba(239,68,68,0.35)"
                  : t.kind === "warning"
                  ? "1px solid rgba(251,191,36,0.35)"
                  : "1px solid rgba(255,255,255,0.12)",
              boxShadow: "0 4px 24px rgba(0,0,0,0.45)",
              color: "rgba(255,255,255,0.9)",
              fontSize: "0.8125rem",
              fontWeight: 500,
              maxWidth: "22rem",
              animation: "toast-in 0.22s ease",
              userSelect: "none",
            }}
          >
            {/* Icon */}
            <span style={{ fontSize: "1rem", flexShrink: 0 }}>
              {t.kind === "error" ? "⚠️" : t.kind === "warning" ? "⚡" : "ℹ️"}
            </span>
            <span style={{ flex: 1 }}>{t.message}</span>
            <span
              style={{
                opacity: 0.4,
                fontSize: "0.75rem",
                flexShrink: 0,
              }}
            >
              ✕
            </span>
          </div>
        ))}
      </div>

      <style>{`
        @keyframes toast-in {
          from { opacity: 0; transform: translateX(1rem) scale(0.96); }
          to   { opacity: 1; transform: translateX(0) scale(1); }
        }
      `}</style>
    </ToastContext.Provider>
  );
};
