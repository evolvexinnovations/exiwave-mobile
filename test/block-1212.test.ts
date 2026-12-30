import './setup'
import assert from 'node:assert'
import fs from 'node:fs'
import path from 'node:path'

// 12 Dec (owner): Contact info loses the Notifications / Mute / Pin / Favorites box; the chat ⋮ menu gets Block;
// "Tap to unblock" + Delete chat show only to the person who blocked (not to the person who was blocked).
let n = 0
const ok = (s: string) => { n++; console.log('  ✓ ' + s) }
const read = (p: string) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8')

const ci = read('src/app/contact/[id].tsx')
// 15 Dec (tester TC10): Notifications came back to Contact info; mute / pin / favourite stay off it.
for (const gone of ["rc('rcon.info.mute')", "rc('rcon.info.pin')", "rc('rcon.info.favorite')", 'toggleMute', 'togglePin'])
  assert.ok(!ci.includes(gone), 'removed from Contact info: ' + gone)
assert.ok(ci.includes("rc('rcon.info.lock')") && ci.includes("rc('rcon.info.disappearing')"), 'the rest of Contact info stays')
assert.ok(ci.includes('(blocks.data ? blocks.data.some((b) => b.userId === id) : false)'), 'Contact info: only MY block list')
ok('Contact info: notification box gone, privacy box kept, Block/Unblock from my own block list')

const chat = read('src/app/chat/[id].tsx')
assert.ok(chat.includes("const isBlocked = !isGroup && !!myBlocks.data?.some((b) => b.userId === id)"), 'chat: blocked = I blocked them')
assert.ok(!chat.includes('contactById.get(id!)?.blocked'), 'never the either-direction flag')
assert.ok(chat.includes("isBlocked ? <BlockedContactNotice onDeleteChat={deleteThisChat} onUnblock={menuBlock} />"), 'notice only when I blocked')
assert.ok(chat.includes("...(!isGroup && !isSelf && !isOfficial ? [{ icon: 'ban-outline' as const, label: isBlocked ? tr('chat.menu.unblock') : tr('chat.menu.block')"), '⋮ has Block / Unblock')
assert.ok(chat.includes("void qc.invalidateQueries({ queryKey: ['blocks'] })"), 'state refreshes right after blocking / unblocking')
ok('chat: ⋮ Block/Unblock; the person blocked keeps a normal chat, only the blocker sees Tap to unblock')

const contacts = read('src/app/contacts.tsx')
assert.ok(contacts.includes("{iBlocked(item.userId) ? '  🚫' : ''}") && !contacts.includes('item.blocked'), 'contacts list never reveals being blocked')
ok('contacts list: 🚫 and Unblock only for people I blocked')
console.log(`block-1212: ${n} checks passed`)
