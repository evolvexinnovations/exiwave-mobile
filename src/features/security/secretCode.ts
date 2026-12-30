import * as SecureStore from 'expo-secure-store'
import * as Crypto from 'expo-crypto'
import { create } from 'zustand'
import { useR8Prefs } from './r8Prefs'
import { makeStoredSecret, checkSecret, parseStoredSecret, bytesToHex, type StoredSecret } from './secretCodeModel'

/**
 * Chat-lock secret code storage. Only `{salt, sha256(salt+code)}` is written, to the phone's secure
 * storage (Android Keystore-backed); the code itself is never kept anywhere.
 */
const KEY = 'exiwave_chatlock_secret_v1'
const opts: SecureStore.SecureStoreOptions = { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY }

const sha256 = (input: string) => Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, input, { encoding: Crypto.CryptoEncoding.HEX })

let cached: StoredSecret | null | undefined

async function load(): Promise<StoredSecret | null> {
  if (cached !== undefined) return cached
  try { cached = parseStoredSecret(await SecureStore.getItemAsync(KEY, opts)) } catch { cached = null }
  // Keep the chat list's flag in step with what is really stored (e.g. after a restore).
  if (useR8Prefs.getState().hasSecret !== !!cached) useR8Prefs.getState().setHasSecret(!!cached)
  return cached
}

export async function syncSecretFlag(): Promise<void> { await load() }

export async function setSecretCode(code: string): Promise<void> {
  const stored = await makeStoredSecret(code, bytesToHex(Crypto.getRandomBytes(16)), sha256)
  await SecureStore.setItemAsync(KEY, JSON.stringify(stored), opts)
  cached = stored
  useR8Prefs.getState().setHasSecret(true)
}

export async function removeSecretCode(): Promise<void> {
  try { await SecureStore.deleteItemAsync(KEY, opts) } catch { /* nothing stored */ }
  cached = null
  useR8Prefs.getState().setHasSecret(false)
}

export async function verifySecretCode(code: string): Promise<boolean> {
  return checkSecret(code, await load(), sha256)
}

/**
 * The code-or-biometrics prompt shown when opening a locked chat while a secret code is set.
 * `authenticateForChat` asks through this store; UnlockPromptHost (mounted in the root layout) answers.
 */
type Pending = { id: number; name: string; resolve: (ok: boolean) => void }
let seq = 0
interface PromptState { pending: Pending | null; hostMounted: boolean; ask: (name: string) => Promise<boolean>; finish: (ok: boolean) => void }
export const useUnlockPrompt = create<PromptState>((set, get) => ({
  pending: null,
  hostMounted: false,
  ask: (name) => new Promise<boolean>((resolve) => {
    get().pending?.resolve(false)
    set({ pending: { id: ++seq, name, resolve } })
  }),
  finish: (ok) => { const p = get().pending; set({ pending: null }); p?.resolve(ok) }
}))
