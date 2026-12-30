import AsyncStorage from '@react-native-async-storage/async-storage'
import { installEpochFrom, hiddenBeforeInstall } from './installEpochModel'

/**
 * 18 Dec (owner: "uninstalled without a backup and installed again — the groups and call history are still
 * there"): like WhatsApp, a fresh install that didn't restore a backup starts clean. Groups you're still in stay
 * yours, but they only come into the chat list when something new happens in them; calls from before this
 * install aren't listed. Nothing is deleted on the server — restoring a backup (or this app being an update, not
 * a fresh install) shows everything as before.
 */
const KEY = 'exi.installEpoch.v1'
let epochMs = 0

/** Run once at start, before anything else writes to storage (an empty storage = a fresh install). */
export async function initInstallEpoch(now = Date.now()): Promise<void> {
  try {
    const saved = await AsyncStorage.getItem(KEY)
    if (saved !== null) { epochMs = Number(saved) || 0; return }
    const keys = await AsyncStorage.getAllKeys()
    epochMs = installEpochFrom(keys.length, now)
    await AsyncStorage.setItem(KEY, String(epochMs))
  } catch { epochMs = 0 }
}

/** A backup was restored: show everything from before again. */
export async function forgetInstallEpoch(): Promise<void> {
  epochMs = 0
  try { await AsyncStorage.setItem(KEY, '0') } catch { /* ignore */ }
}

export function installEpoch(): number { return epochMs }

/** Leave out what happened before this (fresh, not restored) install. */
export function sinceInstall<T>(items: T[], at: (x: T) => string | null | undefined): T[] {
  return epochMs ? items.filter((x) => !hiddenBeforeInstall(at(x), epochMs)) : items
}
