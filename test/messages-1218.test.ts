import { strict as assert } from 'node:assert'
import { readFileSync } from 'node:fs'
import { needsPushRegistration, parseReg, retryDelay, PUSH_REFRESH_MS } from '../src/core/push/pushRegModel'

let n = 0
const t = (name: string, fn: () => void) => { fn(); n++; console.log('ok -', name) }

t('push token: registers when the server has nothing for this sign-in', () => {
  assert.equal(needsPushRegistration(null, 'd1', 'tok', 1000), true)
  const saved = { deviceId: 'd1', token: 'tok', at: 1000 }
  assert.equal(needsPushRegistration(saved, 'd1', 'tok', 2000), false)
  assert.equal(needsPushRegistration(saved, 'd2', 'tok', 2000), true, 'reinstall / new sign-in = new device')
  assert.equal(needsPushRegistration(saved, 'd1', 'tok2', 2000), true, 'Android gave a new token')
  assert.equal(needsPushRegistration(saved, 'd1', null, 2000), false)
  assert.equal(needsPushRegistration(saved, 'd1', 'tok', 1000 + PUSH_REFRESH_MS), true, 'refreshed every so often')
})
t('push token: saved note parsing and retry waits', () => {
  assert.equal(parseReg(null), null)
  assert.equal(parseReg('{bad'), null)
  assert.deepEqual(parseReg(JSON.stringify({ deviceId: 'd', token: 't', at: 5 })), { deviceId: 'd', token: 't', at: 5 })
  assert.equal(retryDelay(0), 5000)
  assert.ok((retryDelay(3) ?? 0) > (retryDelay(1) ?? 0))
  assert.equal(retryDelay(99), null)
})
t('app keeps registering (not once at start)', () => {
  const svc = readFileSync('src/core/AppServices.tsx', 'utf8')
  assert.ok(svc.includes('keepPushRegistered()'))
  assert.ok(!svc.includes('registerForPush().catch'))
  const push = readFileSync('src/core/push/push.ts', 'utf8')
  assert.ok(push.includes('addPushTokenListener'))
  assert.ok(push.includes("st === 'active'"))
})
t('sync only says "kept" once the messages are really saved', () => {
  const s = readFileSync('src/features/chat/messageStore.ts', 'utf8')
  assert.ok(s.includes('saveWithRetry('))
  assert.ok(!s.includes('await persistMessages(toSave.map((m) => (now[m.conversationKey] ?? []).find((x) => x.id === m.id) ?? m)).catch(() => {})'))
  assert.ok(/a\.state === 'PERSISTED'\) a\.state = 'DELIVERED'/.test(s))
})
t('Quiet hours & DND: no crash from the contact picker or the time fields', () => {
  const q = readFileSync('src/app/privacy/quiet-hours.tsx', 'utf8')
  assert.ok(/addException\(userId: string\) \{\n\s+setPicker\(false\)/.test(q), 'picker closes before saving')
  // 21 Dec (tester row 20): no display toggle at all now — the time rows are always there, faded when off.
  assert.ok(!q.includes("display: quiet") && q.includes("opacity: quiet ? 1 : 0.4") && q.includes("pointerEvents={quiet ? 'auto' : 'none'}"), 'time fields always mounted')
  const c = readFileSync('src/app/privacy/[channel].tsx', 'utf8')
  // 29 Dec: kept in state now (it used to be reset on the first closing frame)
  assert.ok(c.includes('if (visible !== shownFor) { setShownFor(visible); if (visible) setList('), 'picker list fixed while open/closing')
  assert.ok(c.includes('picked.current = true'), 'one pick per opening')
  assert.ok(/addPerson\(userId: string\) \{[\s\S]{0,200}setPicker\(false\)\n\s+await afterSheetClosed\(\)[^\n]*\n\s+await guarded/.test(c)) // 29 Dec: + wait for the sheet to close
})
console.log(`messages-1218: ${n} groups passed`)
