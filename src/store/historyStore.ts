import { create } from "zustand";

/**
 * Global, cross-page undo/redo history.
 *
 * Each entry is a snapshot of ONE page's fabric JSON, taken *before* an action
 * (undo stack) or before an undo was applied (redo stack). Keeping the page
 * number in the entry means Ctrl+Z always undoes the last action, whichever
 * page it happened on — not just the page currently scrolled into view.
 */
export interface HistoryEntry {
  page: number;
  json: string;
}

const MAX_HISTORY = 100;

interface HistoryState {
  undo: HistoryEntry[];
  redo: HistoryEntry[];
  push: (entry: HistoryEntry) => void;
  popUndo: () => HistoryEntry | undefined;
  popRedo: () => HistoryEntry | undefined;
  pushRedo: (entry: HistoryEntry) => void;
  pushUndoKeepRedo: (entry: HistoryEntry) => void;
  clear: () => void;
}

export const useHistoryStore = create<HistoryState>((set, get) => ({
  undo: [],
  redo: [],

  push: (entry) =>
    set((s) => ({ undo: [...s.undo, entry].slice(-MAX_HISTORY), redo: [] })),

  popUndo: () => {
    const { undo } = get();
    const entry = undo[undo.length - 1];
    if (entry) set({ undo: undo.slice(0, -1) });
    return entry;
  },

  popRedo: () => {
    const { redo } = get();
    const entry = redo[redo.length - 1];
    if (entry) set({ redo: redo.slice(0, -1) });
    return entry;
  },

  pushRedo: (entry) => set((s) => ({ redo: [...s.redo, entry].slice(-MAX_HISTORY) })),

  /** Used by redo: record the inverse without wiping the redo stack */
  pushUndoKeepRedo: (entry) =>
    set((s) => ({ undo: [...s.undo, entry].slice(-MAX_HISTORY) })),

  clear: () => set({ undo: [], redo: [] }),
}));
