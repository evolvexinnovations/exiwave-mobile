import './setup'
import assert from 'node:assert'
import fs from 'node:fs'
import path from 'node:path'
import { emptyDraft, stepOf, back, topics, canSend, toRequest, filterPick, type Draft } from '../src/features/support/supportModel'
import { hpStrings } from '../src/core/i18n/extra/help1223'

// 23 Dec (owner): Settings → Help & support asks whether you need to report something or need help, about a chat,
// group, circle or channel.
let d: Draft = emptyDraft()
assert.equal(stepOf(d), 'kind')
assert.deepEqual(topics('REPORT'), ['CHAT', 'GROUP', 'CIRCLE', 'CHANNEL'], 'reports are always about something specific')
assert.deepEqual(topics('HELP'), ['CHAT', 'GROUP', 'CIRCLE', 'CHANNEL', 'OTHER'], 'help can be about something else')

// report a chat: kind → about → pick → details; needs a reason; block only for chats
d = { ...d, kind: 'REPORT' }; assert.equal(stepOf(d), 'about')
d = { ...d, about: 'CHAT' }; assert.equal(stepOf(d), 'pick')
d = { ...d, target: { id: 'u-bad', name: '+91 93923 73284' } }; assert.equal(stepOf(d), 'details')
assert.equal(canSend(d), false, 'a report needs what is wrong')
d = { ...d, category: 'HARASSMENT', message: '  threats  ', alsoBlock: true }
assert.equal(canSend(d), true)
assert.deepEqual(toRequest(d), { kind: 'REPORT', about: 'CHAT', targetId: 'u-bad', targetName: '+91 93923 73284', category: 'HARASSMENT', message: 'threats', alsoBlock: true })
assert.equal(toRequest({ ...d, about: 'GROUP' }).alsoBlock, false, 'block is only for a person')
// back steps undo one choice at a time
assert.equal(stepOf(back(d)!), 'pick'); assert.equal(back(d)!.category, null)
assert.equal(back(emptyDraft()), null, 'back from the first step leaves the screen')

// help with "something else": no pick step; needs a message
let h: Draft = { ...emptyDraft(), kind: 'HELP', about: 'OTHER' }
assert.equal(stepOf(h), 'details')
assert.equal(canSend(h), false)
h = { ...h, message: 'How do I move my chats to a new phone?' }
assert.equal(canSend(h), true)
assert.deepEqual(toRequest(h), { kind: 'HELP', about: 'OTHER', message: 'How do I move my chats to a new phone?', alsoBlock: false })
assert.equal(stepOf(back(h)!), 'about')
assert.equal(canSend({ ...h, message: 'x'.repeat(1001) }), false, 'over 1,000 characters')

assert.deepEqual(filterPick([{ name: 'Society chat' }, { name: 'Office' }], 'soc').map((r) => r.name), ['Society chat'])

// wiring: the menu row, the screen, the API
const read = (p: string) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8')
const sections = read('src/features/settings/SettingsSections.tsx')
const help = sections.slice(sections.indexOf("case 'help':"))
assert.ok(help.indexOf("hp('hp.menu')") > 0 && help.indexOf("hp('hp.menu')") < help.indexOf('o4.inv.menu'), 'first row of Help & support')
assert.ok(help.includes("router.push('/settings/help-request' as never)"))
const screen = read('src/app/settings/help-request.tsx')
for (const s of ['supportApi.send(toRequest(d))', 'groupsApi.mine', 'circlesApi.mine', 'channelsApi.mine', 'channelsApi.directory', "c.kind === 'direct'", 'OFFICIAL_ACCOUNT_ID', '<MyRequests'])
  assert.ok(screen.includes(s), s)
assert.ok(read('src/modules/support.ts').includes("apiPost<MySupportRequest>('/support/requests', body)"))
for (const l of ['te', 'ta', 'hi'] as const) for (const k of Object.keys(hpStrings.en)) assert.ok((hpStrings[l] as Record<string, string>)[k], l + ' ' + k)
console.log('owner-1223-help: ok')
