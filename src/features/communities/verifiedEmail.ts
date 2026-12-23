import { create } from 'zustand'
import { persist, createJSONStorage } from 'zustand/middleware'
import AsyncStorage from '@react-native-async-storage/async-storage'

/**
 * The official work email the manager proved for each community (kept on this phone only), so the request form
 * can use exactly that address as its contact email — the server only accepts a request whose contact email
 * is the proven one.
 */
export const useVerifiedEmail = create<{ byCircle: Record<string, string>; set: (circleId: string, email: string) => void }>()(
  persist((set) => ({ byCircle: {}, set: (circleId, email) => set((s) => ({ byCircle: { ...s.byCircle, [circleId]: email.trim().toLowerCase() } })) }),
    { name: 'exiwave.verify.email', storage: createJSONStorage(() => AsyncStorage) })
)

/** Does the typed contact email match the proven address (when we know it)? */
export function matchesVerified(typed: string, verified: string | undefined): boolean {
  if (!verified) return true // proven on another device: the server is the judge
  return typed.trim().toLowerCase() === verified
}
