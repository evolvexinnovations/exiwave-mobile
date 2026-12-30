import * as SecureStore from 'expo-secure-store'
import { loadAllMessages, persistMessages } from '../chat/persistence'
import { useMessageStore, type ChatMessage } from '../chat/messageStore'
import { mediaStoreName, localMediaExists, readLocalMedia, writeLocalMedia } from '../chat/localMedia'
import { useAppPrefs, type Lang } from '../../core/prefs/appPrefs'
import { useBackupStore, isBackupDue } from './backupStore'
import { exiwaveTarget, type BackupTarget } from './targets'
import type { BackupInfo } from '../../modules/backups'
import { driveTarget, isGoogleDriveLinked, isGoogleDriveConfigured } from './googleDrive'
import { bk15Now } from '../../core/i18n/extra/backup1215'
import { writeLocalBackup, localSource, isNotWritableError, folderNotWritableMessage } from './localBackup'
import {
  randomKey, seal, open, wrapKey, unwrapKey, keyToRecoveryString, recoveryStringToKey,
  packManifest, unpackManifest, utf8, type BackupHeader, type WrappedKey
} from './crypto'
import { w8Now } from '../../core/i18n/extra/wave8'
import { tNow } from '../../core/i18n'
import { UserFacingError } from '../../shared/errors'

/**
 * Chat backup & restore — the WhatsApp model, in full:
 *   • history lives on the phone;
 *   • a scheduled ENCRYPTED copy goes to a cloud destination (ExiWave storage or the user's Google
 *     Drive) so a new phone can restore it;
 *   • an encrypted copy is also written to a user-chosen folder on the phone (survives reinstall);
 *   • a background task runs the schedule even while the app is closed (see backgroundTask.ts).
 * Everything is encrypted here with the backup key before it leaves the app (crypto.ts).
 *
 * Backup  = manifest (all messages + media index + prefs, one encrypted blob) + each media file
 *           encrypted and stored individually (repeat backups only send new files).
 * Restore = fetch manifest → unlock with password or recovery key → write messages to the local DB
 *           → reload → fetch media in the background into the local media store.
 */

type Wrap = WrappedKey
export interface MediaIndexEntry { id: string; transferId: string; fileName?: string; mimeType?: string; size?: number }
interface Manifest {
  v: 1; createdAt: string; userId: string
  messages: ChatMessage[]
  media: MediaIndexEntry[]
  prefs?: { language?: Lang; gamesEnabled?: boolean; professionalMode?: boolean }
}
export type RestoreSource = { kind: 'cloud'; target?: 'exiwave' | 'drive' } | { kind: 'local'; dirUri: string }

const opts: SecureStore.SecureStoreOptions = { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK }
const safe = (userId: string) => userId.replace(/[^A-Za-z0-9]/g, '')
const KEY = (u: string) => `exiwave_bk_key_${safe(u)}`
const WRAP = (u: string) => `exiwave_bk_wrap_${safe(u)}`
const toHex = (k: Uint8Array) => Array.from(k, (b) => b.toString(16).padStart(2, '0')).join('')
const fromHex = (h: string) => new Uint8Array(h.match(/.{2}/g)!.map((x) => parseInt(x, 16)))

// ---------------------------------------------------------------- keys

export async function getBackupKey(userId: string): Promise<Uint8Array | null> {
  try { const h = await SecureStore.getItemAsync(KEY(userId), opts); return h ? fromHex(h) : null } catch { return null }
}
async function saveBackupKey(userId: string, key: Uint8Array): Promise<void> { await SecureStore.setItemAsync(KEY(userId), toHex(key), opts) }
export async function getWrap(userId: string): Promise<Wrap | null> {
  try { const raw = await SecureStore.getItemAsync(WRAP(userId), opts); return raw ? (JSON.parse(raw) as Wrap) : null } catch { return null }
}
async function saveWrap(userId: string, w: Wrap): Promise<void> { await SecureStore.setItemAsync(WRAP(userId), JSON.stringify(w), opts) }

/** True once the user has set a backup password on this phone (required before the first backup). */
export async function hasBackupPassword(userId: string): Promise<boolean> {
  return !!(await getWrap(userId)) && !!(await getBackupKey(userId))
}

