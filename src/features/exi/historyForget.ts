import AsyncStorage from '@react-native-async-storage/async-storage'
import { isExchangeId } from './conversationModel'

/**
 * 12 Dec (owner): clearing a prompt or the chat must also update the server's Exi history copy. The phone removes the
 * turns at once; the server call can fail (offline, older server), so the ids wait here and are sent again next time
 * the Exi screen opens. Deleting an id twice is harmless (the server deletes nothing the second time).
 */
export const FORGET_QUEUE_KEY = 'exiwave.exi.forgetQueue'
const CHUNK = 100

type Api = { forgetHistory: (ids: string[]) => Promise<unknown> }
/** The real API, loaded only when used (keeps this module light and testable without the app's HTTP stack). */
// eslint-disable-next-line @typescript-eslint/no-require-imports
const realApi = (): Api => (require('../../modules/assistant') as typeof import('../../modules/assistant')).assistantApi

async function readQueue(): Promise<string[]> {
  try {
    const raw = await AsyncStorage.getItem(FORGET_QUEUE_KEY)
    const v = raw ? (JSON.parse(raw) as unknown) : []
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && isExchangeId(x)) : []
  } catch { return [] }
}
async function writeQueue(ids: string[]): Promise<void> {
  try { if (ids.length) await AsyncStorage.setItem(FORGET_QUEUE_KEY, JSON.stringify(ids.slice(-500))); else await AsyncStorage.removeItem(FORGET_QUEUE_KEY) } catch { /* storage unavailable */ }
}

/**
 * Sends these ids (plus any still waiting). 'none' = nothing to send, 'done' = the server confirmed,
 * 'queued' = kept for later.
 */
export async function forgetOnServer(ids: string[], api?: Api): Promise<'none' | 'done' | 'queued'> {
  const all = [...new Set([...(await readQueue()), ...ids.filter(isExchangeId)])]
  if (!all.length) return 'none'
  const a = api ?? realApi()
  const left: string[] = []
  for (let i = 0; i < all.length; i += CHUNK) {
    const part = all.slice(i, i + CHUNK)
    try { await a.forgetHistory(part) } catch { left.push(...part) }
  }
  await writeQueue(left)
  return left.length ? 'queued' : 'done'
}

/** Retry whatever is still waiting (called when the Exi screen opens). */
export async function flushForgetQueue(api?: Api): Promise<void> {
  if ((await readQueue()).length) await forgetOnServer([], api)
}
