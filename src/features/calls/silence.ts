import { queryClient } from '../../core/query'
import { usePhonebook } from '../contacts/phonebook'
import { useAuthStore } from '../../core/auth/authStore'
import { useR8Prefs } from '../security/r8Prefs'
import { shouldSilence } from './silenceModel'

/**
 * Everyone this phone knows: ExiWave contacts (the cached ['contacts'] list) plus people matched from
 * the phone's address book. null when neither has loaded yet (then nothing is silenced).
 */
function knownPeople(): Set<string> | null {
  const list = queryClient.getQueryData<{ userId: string }[]>(['contacts'])
  const pb = usePhonebook.getState()
  if (!list && !pb.hydrated) return null
  const s = new Set<string>(Object.keys(pb.names ?? {}))
  for (const c of list ?? []) if (c.userId) s.add(c.userId)
  return s
}

/** Called where an incoming 1:1 call would start ringing. True = don't ring; it's recorded as silenced. */
export function silenceIfUnknown(callId: string, callerId: string | null | undefined): boolean {
  const prefs = useR8Prefs.getState()
  const silence = shouldSilence({ enabled: prefs.silenceUnknown, callerId, isGroup: false, myId: useAuthStore.getState().userId, known: prefs.silenceUnknown ? knownPeople() : null })
  if (silence) prefs.markSilenced(callId)
  return silence
}
