import './setup'
import assert from 'node:assert'
import fs from 'node:fs'
import path from 'node:path'
import { chatNotification, chatNotificationId, contentOf, serverLevel } from '../src/features/chat/notifGroupModel'
import { notif1211Strings } from '../src/core/i18n/extra/notif1211'

// 11 Dec (owner): one notification per chat with a count; the person chooses what it shows.
let n = 0
const ok = (s: string) => { n++; console.log('  ✓ ' + s) }
const read = (p: string) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8')
const w = { one: 'New message', count: '{n} new messages', titleCount: '{name} ({n} messages)' }
const lines = ['Gowthami: Hi', 'Gowthami: 😒', 'Ravi: ok']

assert.deepEqual(chatNotification({ content: 'full', locked: false, name: 'Exi Stars', count: 3, lines }, w), { title: 'Exi Stars (3 messages)', body: 'Gowthami: Hi\nGowthami: 😒\nRavi: ok' })
assert.deepEqual(chatNotification({ content: 'full', locked: false, name: 'Neetha', count: 1, lines: ['Hi'] }, w), { title: 'Neetha', body: 'Hi' })
ok('name and message: "Exi Stars (3 messages)" with the latest lines')
assert.deepEqual(chatNotification({ content: 'name', locked: false, name: 'Exi Stars', count: 3, lines }, w), { title: 'Exi Stars', body: '3 new messages' })
ok('name only: chat name + count, no text')
assert.deepEqual(chatNotification({ content: 'none', locked: false, name: 'Exi Stars', count: 3, lines }, w), { title: 'ExiWave', body: '3 new messages' })
assert.deepEqual(chatNotification({ content: 'full', locked: true, name: 'Secret', count: 1, lines: ['x'] }, w), { title: 'ExiWave', body: 'New message' })
ok('nothing (and locked chats): "ExiWave" + count only')
const many = Array.from({ length: 9 }, (_, i) => `m${i}`)
assert.equal(chatNotification({ content: 'full', locked: false, name: 'G', count: 9, lines: many }, w).body.split('\n').length, 5)
assert.equal(chatNotification({ content: 'full', locked: false, name: 'G', count: 2, lines: ['a'], head: 'Swetha mentioned you' }, w).body, 'Swetha mentioned you\na')
ok('at most 5 lines; an @mention leads')
assert.equal(chatNotificationId('group:ABC'), 'chat:group:abc')
assert.equal(contentOf({ notificationPreview: false }), 'name')
assert.equal(contentOf({ notificationPreview: true }), 'full')
assert.equal(contentOf({ notificationPreview: true, notificationContent: 'none' }), 'none')
assert.equal(serverLevel('none'), 'NONE')
ok('same id as the server push tag; older "preview off" becomes "name only"; server levels')
const nf = read('src/features/chat/notifier.ts')
assert.ok(nf.includes('identifier: chatNotificationId(key)') && nf.includes("if (old !== chatNotificationId(key)) await Notifications.dismissNotificationAsync(old)"))
assert.ok(read('src/core/push/push.ts').includes("apiPatch('/notifications/preferences', { previewLevel: serverLevel(contentOf(useAppPrefs.getState())) })"))
assert.ok(read('src/app/settings/notification-category.tsx').includes('notificationsApi.update({ previewLevel: serverLevel(v) })'))
ok('one notification per chat; the choice is sent to the server (also at sign-in)')
for (const l of ['en', 'te', 'ta', 'hi'] as const) assert.equal(Object.keys(notif1211Strings[l]).length, Object.keys(notif1211Strings.en).length)
ok('strings in 4 languages')
console.log(`notif-1211: ${n} checks passed`)
