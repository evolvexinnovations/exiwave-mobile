import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { roleChoices } from '../src/features/communities/communityModel'

// 30 Dec (owner): "if I make person B admin, B should not be able to make a member admin".
const g = readFileSync(new URL('../src/app/group/[id].tsx', import.meta.url), 'utf8')
assert.ok(g.includes('    if (isOwner) {\n      out.push(m.role === \'MEMBER\''), 'groups: Make / Dismiss admin only for the owner')
assert.ok(g.includes("if (isOwner || m.role === 'MEMBER') out.push({ key: 'remove'"), 'an admin removes plain members only')
assert.deepEqual(roleChoices('ADMIN', 'MEMBER'), ['MODERATOR'], 'circles: an admin can make a moderator, never an admin or owner')
assert.ok(!roleChoices('ADMIN', 'MEMBER').includes('ADMIN') && roleChoices('ADMIN', 'ADMIN').length === 0)
assert.ok(roleChoices('OWNER', 'MEMBER').includes('ADMIN'))
console.log('ok only the owner makes admins (5 checks)')
