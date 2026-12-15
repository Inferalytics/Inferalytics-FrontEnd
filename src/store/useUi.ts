import { create } from 'zustand';
import type { DesignCellEdit } from '../types/api';

/** A file that disagrees with values the user typed into the table */
export interface FileConflict { batchId: string; fileName: string; edits: DesignCellEdit[] }

/** Transient UI state shared across the shell (never persisted). */
interface UiState {
  busy: boolean;            // the advisor is working on a turn
  focus: boolean;           // focus mode hides the top bar and conversation
  fileConflict: FileConflict | null;
  setFileConflict: (c: FileConflict | null) => void;
  setBusy: (b: boolean) => void;
  setFocus: (f: boolean) => void;
}

export const useUi = create<UiState>(set => ({
  busy: false,
  focus: false,
  fileConflict: null,
  setFileConflict: fileConflict => set({ fileConflict }),
  setBusy: busy => set({ busy }),
  setFocus: focus => set({ focus }),
}));
