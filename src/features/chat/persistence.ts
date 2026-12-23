import * as SQLite from 'expo-sqlite'
import type { ChatMessage } from './messageStore'

/**
 * On-device persistence for the chat store. The message store itself is in-memory (for stable,
 * memoized selectors); this module mirrors it to SQLite so conversations survive app restarts.
 * Writes are best-effort and must never throw into the UI — a failed persist just means the message
 * is re-fetched from /messages/sync next launch.
 */
let dbPromise: Promise<SQLite.SQLiteDatabase> | null = null

function db(): Promise<SQLite.SQLiteDatabase> {
  if (!dbPromise) {
    dbPromise = SQLite.openDatabaseAsync('exiwave-chat.db').then(async (d) => {
      await d.execAsync(
        'PRAGMA journal_mode = WAL;' +
        'CREATE TABLE IF NOT EXISTS messages (' +
        '  id TEXT PRIMARY KEY,' +
        '  conv TEXT NOT NULL,' +
        '  sentAt TEXT NOT NULL,' +
        '  payload TEXT NOT NULL' +
        ');' +
        'CREATE INDEX IF NOT EXISTS idx_messages_conv ON messages (conv, sentAt);'
      )
      return d
    })
  }
  return dbPromise
}

/** Upsert the given messages (keyed by clientMessageId). */
export async function persistMessages(msgs: ChatMessage[]): Promise<void> {
  if (msgs.length === 0) return
  const d = await db()
  await d.withTransactionAsync(async () => {
    for (const m of msgs) {
      await d.runAsync(
        'INSERT OR REPLACE INTO messages (id, conv, sentAt, payload) VALUES (?, ?, ?, ?)',
        m.id, m.conversationKey, m.sentAt, JSON.stringify(m)
      )
    }
  })
}

/** Hydrate the whole store from disk, grouped by conversation key and ordered by time. */
export async function loadAllMessages(): Promise<Record<string, ChatMessage[]>> {
  const d = await db()
  const rows = await d.getAllAsync<{ payload: string }>('SELECT payload FROM messages ORDER BY sentAt ASC')
  const out: Record<string, ChatMessage[]> = {}
  for (const r of rows) {
    try {
      const m = JSON.parse(r.payload) as ChatMessage
      // A message that was mid-send when the app closed can never complete; surface it as failed
      // so the user can retry rather than seeing a permanent spinner.
      if (m.state === 'sending') m.state = 'failed'
      // A local file preview URI from a previous launch is gone; drop it so the attachment re-downloads.
      if (m.localUri) delete m.localUri
      ;(out[m.conversationKey] ||= []).push(m)
    } catch { /* skip a corrupt row */ }
  }
  return out
}

/** How many messages are on disk — used to decide whether to offer a restore after sign-in. */
export async function countPersistedMessages(): Promise<number> {
  try {
    const d = await db()
    const row = await d.getFirstAsync<{ n: number }>('SELECT COUNT(*) AS n FROM messages')
    return row?.n ?? 0
  } catch { return 0 }
}

/** Delete specific messages from disk (disappearing-message sweep). */
export async function deletePersistedMessages(ids: string[]): Promise<void> {
  if (ids.length === 0) return
  try {
    const d = await db()
    await d.withTransactionAsync(async () => { for (const id of ids) await d.runAsync('DELETE FROM messages WHERE id = ?', id) })
  } catch { /* ignore */ }
}

/** Delete one conversation's messages from disk ("Clear chat"). */
export async function clearPersistedConversation(key: string): Promise<void> {
  try {
    const d = await db()
    await d.runAsync('DELETE FROM messages WHERE conv = ?', key)
  } catch { /* ignore */ }
}

/** Wipe all persisted messages (called on sign-out). */
export async function clearPersistedMessages(): Promise<void> {
  try {
    const d = await db()
    await d.execAsync('DELETE FROM messages')
  } catch { /* ignore */ }
}


/** Two accounts on one phone: park this account's messages in its own table, or bring them back. */
const tableFor = (ownerId: string) => `messages_${ownerId.replace(/[^a-zA-Z0-9]/g, '')}`
export async function stashMessages(ownerId: string): Promise<void> {
  const d = await db()
  const t = tableFor(ownerId)
  await d.withTransactionAsync(async () => {
    await d.execAsync(`CREATE TABLE IF NOT EXISTS ${t} (id TEXT PRIMARY KEY, conv TEXT NOT NULL, sentAt TEXT NOT NULL, payload TEXT NOT NULL)`)
    await d.execAsync(`INSERT OR REPLACE INTO ${t} SELECT id, conv, sentAt, payload FROM messages`)
    await d.execAsync('DELETE FROM messages')
  })
}
export async function restoreMessages(ownerId: string): Promise<void> {
  const d = await db()
  const t = tableFor(ownerId)
  const exists = await d.getFirstAsync<{ n: number }>("SELECT count(*) AS n FROM sqlite_master WHERE type='table' AND name=?", t)
  if (!exists?.n) return
  await d.withTransactionAsync(async () => {
    await d.execAsync(`INSERT OR REPLACE INTO messages SELECT id, conv, sentAt, payload FROM ${t}`)
    await d.execAsync(`DROP TABLE ${t}`)
  })
}


/** Chat transfer: every stored message as its JSON payload, and the reverse on the new phone. */
export async function exportRawMessages(): Promise<string[]> {
  const d = await db()
  const rows = await d.getAllAsync<{ payload: string }>('SELECT payload FROM messages ORDER BY sentAt ASC')
  return rows.map((r) => r.payload)
}
export async function importRawMessages(payloads: string[]): Promise<number> {
  const d = await db()
  let n = 0
  await d.withTransactionAsync(async () => {
    for (const p of payloads) {
      try {
        const m = JSON.parse(p) as { id?: string; conversationKey?: string; sentAt?: string }
        if (!m.id || !m.conversationKey || !m.sentAt) continue
        await d.runAsync('INSERT OR IGNORE INTO messages (id, conv, sentAt, payload) VALUES (?, ?, ?, ?)', m.id, m.conversationKey, m.sentAt, p)
        n++
      } catch { /* skip a bad row */ }
    }
  })
  return n
}
