import { strict as assert } from 'node:assert'
import { readFileSync } from 'node:fs'

// 28 Dec (owner): "if a user lost his/her messages and it shows waiting for this message it looks so messy" and the
// "security code changed" bar "feels like a bug". Unreadable messages are hidden (still re-requested); the notice is opt-in.
const read = (p: string) => readFileSync(p, 'utf8')
const store = read('src/features/chat/messageStore.ts'), notifier = read('src/features/chat/notifier.ts')
const chat = read('src/app/chat/[id].tsx'), prefs = read('src/core/prefs/appPrefs.ts'), settings = read('src/features/settings/SettingsSections.tsx')

assert.ok(store.includes('export function shownInChat(') && store.includes('return !m.undecryptable'), 'shownInChat hides unreadable')
assert.ok(store.includes('out = (bc[key] ?? []).filter(shownInChat)'), 'the chat never lists them')
assert.ok(store.includes('const sorted = msgs.filter(shownInChat)') && store.includes("sorted.filter((m) => !m.fromMe && m.state === 'delivered')"), 'no preview, no unread count')
assert.ok(store.includes('askAgainForUnreadable(get().byConversation[key] ?? [])'), 'still asked again from the full list')
assert.ok(notifier.includes('!m.fromMe && !m.undecryptable') && notifier.includes('if (unreadable.length) await dismissPushedFor(unreadable)'), 'no notification for them')
assert.ok(prefs.includes('showSecurityNotices: false,') && prefs.includes('showSecurityNotices: s.showSecurityNotices'), 'security notices off by default, remembered')
assert.ok(chat.includes('useKeyChangedAt(isGroup || !showSecurity ? null : id)'), 'notice only when turned on')
assert.ok(settings.includes("label={sec28('sec.show')}"), 'switch in Settings → Chats')
console.log('clean-unreadable-1228: ok')

// 28 Dec (owner: "if person A sends and person B does not receive it, it's purely ExiWave's mistake"). E4 = opened fine,
// but signed with a key newer than the one we had pinned for the sender: look up their current keys before refusing.
const send = read('src/features/chat/secureSend.ts')
assert.ok(send.includes('export async function refreshKeys(userId: string): Promise<boolean>'), 'refreshKeys exists')
assert.ok(store.includes('if (senderMismatch && opened && !refreshedKeys.has(env.senderId)) {') && store.includes('if (await refreshKeys(env.senderId)) {'), 'E4 re-checks against the current keys')
assert.ok(/let senderMismatch = /.test(store), 'the verdict can change after the lookup')
console.log('e4-refresh-1228: ok')
