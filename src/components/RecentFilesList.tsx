/**
 * RecentFilesList.tsx — Grid of recently opened PDF cards.
 *
 * Props:
 *   recentFiles    — from useRecentFiles()
 *   loading        — show skeleton while loading
 *   onOpen(path, lastPage) — called when a valid file card is clicked
 *   onRemove(id)   — called when the ✕ button is clicked
 *   onTogglePin(id)— called when the pin button is clicked
 */
import React, { useState } from "react";
import type { RecentFile } from "../lib/recentFiles";
import { relativeTime } from "../lib/recentFiles";
import { useToast } from "./Toast";

// ─── Props ────────────────────────────────────────────────────────────────────

interface RecentFilesListProps {
  recentFiles: RecentFile[];
  loading: boolean;
  onOpen: (path: string, lastPage: number) => void;
  onRemove: (id: string) => void;
  onTogglePin: (id: string) => void;
}

// ─── Empty state ─────────────────────────────────────────────────────────────

const EmptyState: React.FC = () => (
  <div
    style={{
      display: "flex",
      flexDirection: "column",
      alignItems: "center",
      gap: "0.75rem",
      padding: "2rem 1rem",
      opacity: 0.45,
    }}
  >
    <svg
      width="48"
      height="48"
      viewBox="0 0 48 48"
      fill="none"
      style={{ opacity: 0.6 }}
    >
      <rect
        x="8"
        y="6"
        width="26"
        height="34"
        rx="4"
        stroke="white"
        strokeWidth="1.5"
        strokeDasharray="4 3"
      />
      <line
        x1="14"
        y1="16"
        x2="28"
        y2="16"
        stroke="white"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeOpacity="0.5"
      />
      <line
        x1="14"
        y1="22"
        x2="28"
        y2="22"
        stroke="white"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeOpacity="0.5"
      />
      <line
        x1="14"
        y1="28"
        x2="22"
        y2="28"
        stroke="white"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeOpacity="0.5"
      />
    </svg>
    <p style={{ margin: 0, fontSize: "0.875rem", color: "white" }}>
      No recent files
    </p>
    <p style={{ margin: 0, fontSize: "0.75rem", color: "rgba(255,255,255,0.5)" }}>
      Files you open will appear here
    </p>
  </div>
);

// ─── Skeleton card ────────────────────────────────────────────────────────────

const SkeletonCard: React.FC = () => (
  <div
    style={{
      background: "rgba(255,255,255,0.04)",
      borderRadius: "0.75rem",
      border: "1px solid rgba(255,255,255,0.06)",
      padding: "0.875rem",
      height: "5.5rem",
      animation: "skeleton-pulse 1.4s ease-in-out infinite",
    }}
  />
);

// ─── File card ────────────────────────────────────────────────────────────────

interface FileCardProps {
  file: RecentFile;
  onOpen: () => void;
  onRemove: () => void;
  onTogglePin: () => void;
}

