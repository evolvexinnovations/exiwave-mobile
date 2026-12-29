import './setup'
import assert from 'node:assert'
import fs from 'node:fs'
import path from 'node:path'
import { canSelect, deleteChoices, hasActions } from '../src/features/chat/qa1109Model'
import { home1212Strings } from '../src/core/i18n/extra/home1212'

// 12 Dec (owner): "Multiple messages in chats are not able to delete like WhatsApp".
let n = 0
const ok = (s: string) => { n++; console.log('  ✓ ' + s) }
const read = (p: string) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8')
const now = Date.parse('2026-12-12T12:00:00Z')
const m = (o: Partial<{ fromMe: boolean; deleted: boolean; undecryptable: boolean; sentAt: string; kind: string }>) =>
  ({ fromMe: true, sentAt: '2026-12-12T11:00:00Z', ...o, body: { kind: o.kind ?? 'text' } })

assert.ok(canSelect(m({})) && canSelect(m({ deleted: true })) && canSelect(m({ undecryptable: true })))
assert.ok(!canSelect(m({ kind: 'system' })))
assert.ok(!hasActions(m({ deleted: true })), 'a deleted placeholder has no reply/react actions, but can still be selected')
ok('long press selects any message (deleted / unreadable too), not system lines')

assert.deepEqual(deleteChoices([m({}), m({})], now), { everyone: true, forMe: true })
assert.deepEqual(deleteChoices([m({}), m({ fromMe: false })], now), { everyone: false, forMe: true }, 'someone else’s message: only for me')
assert.deepEqual(deleteChoices([m({}), m({ sentAt: '2026-12-09T11:00:00Z' })], now), { everyone: false, forMe: true }, 'older than 2 days: only for me')
assert.deepEqual(deleteChoices([m({}), m({ deleted: true })], now), { everyone: false, forMe: true })
assert.deepEqual(deleteChoices([], now), { everyone: false, forMe: false })
ok('delete choices for a selection follow WhatsApp: for everyone only if every message qualifies')

const chat = read('src/app/chat/[id].tsx')
// 15 Dec: a sticker opens the sticker sheet (it has "Select message"); every other message is selected.
assert.ok(chat.includes("if (canSelect(item)) { Keyboard.dismiss(); setSelected([item.id]) }") && chat.includes('void openStickerSheet(item); return'), 'long press = select')
// 28 Dec (tester row 31): an album is selected as a whole; every other message as before.
assert.ok(chat.includes('<Pressable disabled={!selectMode} onPress={() => (albums.byHead.has(item.id) ? toggleMany(albums.byHead.get(item.id)!) : toggleSelected(item.id))}'), 'tap adds / removes while selecting')
assert.ok(chat.includes('for (const m of ms) { try { await deleteMessage(key, m.id) } catch { failed++ } }'), 'deleted one by one, failures counted')
assert.ok(chat.includes("s12('sel12.someFailed')"), 'failures reported, not silent')
assert.ok(chat.includes('hideForMe(key, ms.map((m) => m.id))'), 'delete for me: all selected at once (with Undo)')
assert.ok(chat.includes('onMore={() => {') && chat.includes('setSheetFor(m)'), 'one selected: ⋮ opens the full action sheet (edit, pin, info …)')
assert.ok(chat.includes('QUICK_REACTIONS.map((e)'), 'one selected: quick reactions')
const ui = read('src/features/chat/parityUi.tsx')
assert.ok(ui.includes("{count === 1 && onReply && btn('arrow-undo-outline'") && ui.includes("{btn('trash-outline', tr('common.delete'), onDelete)}"))
ok('chat: long press → selection bar (reply, star, copy, forward, delete, more) + quick reactions; tap to add more')

for (const lang of ['te', 'ta', 'hi'] as const) for (const k of Object.keys(home1212Strings.en)) assert.ok((home1212Strings[lang] as Record<string, string>)[k], `${lang} ${k}`)
ok('wording in 4 languages')
console.log(`select-1212: ${n} checks passed`)
