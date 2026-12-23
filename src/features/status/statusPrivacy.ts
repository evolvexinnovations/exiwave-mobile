import { create } from 'zustand'
import { persist, createJSONStorage } from 'zustand/middleware'
import AsyncStorage from '@react-native-async-storage/async-storage'

/**
 * Who sees my status updates (WhatsApp-style), applied to every new status:
 *  - CONTACTS:        all my contacts
 *  - CONTACTS_EXCEPT: my contacts except the people I pick
 *  - SELECTED:        only the people I pick
 * The server enforces it per status (it keeps the audience list and refuses everyone else, including
 * for the status's photo/video). Changing this affects new statuses, not ones already posted.
 */
import { audienceFor, type StatusAudience } from './audience'
export type { StatusAudience } from './audience'

type State = {
  mode: StatusAudience
  except: string[]
  only: string[]
  /** "Allow sharing": viewers may share / save my statuses (written into each new status' body). */
  allowShare: boolean
  setMode: (m: StatusAudience) => void
  setExcept: (ids: string[]) => void
  setOnly: (ids: string[]) => void
  setAllowShare: (v: boolean) => void
}

export const useStatusPrivacy = create<State>()(
  persist(
    (set) => ({
      mode: 'CONTACTS',
      except: [],
      only: [],
      allowShare: true,
      setMode: (mode) => set({ mode }),
      setExcept: (except) => set({ except: [...new Set(except)].slice(0, 500) }),
      setOnly: (only) => set({ only: [...new Set(only)].slice(0, 500) }),
      setAllowShare: (allowShare) => set({ allowShare })
    }),
    { name: 'exiwave.status.privacy', storage: createJSONStorage(() => AsyncStorage), partialize: (s) => ({ mode: s.mode, except: s.except, only: s.only, allowShare: s.allowShare }) }
  )
)

/** The audience to send with a new status (see audienceFor). */
export function currentAudience(): { audience: StatusAudience; audienceUserIds?: string[] } {
  return audienceFor(useStatusPrivacy.getState())
}

/** The "Allow sharing" choice for a new status (stored in its body, see withAllowShare). */
export function currentAllowShare(): boolean {
  return useStatusPrivacy.getState().allowShare !== false
}
