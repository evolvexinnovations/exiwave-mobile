import { create } from 'zustand'

/** 15 Dec: "Ask Exi" from the photo viewer - the photo waits here until the Exi screen picks it up. */
export const useExiHandoff = create<{ image: { uri: string; width?: number; height?: number; mimeType?: string } | null; give: (img: { uri: string; width?: number; height?: number; mimeType?: string }) => void; take: () => { uri: string; width?: number; height?: number; mimeType?: string } | null }>((set, get) => ({
  image: null,
  give: (image) => set({ image }),
  take: () => { const i = get().image; if (i) set({ image: null }); return i }
}))