/** Set (or change) the backup password; creates the backup key on first use. Returns the 64-char recovery key. */
export async function setBackupPassword(userId: string, password: string): Promise<string> {
  if (password.length < 6) throw new UserFacingError(tNow('backup.err.pwdShort'))
  let key = await getBackupKey(userId)
  if (!key) { key = randomKey(); await saveBackupKey(userId, key) }
  await saveWrap(userId, wrapKey(key, password))
  return keyToRecoveryString(key)
}
export async function recoveryKeyString(userId: string): Promise<string | null> {
  const k = await getBackupKey(userId)
  return k ? keyToRecoveryString(k) : null
}

// ---------------------------------------------------------------- destination

/**
 * 15 Dec (owner): ExiWave doesn't keep new backups any more. Backups go to a folder on this phone and/or the
 * user's own Google Drive. ExiWave cloud is only read from (restoring / deleting an older backup).
 */
export async function driveBackupOn(): Promise<boolean> {
  return isGoogleDriveConfigured() && (await isGoogleDriveLinked())
}

/** The cloud store new backups go to: the user's Google Drive (throws when it isn't linked). */
export async function currentTarget(): Promise<BackupTarget> {
  return targetFor('drive')
}

/** A specific store, without changing where future backups go (restore browses sources with this). */
export async function targetFor(kind: 'exiwave' | 'drive'): Promise<BackupTarget> {
  if (kind === 'drive') {
    if (!(await isGoogleDriveLinked())) throw new UserFacingError(`${bk15Now('bk15.driveOff')}. ${bk15Now('bk15.nowhereHint')}`)
    return driveTarget
  }
  return exiwaveTarget
}

// ---------------------------------------------------------------- build

async function buildBackup(userId: string): Promise<{ key: Uint8Array; bytes: Uint8Array; media: MediaIndexEntry[]; count: number }> {
  const key = await getBackupKey(userId)
  const wrap = await getWrap(userId)
  if (!key || !wrap) throw new UserFacingError(tNow('backup.err.setPassword'))
  const all = await loadAllMessages()
  const messages = Object.values(all).flat().map((m) => { const { localUri: _drop, ...rest } = m; return rest })
  const media: MediaIndexEntry[] = []
  const seen = new Set<string>()
  for (const m of messages) {
    const b = m.body
    if (!b.transferId || !b.mimeType) continue
    const id = mediaStoreName(b.transferId, b.fileName)
    if (seen.has(id)) continue
    seen.add(id)
    media.push({ id, transferId: b.transferId, fileName: b.fileName, mimeType: b.mimeType, size: b.size })
  }
  const p = useAppPrefs.getState()
  const createdAt = new Date().toISOString()
  const manifest: Manifest = { v: 1, createdAt, userId, messages, media, prefs: { language: p.language, gamesEnabled: p.gamesEnabled, professionalMode: p.professionalMode } }
  const header: BackupHeader = { v: 1, createdAt, ...wrap, messageCount: messages.length, mediaCount: media.length }
  const bytes = packManifest(header, seal(key, utf8.encode(JSON.stringify(manifest))))
  return { key, bytes, media, count: messages.length }
}

const wantMedia = (e: MediaIndexEntry) => (useBackupStore.getState().includeVideos || !e.mimeType?.startsWith('video/')) && localMediaExists(e.id)

// ---------------------------------------------------------------- backup

let inFlight: Promise<void> | null = null

/** Full backup: to the chosen cloud destination, plus the local folder if one is set. */
export function runBackup(userId: string): Promise<void> {
  if (inFlight) return inFlight
  inFlight = doBackup(userId, { cloud: true, local: true }).finally(() => { inFlight = null })
  return inFlight
}
/** Only the on-phone copy (used by the nightly local schedule and the "Back up to folder now" button). */
export function runLocalBackup(userId: string): Promise<void> {
  if (inFlight) return inFlight
  inFlight = doBackup(userId, { cloud: false, local: true }).finally(() => { inFlight = null })
  return inFlight
}

