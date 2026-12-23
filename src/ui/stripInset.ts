import { create } from 'zustand'

/** Height of the slim offline / back-online strip below the status bar. */
export const STRIP_HEIGHT = 28
/** How far screens move down while the strip shows (0 otherwise) — set by OfflineBanner, read by Screen. */
export const useStripInset = create<{ inset: number }>(() => ({ inset: 0 }))
