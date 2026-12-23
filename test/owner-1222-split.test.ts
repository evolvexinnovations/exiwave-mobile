import './setup'
import assert from 'node:assert'
import fs from 'node:fs'
import path from 'node:path'
import { SEGMENT_ORDER, showsInSegment } from '../src/features/home/homeTabs'

// 22 Dec (owner): Chats, Groups and Circles each in their own tab instead of everything in Chats.
const read = (p: string) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8')
assert.deepStrictEqual([...SEGMENT_ORDER], ['chats', 'groups', 'communities', 'status'])
// Chats = people only; Groups = groups only
assert.ok(showsInSegment('direct', 'chats', 'All', false) && !showsInSegment('group', 'chats', 'All', false))
assert.ok(!showsInSegment('group', 'chats', 'Unread', false) && !showsInSegment('group', 'chats', 'Favorites', false))
assert.ok(showsInSegment('group', 'groups', 'All', false) && !showsInSegment('direct', 'groups', 'All', false))
// search, Mentions and own lists still look everywhere
assert.ok(showsInSegment('group', 'chats', 'All', true))
assert.ok(showsInSegment('group', 'chats', 'Mentions', false) && showsInSegment('group', 'chats', 'list:abc', false))
const home = read('src/app/(tabs)/index.tsx')
assert.ok(home.includes('if (!showsInSegment(c.kind, segment, filter, !!q)) return false'))
assert.ok(home.includes("showsInSegment(c.kind, segment, 'All', false)"), 'archived row per tab')
assert.ok(home.includes("communities: cm('cm.title')"), 'tab named Circles')
// 23 Dec (tester row 6): Chats shows its own (1:1 only) count too.
assert.ok(home.includes("(s.key === 'chats' || s.key === 'groups' || s.key === 'communities') && !active && segUnread[s.key] > 0"), 'unread counts on Groups / Circles tabs')
assert.ok(home.includes('circleChats.has(c.peerId.toLowerCase())'), 'circle unread from their announcement chats')
console.log('owner-1222-split: ok')
