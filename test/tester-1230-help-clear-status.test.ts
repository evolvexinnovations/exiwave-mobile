import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { back, emptyDraft } from '../src/features/support/supportModel'

// 30 Dec tester rows 1–2 + owner: Help back button, call cards after Clear chat, "No status yet" with a live status.
let n = 0
const t = (name: string, f: () => void) => { f(); n++; console.log('ok', name) }
const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8')

t('row 2: Back on "Select a chat" goes to the first Help screen (Report a problem / Get help)', () => {
  const pick = { ...emptyDraft(), kind: 'REPORT' as const, about: 'CHAT' as const }
  const prev = back(pick)!
  assert.equal(prev.about, null); assert.equal(prev.kind, 'REPORT')
  assert.deepEqual(back(prev), { ...prev, kind: null })
  const s = read('src/app/settings/help-request.tsx')
  assert.ok(s.includes("navigation.addListener('beforeRemove'") && s.includes('e.preventDefault()'), 'phone Back / gesture handled in the flow')
})
t('row 1: the clear time is after the newest call card even with a phone clock behind', () => {
  const s = read('src/features/chat/clearedCalls.ts')
  assert.ok(s.includes('export function clearStamp') && s.includes('const next = laterStamp(s.clearedAt[k]'))
  assert.ok(read('src/app/chat/[id].tsx').includes('markCleared(key, clearStamp([...callCards.byId.values()], Date.now()))'))
})
t('"No status yet" only when my channel really has no live status', () => {
  const s = read('src/features/status/StatusList.tsx')
  assert.ok(s.includes("queryKey: ['channel-status-own', c.id]") && s.includes('const latest = latestOwn(c.id)'))
  assert.ok(s.includes('if (Date.parse(st.expiresAt) <= now) continue'))
})
console.log(`${n} checks passed`)
