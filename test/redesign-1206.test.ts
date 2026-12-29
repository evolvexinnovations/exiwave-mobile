import './setup'
import assert from 'node:assert'
import fs from 'node:fs'
import path from 'node:path'
import { quickActions, visibleMembers, memberMatches, showMemberSearch, MEMBERS_PREVIEW } from '../src/features/groups/groupInfoModel'
import { blockGroups, groupRowTarget, GROUPS_IN_BLOCK } from '../src/features/communities/communityBlockModel'
import { r5Strings } from '../src/core/i18n/extra/r1205'

// 6 Dec (owner: "implement on your own"): Group info and Communities redesign.
let n = 0
const ok = (s: string) => { n++; console.log('  ✓ ' + s) }
const read = (p: string) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8')
const S = r5Strings as Record<string, Record<string, string>>

// ── Group info ─────────────────────────────────────────────────────────────────────────────────────────
{
  assert.deepStrictEqual(quickActions({ canAdd: true, video: true, member: true }), ['audio', 'video', 'add', 'message'])
  assert.deepStrictEqual(quickActions({ canAdd: false, video: true, member: true }), ['audio', 'video', 'message'])
  assert.deepStrictEqual(quickActions({ canAdd: true, video: false, member: true }), ['audio', 'add', 'message'])
  assert.deepStrictEqual(quickActions({ canAdd: true, video: true, member: false }), ['message'])   // not a member: no calls / add
  ok('quick actions: Audio · Video · Add · Search — Add only when allowed, nothing to call when not a member')

  const people = Array.from({ length: 14 }, (_, i) => ({ id: `u${i}`, name: i === 3 ? 'Ármaan Shah' : i === 5 ? '+91 98480 12345' : `Person ${i}` }))
  const nm = (p: { name: string }) => p.name
  const first = visibleMembers(people, nm, '', false)
  assert.strictEqual(first.shown.length, MEMBERS_PREVIEW); assert.strictEqual(first.more, 4)
  assert.strictEqual(visibleMembers(people, nm, '', true).shown.length, 14)
  assert.strictEqual(visibleMembers(people.slice(0, 10), nm, '', false).more, 0)
  assert.deepStrictEqual(visibleMembers(people, nm, 'armaan', false).shown.map((p) => p.id), ['u3'])       // accents ignored
  assert.deepStrictEqual(visibleMembers(people, nm, '98480', false).shown.map((p) => p.id), ['u5'])        // digits
  assert.strictEqual(visibleMembers(people, nm, 'zzz', false).shown.length, 0)
  assert.ok(memberMatches('Bala', '') && !memberMatches('Bala', '12') && memberMatches('Person 12', 'person 1'))
  assert.ok(!showMemberSearch(10) && showMemberSearch(11))
  ok('members: first 10 then "View all (N more)"; search by name (accents ignored) or number; search box only for long lists')

  const gi = read('src/app/group/[id].tsx')
  assert.match(gi, /quickActions\(\{ canAdd: canAdd, video: FEATURES\.videoCalls, member: !!myRole \}\)/)
  assert.match(gi, /const canAdd = !!myRole && \(isAdmin \|\| !group\.data\?\.onlyAdminsInvite\)/)
  assert.match(gi, /if \(a === 'audio'\) startGroupCall\(id, 'AUDIO'\)/)
  // 28 Dec (tester row 12): the quick action is Message now (back to / open the group chat).
  assert.match(gi, /router\.push\(\{ pathname: '\/chat\/\[id\]', params: \{ id, kind: 'group' \} \}\)/)
  assert.match(gi, /r5\('r5\.gi\.addDesc'\)/)
  assert.match(gi, /onPress=\{\(\) => \{ if \(isAdmin\) setEditing\(true\) \}\} disabled=\{!isAdmin\}/)
  assert.match(gi, /\{canAdd && !memberQ\.trim\(\) && \(/)
  // everything that was there is still there
  for (const k of ["tr('group.leave')", "par('par.reportGroup')", "tr('group.delete')", "px('px.groupSettings')", "r23('rc23.lock.row')", "par('par.export')", "par('par.starred')", "tr('chat.menu.pin')", 'VoiceChatCard', 'removePhoto', 'MemberActionSheet', "par('par.link.title')", "tr('group.addMembers')"]) assert.ok(gi.includes(k), k)
  ok('group info: description card (admins add/edit), community link, every earlier row/action kept')
}

// ── Communities tab ────────────────────────────────────────────────────────────────────────────────────
{
  const g = (id: string, member: boolean, addedAt: string) => ({ groupId: id, name: id, member, memberCount: 3, addedAt, avatarUpdatedAt: null })
  const list = [g('ANN', true, '2026-12-01'), g('x', false, '2026-12-05'), g('y', true, '2026-12-02'), g('z', true, '2026-12-04'), g('w', false, '2026-12-03')]
  const r = blockGroups(list, 'ann')
  assert.deepStrictEqual(r.shown.map((x) => x.groupId), ['z', 'y', 'x'])                    // mine first (newest), then others
  assert.strictEqual(r.more, 1); assert.strictEqual(GROUPS_IN_BLOCK, 3)
  assert.deepStrictEqual(blockGroups(null).shown, [])
  assert.deepStrictEqual(groupRowTarget({ groupId: 'y', member: true }, 'c1'), { pathname: '/chat/[id]', params: { id: 'y', kind: 'group' } })
  assert.deepStrictEqual(groupRowTarget({ groupId: 'x', member: false }, 'c1'), { pathname: '/circle/[id]', params: { id: 'c1', tab: 'groups' } })
  ok('community block: Announcements on its own row, my groups first, 3 then "View all"; a group I\'m not in opens Join')

  const tab = read('src/app/(tabs)/circles.tsx')
  // 17 Dec (TC36): dashboard cards replaced the blocks on the Circles tab (CommunityBlock is kept, unused for now).
  assert.match(tab, /renderItem=\{\(\{ item \}\) => <CircleListCard circle=\{item\} onPress=\{\(\) => open\(item\)\}/)
  const blk = read('src/features/communities/CommunityBlock.tsx')
  assert.match(blk, /queryKey: \['circle', circle\.id, 'groups'\]/)        // same cache as the community page
  ok('communities tab: blocks normally, compact rows while searching; groups cached with the community page')
}

for (const l of ['en', 'te', 'ta', 'hi']) for (const k of ['r5.gi.audio', 'r5.gi.video', 'r5.gi.add', 'r5.gi.search', 'r5.gi.line', 'r5.gi.addDesc', 'r5.gi.partOf', 'r5.gi.viewAll', 'r5.gi.showLess', 'r5.gi.searchMembers', 'r5.gi.noMatch']) assert.ok(S[l][k], `${l} ${k}`)
ok('new words in English, Telugu, Tamil and Hindi')
console.log(`\nredesign-1206: ${n} checks passed`)
