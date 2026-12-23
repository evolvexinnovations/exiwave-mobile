import './setup'
import assert from 'node:assert'
import fs from 'node:fs'
import path from 'node:path'
import { matchPeople, allPicked, toggleAll, toggleOne, candidates } from '../src/features/contacts/peoplePickerModel'
import { circleChatIds, withoutCircleChats } from '../src/features/communities/circleChatsModel'
import { ppStrings } from '../src/core/i18n/extra/people1221'

// 21 Dec 2026 tester rows 1 and 2.
let n = 0
const ok = (s: string) => { n++; console.log('  ✓ ' + s) }
const read = (p: string) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8')

{
  const people = [{ userId: 'a', name: 'Kavya', phone: '+91 98765 43210' }, { userId: 'b', name: 'Madhu P' }, { userId: 'c', name: 'Bindu' }]
  assert.deepStrictEqual(matchPeople(people, 'ma').map((p) => p.userId), ['b'])
  assert.deepStrictEqual(matchPeople(people, '98765').map((p) => p.userId), ['a'])
  assert.strictEqual(matchPeople(people, '  ').length, 3)
  let picked = toggleAll(people, new Set())
  assert.deepStrictEqual([...picked].sort(), ['a', 'b', 'c'], 'Select all picks everyone shown')
  assert.ok(allPicked(people, picked))
  picked = toggleAll(people, picked)
  assert.strictEqual(picked.size, 0, 'pressing it again clears them')
  // Select all only touches the people shown by the search; earlier picks stay.
  picked = toggleAll(matchPeople(people, 'bin'), toggleOne(new Set(), 'a'))
  assert.deepStrictEqual([...picked].sort(), ['a', 'c'])
  assert.ok(!allPicked([], new Set()), 'nothing shown is never "all picked"')
  const offered = candidates([{ userId: 'a' }, { userId: 'a' }, { userId: 'b', blocked: true }, { userId: 'x' }, { userId: 'm' }, { userId: '' }], ['m'], 'x')
  assert.deepStrictEqual(offered.map((c) => c.userId), ['a'], 'no members, blocked people, official account, duplicates or blanks')
  ok('several people at once: tick boxes, Select all (search-aware, toggles back), no members / blocked / official')
}
{
  const pickers = { group: read('src/app/group/[id].tsx'), circle: read('src/app/circle/[id].tsx'), channel: read('src/app/channel/[id].tsx'), newGroup: read('src/app/new-group.tsx') }
  assert.match(pickers.group, /<PeoplePicker visible=\{visible\} exclude=\{existing\}/)
  assert.match(pickers.circle, /<PeoplePicker visible=\{picker\}[^\n]*onDone=\{invite\}/)
  assert.match(pickers.circle, /await circlesApi\.invite\(circle\.id, userIds\)/)
  assert.ok(!/ContactPicker/.test(pickers.circle), 'circle no longer uses the one-at-a-time picker')
  assert.match(pickers.channel, /<PeoplePicker visible=\{inviting\}/)
  assert.match(pickers.channel, /for \(const uid of userIds\)[\s\S]*sendDirect\(uid, text\)/)
  assert.match(pickers.newGroup, /toggleAll\(people, picked\)/)
  assert.match(pickers.newGroup, /'checkbox' : 'square-outline'/)
  const ui = read('src/features/contacts/PeoplePicker.tsx')
  assert.match(ui, /onShow=\{reset\}/)
  assert.match(ui, /setPeople\(snapshot\(\)\)/, 'list fixed while the sheet is open (Android Modal crash, 18 Dec)')
  ok('Groups (new + add members), Circles (add members) and Channels (invite people) all use the multi-select picker')
}
{
  for (const l of ['te', 'ta', 'hi'] as const) for (const k of Object.keys(ppStrings.en)) assert.ok((ppStrings[l] as Record<string, string>)[k]?.trim(), `${l} ${k}`)
  ok('picker strings in all 4 languages')
}
{
  const ids = circleChatIds([{ announcementGroupId: 'G-CIRCLE' }, { announcementGroupId: null }, {}])
  assert.deepStrictEqual([...ids], ['g-circle'])
  const list = [{ key: 'group:g-circle', kind: 'group', peerId: 'G-circle' }, { key: 'group:g2', kind: 'group', peerId: 'g2' }, { key: 'direct:g-circle', kind: 'direct', peerId: 'g-circle' }]
  assert.deepStrictEqual(withoutCircleChats(list, ids).map((c) => c.key), ['group:g2', 'direct:g-circle'])
  assert.strictEqual(withoutCircleChats(list, new Set()).length, 3)
  const home = read('src/app/(tabs)/index.tsx')
  assert.match(home, /withoutCircleChats\(listWithEmptyGroups\(\), circleChats\)/)
  const layout = read('src/app/(tabs)/_layout.tsx')
  assert.match(layout, /withoutCircleChats\(conversations, circleChats\)/)
  assert.match(read('src/features/communities/circleChats.ts'), /queryKey: \['circles', 'chat-ids'\]/)
  ok('a circle\'s own chat stays in the Circle tab: not in Chats, Groups or the Home unread badge')
}
console.log(`\ntester-1221: ${n} checks passed`)
