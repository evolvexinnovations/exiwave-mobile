import './setup'
import assert from 'node:assert'
import fs from 'node:fs'
import path from 'node:path'

// 11 Dec (owner reference): view-once photo/video as a slim pill with the time inline.
let n = 0
const ok = (s: string) => { n++; console.log('  ✓ ' + s) }
const chat = fs.readFileSync(path.join(__dirname, '..', 'src/app/chat/[id].tsx'), 'utf8')
assert.ok(chat.includes('function ViewOncePill(') && chat.includes('if (isOncePill) {'))
assert.ok(chat.includes("const done = mine ? msg.state === 'read' : opened") && chat.includes("par('par.vo.opened')"))
ok('pill: "Photo" until opened, then "Opened" with a check badge (sender: once read)')
assert.ok(chat.includes("!msg.body.mimeType.startsWith('audio/')") && chat.includes('!msg.body.text && !msg.body.replyTo'))
ok('voice notes, captions and replies keep the full bubble')
const pill = chat.slice(chat.indexOf('function ViewOncePill('), chat.indexOf('/** Plays a view-once voice note'))
assert.ok(!pill.includes('<Image'), 'the picture itself is never drawn in the chat')
assert.ok(pill.includes("once: '1'") && pill.includes('markViewed(msg.id)'))
ok('received: opens once in the protected viewer; the photo never shows in the chat')
console.log(`viewonce-1211: ${n} checks passed`)
