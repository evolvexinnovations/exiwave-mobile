import './setup'
import assert from 'node:assert'
import fs from 'node:fs'
import path from 'node:path'
import { dayBucket, sectioned, favoritePeople, CALL_FILTERS } from '../src/features/calls/callsLookModel'
import { chatSections } from '../src/features/home/chatSections'
import { lkStrings } from '../src/core/i18n/extra/look1221'

// 21 Dec 2026 (owner): "the UI should be exactly like the images I have sent".
let n = 0
const ok = (s: string) => { n++; console.log('  ✓ ' + s) }
const read = (p: string) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8')

{
  const now = new Date('2026-12-21T12:00:00')
  assert.strictEqual(dayBucket('2026-12-21T01:00:00', now), 'today')
  assert.strictEqual(dayBucket('2026-12-20T23:59:00', now), 'yesterday')
  assert.strictEqual(dayBucket('2026-12-15T10:00:00', now), '2026-12-15')
  const rows = [{ id: 'a', at: '2026-12-21T10:24:00', u: false }, { id: 'b', at: '2026-12-21T09:41:00', u: false }, { id: 'x', at: '2026-12-20T20:00:00', u: true }, { id: 'c', at: '2026-12-20T18:00:00', u: false }]
  const items = sectioned(rows, (r) => r.at, (r) => r.u, now)
  assert.deepStrictEqual(items.map((i) => (i.kind === 'section' ? `[${i.bucket}${i.count ? ':' + i.count : ''}]` : i.row.id)), ['[today]', 'a', 'b', '[yesterday]', 'c', '[unknown:1]', 'x'])
  assert.deepStrictEqual(sectioned(rows, (r) => r.at, undefined, now).filter((i) => i.kind === 'section').length, 2)
  assert.deepStrictEqual(favoritePeople(['f1'], ['p2', 'p3', 'p2', 'f1', 'p2', 'p3', 'p4'], 3), ['f1', 'p2', 'p3'])
  assert.deepStrictEqual(CALL_FILTERS, ['all', 'missed', 'incoming', 'outgoing', 'unknown'])
  ok('Calls: Today / Yesterday sections, an Unknown section last with its count, Favorites, 5 filters')
}
{
  const list = [{ key: 'direct:a', kind: 'direct' }, { key: 'group:g', kind: 'group' }, { key: 'direct:p', kind: 'direct' }, { key: 'group:h', kind: 'group' }]
  const s = chatSections(list, ['direct:p'])
  assert.deepStrictEqual(s.map((i) => (i.kind === 'header' ? `#${i.section}` : i.key)), ['#pinned', 'direct:p', 'direct:a', '#groups', 'group:g', 'group:h']) // 28 Dec: no "Recent Chats" heading
  assert.deepStrictEqual(chatSections([{ key: 'group:g', kind: 'group' }], []).map((i) => i.key), ['h:groups', 'group:g'], 'empty parts have no header')
  ok('Chats: Pinned, Recent Chats and Groups parts (empty parts left out)')
}
{
  for (const l of ['te', 'ta', 'hi'] as const) for (const k of Object.keys(lkStrings.en)) assert.ok(lkStrings[l][k as keyof typeof lkStrings.en]?.trim(), `${l} ${k}`)
  ok('every new text in English, Telugu, Tamil and Hindi')
}
{
  const ch = read('src/app/channels.tsx')
  for (const x of ['FoundingCard', 'lk.ch.categories', 'InviteCard', 'SearchPill', "'lk.cat.comedy'"]) assert.ok(ch.includes(x), x)
  assert.match(ch, /!ownsOne && <FoundingCard/, 'the "Create your first channel" card goes away once you own a channel')
  const calls = read('src/app/(tabs)/calls.tsx')
  for (const x of ["lk('lk.calls.new')", "lk('lk.calls.favorites')", "it.unknown", "lk('lk.calls.missedTag')"]) assert.ok(calls.includes(x), x)
  const st = read('src/features/status/StatusList.tsx')
  for (const x of ["lk('lk.st.whoCanSee'", "lk('lk.st.tapHint')", "lk('lk.st.add')", "lk('lk.st.muted')"]) assert.ok(st.includes(x), x)
  // 30 Dec (owner): the empty picture and Invite card were removed from Status.
  for (const x of ["lk('lk.st.inviteTitle')", 'EmptyOrbit']) assert.ok(!st.includes(x), x)
  const home = read('src/app/(tabs)/index.tsx')
  // 23 Dec (tester row 7): the Create Group button under the Groups list moved into the Groups ⋮ menu.
  for (const x of ['<CirclesEmpty', "lk('lk.ci.yoursN'", "lk('lk.gr.archived')", 'chatSections(filtered, pinned)']) assert.ok(home.includes(x), x)
  ok('Channels, Calls, Status, Circle, Groups and Chats carry the reference layout pieces')
}
console.log(`\nlook-1221: ${n} checks passed`)
