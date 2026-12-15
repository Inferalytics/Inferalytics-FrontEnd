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
  /** Workspace sidebar: full width or icons only (remembered on this device) */
  navExpanded: boolean;
  setNavExpanded: (v: boolean) => void;
  /** Workspace sidebar as a drawer on small screens */
  navDrawer: boolean;
  /** The sidebar opened over the conversation while the two would crowd the page */
  navPeek: boolean;
  setNavPeek: (v: boolean) => void;
  setNavDrawer: (v: boolean) => void;
}

const NAV_KEY = 'inferalytics-nav';
const savedNav = (): boolean => {
  try {
    const v = localStorage.getItem(NAV_KEY);
    if (v) return v === 'open';
  } catch { /* ignore */ }
  return typeof window !== 'undefined' ? window.innerWidth >= 1280 : true;
};

export const useUi = create<UiState>(set => ({
  busy: false,
  focus: false,
  fileConflict: null,
  setFileConflict: fileConflict => set({ fileConflict }),
  setBusy: busy => set({ busy }),
  setFocus: focus => set({ focus }),
  navExpanded: savedNav(),
  setNavExpanded: navExpanded => {
    try { localStorage.setItem(NAV_KEY, navExpanded ? 'open' : 'closed'); } catch { /* ignore */ }
    set({ navExpanded });
  },
  navDrawer: false,
  setNavDrawer: navDrawer => set({ navDrawer }),
  navPeek: false,
  setNavPeek: navPeek => set({ navPeek }),
}));
