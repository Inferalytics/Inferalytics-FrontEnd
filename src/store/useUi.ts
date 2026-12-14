import { create } from 'zustand';

/** Transient UI state shared across the shell (never persisted). */
interface UiState {
  busy: boolean;            // the advisor is working on a turn
  focus: boolean;           // focus mode hides the top bar and conversation
  setBusy: (b: boolean) => void;
  setFocus: (f: boolean) => void;
}

export const useUi = create<UiState>(set => ({
  busy: false,
  focus: false,
  setBusy: busy => set({ busy }),
  setFocus: focus => set({ focus }),
}));
