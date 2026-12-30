// Minimal browser-storage shim so modules that persist zustand state to AsyncStorage can load under node.
const mem = new Map<string, string>()
;(globalThis as any).window ??= globalThis
;(globalThis as any).localStorage ??= {
  getItem: (k: string) => mem.get(k) ?? null,
  setItem: (k: string, v: string) => void mem.set(k, v),
  removeItem: (k: string) => void mem.delete(k),
}
