import './setup'
import assert from 'node:assert'
import fs from 'node:fs'
import path from 'node:path'

// 22 Dec, QA 30/31: the Find-by-username result card is compact.
let n = 0
const ok = (s: string) => { n++; console.log('  ✓ ' + s) }
const src = fs.readFileSync(path.join(__dirname, '..', 'src/app/find-username.tsx'), 'utf8')
const card = src.slice(src.indexOf('{found && ('))

assert.ok(!card.includes("par('par.un.numberHidden')"), 'privacy line removed')
ok('no "Your number stays hidden" line under the result')
assert.ok(!/<Button\b/.test(card), 'no large Message button in the card')
assert.ok(/<IconButton name="chatbubble-outline"[^>]*label=\{par\('par\.un\.message'\)\}[^>]*onPress=\{\(\) => openChat\(found\.id\)\}/.test(card), 'small message icon opens the chat')
ok('large Message button replaced by a small message icon on the right')
assert.ok(/<Card onPress=\{\(\) => openChat\(found\.id\)\}>/.test(card), 'whole card opens the chat')
ok('tapping the card opens the chat too')
assert.ok(card.includes('<Avatar') && card.includes('found.displayName') && card.includes('@{found.username}'), 'photo, name, @username')
assert.ok(!card.includes('found.about'), 'only photo, name and @username')
ok('card shows only photo, display name and @username')
assert.ok(card.indexOf('<IconButton') > card.indexOf('@{found.username}'), 'icon after the details (right)')
ok('icon sits on the right')
assert.ok(src.includes("router.replace({ pathname: '/chat/[id]', params: { id, kind: 'direct' } })"), 'opens a direct chat')
ok('opens the direct chat')
console.log(`username-card-1222: ${n} checks passed`)
