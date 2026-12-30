import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

// 30 Dec (owner mockup "ExiWave New Call Contacts Screen"): Calls → New call opens this screen.
const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8')
const s = read('src/app/new-call.tsx')
const calls = read('src/app/(tabs)/calls.tsx')
// 30 Dec later (owner: "hide + icons in calls"): the + is gone and the floating button is switched off; the empty-list button stays.
assert.equal((calls.match(/router\.push\('\/new-call' as never\)/g) ?? []).length, 2, 'the (switched-off) floating button and the empty-list button')
for (const k of ['nc.newCall', 'nc.newVideo', 'nc.group'] as const) assert.ok(s.includes(`n('${k}')`), k)
assert.ok(s.includes("n('nc.contacts', { n: contacts.length })"), '"Your Contacts on ExiWave (N)"')
assert.ok(s.includes("call(item.userId, 'VIDEO')") && s.includes("call(item.userId, 'AUDIO')"), 'video + voice on every contact')
assert.ok(s.includes('contactsApi.discover([e164])'), 'a new number is looked up on ExiWave')
assert.ok(s.includes("void startGroupCall(id, 'AUDIO')"), 'group call')
assert.ok(s.includes("n('nc.messageYourself')") && s.includes('p.userId !== myId'), 'me last, as "Message yourself" (no calling yourself)')
assert.ok(read('src/core/i18n/extra/newCall1230.ts').includes("'nc.contacts': 'Your Contacts on ExiWave ({n})'"))
console.log('ok new call screen (9 checks)')
