import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
// 30 Dec (owner): circles → Updates, tasks & events - "there is no delete option if i select the message".
const s = readFileSync(new URL('../src/app/circle/updates/[id].tsx', import.meta.url), 'utf8')
assert.ok(s.includes("onLongPress={canDelete(it) ? () => askDelete(it) : undefined}"), 'long-press offers Delete')
assert.ok(s.includes("it.createdBy === myId || staff") && s.includes("['OWNER', 'ADMIN', 'MODERATOR'].includes(circle.data?.myRole ?? '')"), 'own items, or any item for circle staff')
assert.ok(s.includes('await circlesApi.deleteItem(id!, it.id)'), 'deletes on the server')
console.log('ok circle items delete (3 checks)')
