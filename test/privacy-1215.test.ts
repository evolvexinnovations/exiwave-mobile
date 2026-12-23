import './setup'
import assert from 'node:assert'
import fs from 'node:fs'
import path from 'node:path'
import { privacy1215Strings } from '../src/core/i18n/extra/privacy1215'

// 15 Dec (owner): Privacy & Contact Control in 6 categories - Chats, Groups, App lock, Two-step verification,
// Blocked contacts, Link preview. Chats: who can call, Calls, who can message, profile photo, restrict people,
// time rules, quiet hours, last seen. Groups: who can add me, last seen & online, quiet hours.
let n = 0
const ok = (s: string) => { n++; console.log('  ✓ ' + s) }
const read = (p: string) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8')
const rows = read('src/features/privacy/privacyRows.tsx')
const keysOf = (name: string) => {
  const start = rows.indexOf(`  const ${name}: PrivacyRow[] = [`)
  const body = rows.slice(start, rows.indexOf('\n  ]', start))
  return [...body.matchAll(/key: '([a-zA-Z]+)'/g)].map((m) => m[1]).concat(body.includes('    quiet') || body.includes('quiet,') ? [] : [])
}
assert.deepStrictEqual(keysOf('categories'), ['chats', 'groups', 'applock', 'twostep', 'blocked', 'links'])
ok('top level: Chats, Groups, App lock, Two-step verification, Blocked contacts, Link preview')

const chats = rows.slice(rows.indexOf('  const chats: PrivacyRow[] = ['), rows.indexOf('  const chatsMore'))
// 21 Dec (tester row 19): "Who can call me?" is only inside Calls now.
assert.ok(!chats.includes("route: '/privacy/call'"))
const order = ["route: '/privacy/calls'", "route: '/privacy/message'", "route: '/privacy/profile-photo'", "route: '/privacy/people'", "route: '/privacy/time-rules'", '    quiet,', '    lastSeen']
let at = -1
for (const o of order) { const i = chats.indexOf(o); assert.ok(i > at, o); at = i }
ok('Chats: Calls (with who can call inside) · who can message · profile photo · restrict people · time rules · quiet hours · last seen')
const groups = rows.slice(rows.indexOf('  const groups: PrivacyRow[] = ['), rows.indexOf('  const categories'))
assert.ok(groups.includes("route: '/privacy/visibility?kind=groups'") && groups.includes('    lastSeen,') && groups.includes('    quiet'))
ok('Groups: who can add me · last seen & online · quiet hours')
const more = rows.slice(rows.indexOf('  const chatsMore'), rows.indexOf('  const groups'))
for (const r of ["kind=about'", "kind=phone'", "'/privacy/default-timer'", "'/privacy/chat-lock'"]) assert.ok(more.includes(r), r)
ok('nothing lost: About, Phone number, Default message timer, Chat lock under Chats → More')

const home = read('src/app/privacy/index.tsx')
assert.ok(home.includes('<PrivacyRowsCard rows={categories} />') && !home.includes("'/privacy/checkup'"))
const sec = read('src/app/privacy/section.tsx')
assert.ok(sec.includes("const groups = cat === 'groups'") && sec.includes('rows.chatsMore'))
for (const l of ['te', 'ta', 'hi'] as const) for (const k of Object.keys(privacy1215Strings.en)) assert.ok((privacy1215Strings[l] as Record<string, string>)[k], l + k)
ok('screens + 4 languages')
console.log(`privacy-1215: ${n} checks passed`)
