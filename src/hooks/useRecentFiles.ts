/**
 * useRecentFiles — React hook that manages the list of recently opened PDFs.
 *
 * Exposes:
 *   recentFiles  — current list (ordered by pinned DESC, last_opened_at DESC)
 *   loading      — true while the initial fetch is in flight
 *   error        — error message string if the last operation failed
 *   refresh()    — manually re-fetch the list
 *   remove(id)   — delete an entry then refresh
 *   togglePin(id)— toggle pinned state then refresh
 */
import { useState, useEffect, useCallback } from "react";
import type { RecentFile } from "../lib/recentFiles";
import {
  getRecentFiles,
  removeRecentFile,
  togglePinRecentFile,
} from "../lib/recentFiles";

export interface UseRecentFilesReturn {
  recentFiles: RecentFile[];
  loading: boolean;
  error: string | null;
  refresh: () => Promise<void>;
  remove: (id: string) => Promise<void>;
  togglePin: (id: string) => Promise<void>;
}

export function useRecentFiles(): UseRecentFilesReturn {
  const [recentFiles, setRecentFiles] = useState<RecentFile[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const files = await getRecentFiles();
      setRecentFiles(files);
    } catch (err) {
      console.error("[useRecentFiles] fetch failed:", err);
      setError(String(err));
    } finally {
      setLoading(false);
    }
  }, []);

  // Initial load
  useEffect(() => {
    refresh();
  }, [refresh]);

  const remove = useCallback(
    async (id: string) => {
      try {
        await removeRecentFile(id);
        // Optimistic update — remove from local state immediately
        setRecentFiles((prev) => prev.filter((f) => f.id !== id));
      } catch (err) {
        console.error("[useRecentFiles] remove failed:", err);
        setError(String(err));
      }
    },
    []
  );

  const togglePin = useCallback(
    async (id: string) => {
      try {
        await togglePinRecentFile(id);
        // Re-fetch to get the correct ordering (pinned items float to top)
        await refresh();
      } catch (err) {
        console.error("[useRecentFiles] togglePin failed:", err);
        setError(String(err));
      }
    },
    [refresh]
  );

  return { recentFiles, loading, error, refresh, remove, togglePin };
}