const FileCard: React.FC<FileCardProps> = ({
  file,
  onOpen,
  onRemove,
  onTogglePin,
}) => {
  const [hovered, setHovered] = useState(false);
  const { show: showToast } = useToast();

  const handleClick = () => {
    if (!file.exists) {
      showToast(
        `"${file.file_name}" could not be found at its saved location.`,
        "warning"
      );
      return;
    }
    onOpen();
  };

  const cardOpacity = file.exists ? 1 : 0.45;
  const borderColor = hovered
    ? file.exists
      ? "rgba(137,180,250,0.35)"
      : "rgba(255,255,255,0.08)"
    : "rgba(255,255,255,0.06)";
  const bgColor = hovered
    ? "rgba(255,255,255,0.07)"
    : "rgba(255,255,255,0.04)";

  return (
    <div
      onClick={handleClick}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => e.key === "Enter" && handleClick()}
      aria-label={`Open ${file.file_name}`}
      style={{
        position: "relative",
        background: bgColor,
        borderRadius: "0.75rem",
        border: `1px solid ${borderColor}`,
        padding: "0.875rem",
        cursor: file.exists ? "pointer" : "default",
        opacity: cardOpacity,
        transition: "background 0.15s, border-color 0.15s, opacity 0.15s",
        display: "flex",
        flexDirection: "column",
        gap: "0.35rem",
        outline: "none",
        // Subtle glow on hover for existing files
        boxShadow:
          hovered && file.exists
            ? "0 0 0 1px rgba(137,180,250,0.1), 0 4px 20px rgba(0,0,0,0.35)"
            : "0 2px 8px rgba(0,0,0,0.2)",
      }}
    >
      {/* ── Top row: PDF icon + filename ─────────────────────────────── */}
      <div style={{ display: "flex", alignItems: "flex-start", gap: "0.5rem" }}>
        {/* PDF icon */}
        <div
          style={{
            width: "2rem",
            height: "2rem",
            borderRadius: "0.375rem",
            background: file.exists
              ? "linear-gradient(135deg, rgba(137,180,250,0.25), rgba(137,180,250,0.1))"
              : "rgba(255,255,255,0.06)",
            border: "1px solid rgba(137,180,250,0.2)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            flexShrink: 0,
            fontSize: "0.7rem",
            fontWeight: 700,
            color: file.exists ? "rgba(137,180,250,0.9)" : "rgba(255,255,255,0.3)",
            letterSpacing: "0.02em",
          }}
        >
          PDF
        </div>

        {/* Filename */}
        <div style={{ flex: 1, minWidth: 0 }}>
          <p
            style={{
              margin: 0,
              fontSize: "0.8125rem",
              fontWeight: 600,
              color: "rgba(255,255,255,0.88)",
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap",
            }}
            title={file.file_name}
          >
            {file.file_name}
          </p>
          {/* "File not found" badge */}
          {!file.exists && (
            <span
              style={{
                display: "inline-block",
                marginTop: "0.2rem",
                fontSize: "0.65rem",
                fontWeight: 600,
                color: "rgba(251,191,36,0.85)",
                background: "rgba(251,191,36,0.12)",
                border: "1px solid rgba(251,191,36,0.25)",
                borderRadius: "0.25rem",
                padding: "0 0.35rem",
                lineHeight: "1.4",
              }}
            >
              File not found
            </span>
          )}
        </div>

        {/* Action buttons — visible on hover */}
        <div
          style={{
            display: "flex",
            gap: "0.2rem",
            opacity: hovered ? 1 : 0,
            transition: "opacity 0.15s",
            flexShrink: 0,
          }}
        >
          {/* Pin button */}
          <button
            onClick={(e) => {
              e.stopPropagation();
              onTogglePin();
            }}
            title={file.pinned ? "Unpin" : "Pin to top"}
            style={{
              width: "1.5rem",
              height: "1.5rem",
              borderRadius: "0.35rem",
              border: "none",
              background: file.pinned
                ? "rgba(137,180,250,0.2)"
                : "rgba(255,255,255,0.06)",
              color: file.pinned
                ? "rgba(137,180,250,0.9)"
                : "rgba(255,255,255,0.45)",
              cursor: "pointer",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              fontSize: "0.7rem",
              transition: "background 0.15s, color 0.15s",
            }}
          >
            📌
          </button>

          {/* Remove button */}
          <button
            onClick={(e) => {
              e.stopPropagation();
              onRemove();
            }}
            title="Remove from recents"
            style={{
              width: "1.5rem",
              height: "1.5rem",
              borderRadius: "0.35rem",
              border: "none",
              background: "rgba(255,255,255,0.06)",
              color: "rgba(255,255,255,0.4)",
              cursor: "pointer",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              fontSize: "0.65rem",
              transition: "background 0.15s, color 0.15s",
            }}
            onMouseEnter={(e) => {
              (e.currentTarget as HTMLButtonElement).style.background =
                "rgba(239,68,68,0.15)";
              (e.currentTarget as HTMLButtonElement).style.color =
                "rgba(239,68,68,0.9)";
            }}
            onMouseLeave={(e) => {
              (e.currentTarget as HTMLButtonElement).style.background =
                "rgba(255,255,255,0.06)";
              (e.currentTarget as HTMLButtonElement).style.color =
                "rgba(255,255,255,0.4)";
            }}
          >
            ✕
          </button>
        </div>
      </div>

      {/* ── Bottom row: metadata ───────────────────────────────────────── */}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: "0.5rem",
          fontSize: "0.7rem",
          color: "rgba(255,255,255,0.35)",
          marginTop: "0.1rem",
        }}
      >
        {/* Pinned indicator */}
        {file.pinned && (
          <span style={{ color: "rgba(137,180,250,0.6)", fontSize: "0.65rem" }}>
            📌 Pinned
          </span>
        )}

        {/* Last opened time */}
        <span>{relativeTime(file.last_opened_at)}</span>

        {/* Last page */}
        {file.last_page > 1 && (
          <>
            <span style={{ opacity: 0.4 }}>·</span>
            <span>p.{file.last_page}</span>
          </>
        )}

        {/* File size */}
        {file.file_size != null && (
          <>
            <span style={{ opacity: 0.4 }}>·</span>
            <span>{formatBytes(file.file_size)}</span>
          </>
        )}
      </div>
    </div>
  );
};

// ─── Helper ───────────────────────────────────────────────────────────────────

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

// ─── Main component ───────────────────────────────────────────────────────────

export const RecentFilesList: React.FC<RecentFilesListProps> = ({
  recentFiles,
  loading,
  onOpen,
  onRemove,
  onTogglePin,
}) => {
  if (loading) {
    return (
      <div style={gridStyle}>
        {Array.from({ length: 4 }).map((_, i) => (
          <SkeletonCard key={i} />
        ))}
        <style>{`
          @keyframes skeleton-pulse {
            0%, 100% { opacity: 0.5; }
            50% { opacity: 1; }
          }
        `}</style>
      </div>
    );
  }

  if (recentFiles.length === 0) {
    return <EmptyState />;
  }

  return (
    <>
      <div
        style={{
          fontSize: "0.7rem",
          fontWeight: 600,
          letterSpacing: "0.08em",
          textTransform: "uppercase",
          color: "rgba(255,255,255,0.25)",
          marginBottom: "0.75rem",
        }}
      >
        Recent Files
      </div>
      <div style={gridStyle}>
        {recentFiles.map((file) => (
          <FileCard
            key={file.id}
            file={file}
            onOpen={() => onOpen(file.path, file.last_page)}
            onRemove={() => onRemove(file.id)}
            onTogglePin={() => onTogglePin(file.id)}
          />
        ))}
      </div>
    </>
  );
};

// Responsive 2-column grid
const gridStyle: React.CSSProperties = {
  display: "grid",
  gridTemplateColumns: "repeat(auto-fill, minmax(220px, 1fr))",
  gap: "0.625rem",
  width: "100%",
};

export default RecentFilesList;
