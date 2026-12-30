import AsyncStorage from '@react-native-async-storage/async-storage'
import { AppState } from 'react-native'
import { File, Directory, Paths } from 'expo-file-system'
import { apiDelete, apiGet, apiPut, http } from '../../core/http/client'
import { realtime } from '../../core/realtime/ws'
import { useChatExtras, type SavedSticker } from '../chat/chatExtras'
import { favouriteIdForBytes } from './favouriteId'
import { EMPTY_MEMO, diff, extFor, keyOf, mimeForUri, plan, type ServerSticker, type SyncMemo } from './stickerSyncModel'

/**
 * 24 Dec (tester rows 36–37): "My stickers" is the same on the phone and ExiWave Web. Saving or removing a sticker
 * here is sent to the server; stickers saved on another device arrive when the app opens, reconnects, or gets a
 * `stickers.updated` notice. Picture files are copied into the app's sticker folder like phone-saved ones.
 */
const MEMO_KEY = 'exi.stickers.sync'
const BASE = '/stickers/mine'
let memo: SyncMemo = EMPTY_MEMO
let applying = false
let pulling: Promise<void> | null = null
let installed = false

function dir(): Directory {
  const d = new Directory(Paths.document, 'exiwave-stickers')
  try { if (!d.exists) d.create({ intermediates: true }) } catch { /* exists */ }
  return d
}
async function loadMemo() { try { const raw = await AsyncStorage.getItem(MEMO_KEY); if (raw) memo = { ...EMPTY_MEMO, ...JSON.parse(raw) } } catch { /* fresh */ } }
async function saveMemo() { try { await AsyncStorage.setItem(MEMO_KEY, JSON.stringify(memo)) } catch { /* next time */ } }
const remember = (key: string, localId?: string) => {
  if (!memo.synced.includes(key)) memo = { ...memo, synced: [...memo.synced, key] }
  if (localId && localId !== key) memo = { ...memo, keys: { ...memo.keys, [localId]: key } }
}
const forget = (key: string) => { memo = { ...memo, synced: memo.synced.filter((k) => k !== key) } }

async function upload(s: SavedSticker): Promise<void> {
  if (s.emoji) {
    const key = `emoji_${s.emoji.trim()}`
    await apiPut(`${BASE}/${encodeURIComponent(key)}`, { kind: 'EMOJI', emoji: s.emoji.trim(), favourite: true, createdByMe: false })
    remember(key, s.id); return
  }
  const f = new File(s.uri)
  if (!f.exists) return
  const bytes = await f.bytes()
  const key = favouriteIdForBytes(bytes)
  const body = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)
  await apiPut(`${BASE}/${encodeURIComponent(key)}/image`, body, {
    headers: { 'Content-Type': 'application/octet-stream' },
    params: { mime: mimeForUri(s.uri), favourite: true, createdByMe: !!s.made, width: s.width, height: s.height },
    transformRequest: [(d: unknown) => d],
  })
  remember(key, s.id)
}

async function download(x: ServerSticker): Promise<SavedSticker | null> {
  const savedAt = x.updatedAt || new Date().toISOString()
  if (x.kind === 'EMOJI' && x.emoji) return { id: x.key, uri: '', emoji: x.emoji, savedAt }
  let bytes: Uint8Array | null = null, mime = x.mime ?? 'image/webp'
  if (x.kind === 'IMAGE') {
    const buf = (await http.get<ArrayBuffer>(`${BASE}/${encodeURIComponent(x.key)}/image`, { responseType: 'arraybuffer' })).data
    bytes = new Uint8Array(buf)
  } else if (x.kind === 'GIF' && x.gif) {
    const url = x.gif.gifUrl || x.gif.previewUrl
    const res = await fetch(url, { credentials: 'omit' })
    if (!res.ok) return null
    bytes = new Uint8Array(await res.arrayBuffer()); mime = x.gif.gifMime || res.headers.get('content-type') || 'image/webp'
  }
  if (!bytes || !bytes.length) return null
  const dest = new File(dir(), `${x.key}.${extFor(mime)}`)
  dest.write(bytes)
  return { id: x.key, uri: dest.uri, width: x.width ?? x.gif?.width ?? undefined, height: x.height ?? x.gif?.height ?? undefined, savedAt }
}

/** Read the server's list and bring this phone and the server in line. */
export function pullStickers(): Promise<void> {
  if (pulling) return pulling
  pulling = (async () => {
    const server = (await apiGet<{ items: ServerSticker[] }>(BASE)).items
    const local = useChatExtras.getState().savedStickers
    const p = plan(local, server, memo)
    const added: SavedSticker[] = []
    for (const x of p.addLocal) { try { const s = await download(x); if (s) added.push(s) } catch { /* next time */ } }
    applying = true
    try {
      const st = useChatExtras.getState()
      p.removeLocal.forEach((s) => st.removeSticker(s.id))
      added.forEach((s) => st.saveSticker(s))
    } finally { applying = false }
    for (const x of server) remember(x.key)
    for (const s of p.removeLocal) { const k = keyOf(s, memo); if (k) forget(k) }
    for (const s of p.upload) { try { await upload(s) } catch { /* retried on the next pull */ } }
    await saveMemo()
  })().catch(() => { /* offline: next time */ }).finally(() => { pulling = null })
  return pulling
}

/** Start syncing (once, after sign-in). */
export function installStickerSync() {
  if (installed) return
  installed = true
  let snapshot = useChatExtras.getState().savedStickers
  void loadMemo().then(() => pullStickers())
  useChatExtras.subscribe((s) => {
    if (s.savedStickers === snapshot) return
    const before = snapshot
    snapshot = s.savedStickers
    if (applying) return
    const d = diff(before, s.savedStickers)
    void (async () => {
      for (const a of d.added) { try { await upload(a) } catch { /* retried on the next pull */ } }
      for (const r of d.removed) {
        const k = keyOf(r, memo)
        if (!k) continue
        try { await apiDelete(`${BASE}/${encodeURIComponent(k)}`); forget(k) } catch { /* the next pull would bring it back; try again then */ }
      }
      await saveMemo()
    })()
  })
  realtime.on((f) => { if (f.type === 'stickers.updated' || f.type === 'realtime.connected') void pullStickers() })
  AppState.addEventListener('change', (st) => { if (st === 'active') void pullStickers() })
}
