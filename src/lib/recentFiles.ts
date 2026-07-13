/**
 * recentFiles.ts — TypeScript types and thin invoke() wrappers
 * for the Recent Files Rust commands.
 */
import { invoke } from "@tauri-apps/api/core";

// ─── Types ────────────────────────────────────────────────────────────────────

export interface RecentFile {
  /** SHA-256 hex hash of the canonicalized path — stable primary key */
  id: string;
  /** Absolute path to the PDF on disk */
  path: string;
  /** Filename component only, e.g. "report.pdf" */
  file_name: string;
  /** File size in bytes (null if unreadable) */
  file_size: number | null;
  /** Unix timestamp in milliseconds of the last open */
  last_opened_at: number;
  /** Last page viewed (1-based), for resuming on reopen */
  last_page: number;
  /** Optional thumbnail image path (not yet implemented) */
  thumbnail_path: string | null;
  /** Whether this entry is pinned to the top */
  pinned: boolean;
  /** Whether the file still exists on disk (checked at query time) */
  exists: boolean;
}

// ─── Invoke wrappers ──────────────────────────────────────────────────────────

/**
 * Upsert a file into `recent_files`.
 * Call this right after a PDF successfully opens.
 */
export async function addOrUpdateRecentFile(path: string): Promise<RecentFile> {
  return invoke<RecentFile>("add_or_update_recent_file", { path });
}

/**
 * Fetch all recent files ordered by pinned DESC, last_opened_at DESC.
 * Each entry has an `exists` field set by the Rust side (fs::metadata check).
 */
export async function getRecentFiles(limit?: number): Promise<RecentFile[]> {
  return invoke<RecentFile[]>("get_recent_files", { limit: limit ?? null });
}

/**
 * Permanently remove a file from the recents list by its ID.
 */
export async function removeRecentFile(id: string): Promise<void> {
  return invoke<void>("remove_recent_file", { id });
}

/**
 * Toggle the pinned state of a recent file entry.
 */
export async function togglePinRecentFile(id: string): Promise<void> {
  return invoke<void>("toggle_pin_recent_file", { id });
}

/**
 * Update the last-viewed page for a file. Debounce calls to ~1s on the
 * call site to avoid excessive SQLite writes on every page scroll.
 */
export async function updateLastPage(id: string, page: number): Promise<void> {
  return invoke<void>("update_last_page", { id, page });
}

// ─── Utility ─────────────────────────────────────────────────────────────────

/**
 * Format a unix-ms timestamp as a human-readable relative time string,
 * e.g. "just now", "5 minutes ago", "2 hours ago", "3 days ago".
 */
export function relativeTime(timestampMs: number): string {
  const diffMs = Date.now() - timestampMs;
  const diffSec = Math.floor(diffMs / 1000);
  if (diffSec < 60) return "just now";
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin} minute${diffMin !== 1 ? "s" : ""} ago`;
  const diffHour = Math.floor(diffMin / 60);
  if (diffHour < 24) return `${diffHour} hour${diffHour !== 1 ? "s" : ""} ago`;
  const diffDay = Math.floor(diffHour / 24);
  if (diffDay < 30) return `${diffDay} day${diffDay !== 1 ? "s" : ""} ago`;
  const diffMonth = Math.floor(diffDay / 30);
  if (diffMonth < 12)
    return `${diffMonth} month${diffMonth !== 1 ? "s" : ""} ago`;
  const diffYear = Math.floor(diffMonth / 12);
  return `${diffYear} year${diffYear !== 1 ? "s" : ""} ago`;
}