async function doBackup(userId: string, which: { cloud: boolean; local: boolean }): Promise<void> {
  const st = useBackupStore.getState()
  st.setRunning(true, { phase: 'messages', done: 0, total: 1 })
  try {
    const toDrive = which.cloud && (await driveBackupOn())
    if (which.cloud && !toDrive && !useBackupStore.getState().localFolderUri) throw new UserFacingError(bk15Now('bk15.nowhere'))
    const { key, bytes, media, count } = await buildBackup(userId)

    if (toDrive) {
      const target = await currentTarget()
      // Never replace a real backup with an empty one: on a fresh install with no chats, a backup made
      // before restoring would overwrite the old chats (and lock them under a new key).
      if (count === 0 && !useBackupStore.getState().lastBackupAt) {
        const existing = await target.info().catch(() => null)
        if (existing?.exists) throw new Error(w8Now('w8.rk.restoreFirst'))
      }
      await target.uploadManifest(bytes)
      let total = bytes.length
      const already = new Set(useBackupStore.getState().uploadedMedia)
      const todo = media.filter((e) => !already.has(e.id) && wantMedia(e))
      useBackupStore.getState().setProgress({ phase: 'media', done: 0, total: todo.length })
      let done = 0
      for (const e of todo) {
        const raw = await readLocalMedia(e.id)
        if (raw) {
          const sealed = seal(key, raw)
          await target.uploadMedia(e.id, sealed)
          total += sealed.length
          useBackupStore.getState().markUploaded([e.id])
        }
        done++
        useBackupStore.getState().setProgress({ phase: 'media', done, total: todo.length })
      }
      useBackupStore.getState().recordSuccess(new Date().toISOString(), total)
    }

    const dirUri = useBackupStore.getState().localFolderUri
    if (which.local && dirUri) {
      useBackupStore.getState().setProgress({ phase: 'local', done: 0, total: media.length })
      await writeLocalBackup(dirUri, bytes,
        media.filter(wantMedia).map((e) => ({ id: e.id, read: async () => { const raw = await readLocalMedia(e.id); return raw ? seal(key, raw) : null } })),
        (done, total) => useBackupStore.getState().setProgress({ phase: 'local', done, total }))
      useBackupStore.getState().recordLocalSuccess(new Date().toISOString())
    }
  } catch (e) {
    if (isNotWritableError(e)) {
      const friendly = new UserFacingError(folderNotWritableMessage())
      useBackupStore.getState().setError(friendly.message)
      throw friendly
    }
    useBackupStore.getState().setError(e instanceof Error && e.message ? e.message : tNow('backup.err.failed'))
    throw e
  } finally {
    useBackupStore.getState().setRunning(false, null)
  }
}

/**
 * Run whatever is due: the cloud schedule (daily/weekly/monthly) and the nightly local copy.
 * Called on app start/foreground AND by the background task while the app is closed. Never throws.
 */
/**
 * 29 Dec (tester row 44): while the Restore screen is open no automatic backup starts - it locked the password field,
 * and a backup of a phone that hasn't restored yet would replace the real backup with an almost empty one.
 */
let restoreScreenOpen = false
export function setRestoreScreenOpen(open: boolean): void { restoreScreenOpen = open }

export async function maybeAutoBackup(userId: string): Promise<void> {
  try {
    const s = useBackupStore.getState()
    if (restoreScreenOpen || s.running || !(await hasBackupPassword(userId))) return
    const cloudDue = (await driveBackupOn()) && isBackupDue(s.frequency, s.lastBackupAt)
    const localDue = !!s.localFolderUri && isBackupDue('daily', s.lastLocalBackupAt)
    if (cloudDue) await runBackup(userId)          // includes the local copy
    else if (localDue) await runLocalBackup(userId)
  } catch { /* surfaced via lastError on the backup screen */ }
}

// ---------------------------------------------------------------- restore

