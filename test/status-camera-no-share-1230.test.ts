import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { statusMenuKeys } from '../src/features/status/statusMenuModel'
import { visibleStatusTools } from '../src/features/status/statusAddModel'

// 30 Dec (owner): no "Share to Facebook / Instagram" on statuses; the camera on My Status opens Add status.
const mine = statusMenuKeys({ own: true, kind: 'image', hasMedia: true, hasText: false, sharingAllowed: true })
assert.ok(!mine.includes('facebook' as never) && !mine.includes('instagram' as never), 'no Facebook / Instagram')
assert.deepEqual(mine, ['forward', 'save', 'delete'])
assert.deepEqual(visibleStatusTools(), ['text', 'layout', 'voice'], 'Add status: Text · Layout · Voice (no songs, no AI yet)')
const s = readFileSync(new URL('../src/features/status/StatusList.tsx', import.meta.url), 'utf8')
assert.ok(s.includes("<Pressable onPress={() => onCompose('image')}"), 'camera → Add status (Camera tile + Recents)')
console.log('ok status camera + no FB/IG (4 checks)')
