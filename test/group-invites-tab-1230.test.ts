import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
// 30 Dec (owner): "group invite should be displayed in groups not near chats".
const s = readFileSync(new URL('../src/app/(tabs)/index.tsx', import.meta.url), 'utf8')
assert.ok(s.includes("{segment === 'groups' && !searching && !showArchived && inviteCount > 0 && ("), 'invites row only on the Groups tab')
assert.ok(!s.includes("segment !== 'status' && !searching && !showArchived && inviteCount > 0"), 'no longer on Chats')
console.log('ok group invites on Groups only (2 checks)')