/** Unlock and restore a backup onto this phone from the cloud destination or a local folder. */
export async function runRestore(userId: string, auth: { password?: string; recoveryKey?: string }, source: RestoreSource = { kind: 'cloud' }): Promise<{ messages: number; media: number }> {
  const st = useBackupStore.getState()
  if (st.running) throw new UserFacingError(tNow('backup.err.running'))
  st.setRunning(true, { phase: 'restore-messages', done: 0, total: 1 })
  try {
    const src = source.kind === 'local'
      ? localSource(source.dirUri)
      : await (async () => { const t = source.target ? await targetFor(source.target) : await currentTarget(); return { manifest: () => t.downloadManifest(), media: (id: string) => t.downloadMedia(id) } })()

    const bytes = await src.manifest()
    const parsed = unpackManifest(bytes)
    if (!parsed) throw new UserFacingError(tNow('backup.err.unreadable'))
    let key: Uint8Array | null = null
    const byKey = !!auth.recoveryKey?.trim()
    if (byKey) {
      key = recoveryStringToKey(auth.recoveryKey!)
      if (!key) throw new Error(w8Now('w8.rk.format'))
    } else if (auth.password) key = unwrapKey(auth.password, parsed.header)
    const plain = key ? open(key, parsed.sealedPayload) : null
    if (!key || !plain) {
      // A well-formed key that doesn't open it = the backup was made with another key (e.g. a new password set on another install).
      if (byKey) throw new Error(w8Now('w8.rk.mismatch').replace('{date}', new Date(parsed.header.createdAt).toLocaleString()))
      throw new UserFacingError(tNow('backup.err.wrongPassword'))
    }
    const manifest = JSON.parse(utf8.decode(plain)) as Manifest
    if (manifest.v !== 1 || !Array.isArray(manifest.messages)) throw new UserFacingError(tNow('backup.err.unreadable'))

    const total = manifest.messages.length
    for (let i = 0; i < total; i += 500) {
      await persistMessages(manifest.messages.slice(i, i + 500))
      useBackupStore.getState().setProgress({ phase: 'restore-messages', done: Math.min(i + 500, total), total })
    }
    const ms = useMessageStore.getState()
    ms.reset()
    await ms.hydrate()

    await saveBackupKey(userId, key)
    // Persist whichever wrap the restored backup actually carried (old pbkdf2 or new scrypt) rather than
    // assuming the old shape — the next local password change re-wraps with the current (scrypt) KDF anyway.
    const { v: _v, createdAt: _createdAt, messageCount: _messageCount, mediaCount: _mediaCount, ...wrap } = parsed.header
    await saveWrap(userId, wrap)
    if (source.kind === 'cloud') {
      useBackupStore.getState().setUploaded(manifest.media.map((e) => e.id))
      useBackupStore.getState().recordSuccess(manifest.createdAt, bytes.length)
    }
    if (manifest.prefs) {
      const p = useAppPrefs.getState()
      if (manifest.prefs.language) p.setLanguage(manifest.prefs.language)
      if (typeof manifest.prefs.gamesEnabled === 'boolean') p.setGames(manifest.prefs.gamesEnabled)
      if (typeof manifest.prefs.professionalMode === 'boolean') p.setProfessionalMode(manifest.prefs.professionalMode)
    }

    void restoreMedia(manifest.media, key, src.media)
    return { messages: total, media: manifest.media.length }
  } catch (e) {
    useBackupStore.getState().setRunning(false, null)
    throw e
  }
}

async function restoreMedia(index: MediaIndexEntry[], key: Uint8Array, fetch: (id: string) => Promise<Uint8Array>): Promise<void> {
  const todo = index.filter((e) => !localMediaExists(e.id))
  let done = 0
  useBackupStore.getState().setProgress({ phase: 'restore-media', done, total: todo.length })
  for (const e of todo) {
    try {
      const plain = open(key, await fetch(e.id))
      if (plain) writeLocalMedia(e.id, plain)
    } catch { /* not backed up (e.g. videos excluded) or transient — skip */ }
    done++
    useBackupStore.getState().setProgress({ phase: 'restore-media', done, total: todo.length })
  }
  useBackupStore.getState().setRunning(false, null)
}

/** Delete the cloud backup at the current destination and local bookkeeping (phone history untouched). */
/** 15 Dec: an older backup still in ExiWave cloud (null = none / couldn't check). Restore and delete only. */
export async function oldExiwaveBackup(): Promise<BackupInfo | null> {
  try { const i = await exiwaveTarget.info(); return i.exists ? i : null } catch { return null }
}
export async function deleteOldExiwaveBackup(): Promise<void> { await exiwaveTarget.remove() }

export async function deleteCloudBackup(): Promise<void> {
  const t = await currentTarget()
  await t.remove()
  useBackupStore.getState().clearBookkeeping()
}
