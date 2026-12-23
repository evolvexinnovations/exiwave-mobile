import AsyncStorage from '@react-native-async-storage/async-storage'
import * as SecureStore from 'expo-secure-store'
import * as Crypto from 'expo-crypto'
import { create } from 'zustand'
import { twoStepApi } from '../../modules/parity'
import { ApiError } from '../../shared/errors'
import {
  emptyRecord, parseRecord, normaliseRecord, afterCorrectPin, afterWrongPin, cooldownLeft, decideCheck,
  makeStoredPin, checkStoredPin, parseStoredPin, isValidPin, type RecheckRecord, type CheckOutcome
} from './twoStepModel'

/**
 * Weekly two-step PIN check: per-account record (last correct PIN time, wrong-PIN count, wait) in
 * AsyncStorage, and a salted hash of the PIN in secure storage so the check also works offline.
 * The rules live in twoStepModel.ts; TwoStepRecheckGate shows the prompt.
 */
const KEY = 'exiwave-2sv-recheck-v1'
const pinKey = (userId: string) => `exiwave_2sv_pin_${userId.replace(/[^A-Za-z0-9._-]/g, '')}`
const secureOpts: SecureStore.SecureStoreOptions = { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY }
const sha256 = (input: string) => Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, input, { encoding: Crypto.CryptoEncoding.HEX })

interface RecheckState {
  loaded: boolean
  records: Record<string, RecheckRecord>
}

export const useTwoStepRecheck = create<RecheckState>(() => ({ loaded: false, records: {} }))

let loading: Promise<void> | null = null
export function loadTwoStepRecords(): Promise<void> {
  if (useTwoStepRecheck.getState().loaded) return Promise.resolve()
  if (!loading) {
    loading = (async () => {
      let records: Record<string, RecheckRecord> = {}
      try {
        const raw = JSON.parse((await AsyncStorage.getItem(KEY)) ?? '{}') as Record<string, unknown>
        for (const [id, r] of Object.entries(raw ?? {})) records[id] = parseRecord(r)
      } catch { records = {} }
      useTwoStepRecheck.setState({ loaded: true, records })
    })().finally(() => { loading = null })
  }
  return loading
}

export function recordFor(userId: string): RecheckRecord {
  return useTwoStepRecheck.getState().records[userId] ?? emptyRecord()
}

async function save(userId: string, r: RecheckRecord): Promise<void> {
  await loadTwoStepRecords()
  const records = { ...useTwoStepRecheck.getState().records, [userId]: r }
  useTwoStepRecheck.setState({ records })
  try { await AsyncStorage.setItem(KEY, JSON.stringify(records)) } catch { /* kept in memory for this run */ }
}

/** Keep the record in step with the profile: "two-step on" remembered, and the 7 days started if unknown. */
export async function syncTwoStepEnabled(userId: string, enabled: boolean, now = Date.now()): Promise<RecheckRecord> {
  await loadTwoStepRecords()
  const cur = recordFor(userId)
  if (!enabled) {
    if (cur.enabled || cur.lastOkAt != null || cur.failures) await save(userId, emptyRecord())
    return emptyRecord()
  }
  const next = normaliseRecord({ ...cur, enabled: true }, now)
  if (next !== cur || !cur.enabled) await save(userId, next)
  return next
}

async function storeLocalPin(userId: string, pin: string): Promise<void> {
  try {
    const stored = await makeStoredPin(userId, pin, Array.from(Crypto.getRandomBytes(16), (b) => b.toString(16).padStart(2, '0')).join(''), sha256)
    await SecureStore.setItemAsync(pinKey(userId), JSON.stringify(stored), secureOpts)
  } catch { /* offline checks just won't be possible */ }
}

/** The PIN was just set, or entered correctly at sign-in: the next weekly check is 7 days from now. */
export async function markPinVerified(userId: string | null | undefined, pin?: string): Promise<void> {
  if (!userId) return
  await loadTwoStepRecords()
  await save(userId, afterCorrectPin(recordFor(userId), Date.now()))
  if (pin && isValidPin(pin)) await storeLocalPin(userId, pin)
}

/** Two-step turned off: forget the schedule and the local hash. */
export async function clearTwoStepLocal(userId: string | null | undefined): Promise<void> {
  if (!userId) return
  await save(userId, emptyRecord())
  try { await SecureStore.deleteItemAsync(pinKey(userId), secureOpts) } catch { /* nothing stored */ }
}

/** Check a PIN for the weekly prompt (and the "Check your PIN" button). Updates the record. */
export async function checkTwoStepPin(userId: string, pin: string): Promise<CheckOutcome> {
  await loadTwoStepRecords()
  const now = Date.now()
  const cur = recordFor(userId)
  if (cooldownLeft(cur, now) > 0) return 'cooldown'
  let server: 'ok' | 'wrong' | 'network' | 'rateLimited'
  try {
    server = (await twoStepApi.check(pin)).ok ? 'ok' : 'wrong'
  } catch (e) {
    const kind = e instanceof ApiError ? e.kind : 'NETWORK'
    server = kind === 'RATE_LIMITED' ? 'rateLimited' : kind === 'VALIDATION' ? 'wrong' : 'network'
  }
  let local: boolean | null = null
  if (server === 'network') {
    try {
      const stored = parseStoredPin(await SecureStore.getItemAsync(pinKey(userId), secureOpts))
      local = stored ? await checkStoredPin(userId, pin, stored, sha256) : null
    } catch { local = null }
  }
  const out = decideCheck(server, local)
  if (out === 'ok') await markPinVerified(userId, server === 'ok' ? pin : undefined)
  else if (out === 'wrong') await save(userId, afterWrongPin(cur, Date.now()))
  return out
}
