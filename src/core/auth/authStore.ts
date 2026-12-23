import { create } from 'zustand'
import { jwtDecode } from 'jwt-decode'

interface JwtClaims { sub?: string; sid?: string; did?: string; exp?: number; iat?: number }

export type AuthStatus = 'booting' | 'signedOut' | 'signedIn'

interface AuthState {
  status: AuthStatus
  token: string | null
  userId: string | null
  deviceId: string | null
  /** Shown on the sign-in screen after a forced sign-out (session revoked, account suspended, …). */
  notice: string | null
  setSession: (s: { token: string; userId: string; deviceId: string }) => void
  signOutLocal: (notice?: string | null) => void
  clearNotice: () => void
  getTokenExpiry: () => Date | null
}

export const useAuthStore = create<AuthState>((set, get) => ({
  status: 'booting',
  token: null,
  userId: null,
  deviceId: null,
  notice: null,
  setSession: ({ token, userId, deviceId }) =>
    set({ status: 'signedIn', token, userId, deviceId, notice: null }),
  signOutLocal: (notice = null) =>
    set({ status: 'signedOut', token: null, userId: null, deviceId: null, notice }),
  clearNotice: () => set({ notice: null }),
  getTokenExpiry: () => {
    const token = get().token
    if (!token) return null
    try {
      const { exp } = jwtDecode<JwtClaims>(token)
      return exp ? new Date(exp * 1000) : null
    } catch {
      return null
    }
  }
}))
