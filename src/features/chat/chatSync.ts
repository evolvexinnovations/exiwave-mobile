import AsyncStorage from '@react-native-async-storage/async-storage'
import { AppState } from 'react-native'
import { apiGet, apiPatch } from '../../core/http/client'
import { realtime } from '../../core/realtime/ws'
import { useChatPrefs } from './chatPrefs'
import { useChatExtras } from './chatExtras'
import { useMessageStore } from './messageStore'
import { deletePersistedMessages } from './persistence'
import { applyAllServer, applyServer, diffLocal, idsClearedBy, mergePatch, type LocalChatState, type ServerChatSetting, type SettingPatch } from './chatSyncModel'

/**
 * Keeps pin / archive / mute / favourites / mark-as-unread / starred / clear chat the same on this phone, ExiWave Web and
 * any other linked device (like WhatsApp). Local changes are diffed and sent to /chat-settings; changes made elsewhere arrive
 * as `chat-settings.updated` frames and on every reconnect. Offline changes wait in an outbox. The stores themselves
 * (chatPrefs / chatExtras) are unchanged — this module only watches and updates them.
 */
const OUTBOX_KEY = 'exiwave-chat-sync-outbox'
const CLEARS_KEY = 'exiwave-chat-sync-clears'

let installed = false
let applying = false
let snapshot: LocalChatState | null = null
let outbox: Record<string, SettingPatch> = {}
let clears: Record<string, string> = {}            // clear points already applied on this phone
let flushing: Promise<void> | null = null

function local(): LocalChatState {
  const p = useChatPrefs.getState(), x = useChatExtras.getState()
  return { pinned: p.pinned, mutedUntil: p.mutedUntil, favorites: p.favorites, archived: x.archived, markedUnread: x.markedUnread, starred: x.starred }
}

function save() {
  void AsyncStorage.setItem(OUTBOX_KEY, JSON.stringify(outbox)).catch(() => {})
  void AsyncStorage.setItem(CLEARS_KEY, JSON.stringify(clears)).catch(() => {})
}

function queue(key: string, patch: SettingPatch) {
  outbox = { ...outbox, [key]: mergePatch(outbox[key], patch) }
  save()
  void flush()
}

/** Write server state into the stores without echoing it back. */
function writeLocal(next: LocalChatState) {
  applying = true
  try {
    useChatPrefs.setState({ pinned: next.pinned, mutedUntil: next.mutedUntil, favorites: next.favorites })
    useChatExtras.setState({ archived: next.archived, markedUnread: next.markedUnread, starred: next.starred })
  } finally { applying = false; snapshot = local() }
}

/** A clear made on another device: drop the messages sent up to that point (only once per clear point). */
function applyClear(key: string, clearedAt: string | null | undefined) {
  if (!clearedAt || (clears[key] && clears[key] >= clearedAt)) return
  clears = { ...clears, [key]: clearedAt }
  save()
  const msgs = useMessageStore.getState().byConversation[key] ?? []
  const gone = idsClearedBy(msgs, clearedAt)
  if (!gone.length) return
  useMessageStore.setState((s) => ({ byConversation: { ...s.byConversation, [key]: (s.byConversation[key] ?? []).filter((m) => !gone.includes(m.id)) } }))
  void deletePersistedMessages(gone)
}

function applyOne(s: ServerChatSetting) {
  if (outbox[s.conversationKey]) return // our own newer change is on its way
  writeLocal(applyServer(local(), s))
  applyClear(s.conversationKey, s.clearedAt)
}

export function flush(): Promise<void> {
  if (flushing || !Object.keys(outbox).length) return flushing ?? Promise.resolve()
  flushing = (async () => {
    for (const key of Object.keys(outbox)) {
      const patch = outbox[key]
      try {
        const view = await apiPatch<ServerChatSetting>(`/chat-settings/${encodeURIComponent(key)}`, patch)
        if (outbox[key] === patch) { const o = { ...outbox }; delete o[key]; outbox = o; applyOne(view) }
      } catch (e) {
        const status = (e as { response?: { status?: number } }).response?.status
        if (status && status >= 400 && status < 500 && status !== 401 && status !== 429) { const o = { ...outbox }; delete o[key]; outbox = o; continue }
        break // offline / signed out / rate limited: retry on the next reconnect
      }
    }
    save()
  })().finally(() => { flushing = null })
  return flushing
}

/** Pull everything (first start and every reconnect). */
export async function refreshChatSettings(): Promise<void> {
  await flush()
  if (Object.keys(outbox).length) return
  try {
    const all = await apiGet<{ chats: ServerChatSetting[] }>('/chat-settings')
    writeLocal(applyAllServer(all.chats))
    for (const s of all.chats) applyClear(s.conversationKey, s.clearedAt)
  } catch { /* offline: keep the local copy */ }
}

/** Call once when signed in (AppServices). Safe to call again. */
export function installChatSync() {
  if (installed) return
  installed = true
  void Promise.all([AsyncStorage.getItem(OUTBOX_KEY), AsyncStorage.getItem(CLEARS_KEY)]).then(([o, c]) => {
    try { outbox = { ...(o ? JSON.parse(o) : {}), ...outbox } } catch { /* ignore */ }
    try { clears = { ...(c ? JSON.parse(c) : {}), ...clears } } catch { /* ignore */ }
    void refreshChatSettings()
  })
  snapshot = local()
  const onLocal = () => {
    if (applying) return
    const next = local()
    const changes = diffLocal(snapshot ?? next, next)
    snapshot = next
    for (const [k, p] of Object.entries(changes)) queue(k, p)
  }
  useChatPrefs.subscribe(onLocal)
  useChatExtras.subscribe(onLocal)
  // "Clear chat" here clears it on web and other devices too.
  const original = useMessageStore.getState().clearConversation
  useMessageStore.setState({
    clearConversation: async (key: string) => {
      await original(key)
      const at = new Date().toISOString()
      clears = { ...clears, [key]: at }
      queue(key, { clear: true, clearedAt: at })
    }
  })
  realtime.on((f) => {
    if (f.type === 'chat-settings.updated') applyOne(f.data as unknown as ServerChatSetting)
    else if (f.type === 'realtime.connected') void refreshChatSettings()
  })
  AppState.addEventListener('change', (s) => { if (s === 'active') void flush() })
}
