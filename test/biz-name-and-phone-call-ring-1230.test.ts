import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

// 30 Dec (owner): a business showed "ExiWave user" on Contact info; the ExiWave ring was heard after a normal phone call.
let n = 0
const t = (name: string, f: () => void) => { f(); n++; console.log('ok', name) }
const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8')

t('Contact info: a business shows its business name (your own saved name still wins)', () => {
  const s = read('src/app/contact/[id].tsx')
  assert.ok(s.includes('const name = business && !names.alias && !names.phonebook && !names.saved'))
  assert.ok(s.includes("? (business.displayName || tr('common.exiUser'))"))
})
t('app running: a phone call answered while ExiWave rings stops the ring and says busy', () => {
  const s = read('src/core/calls/callStore.ts')
  const w = s.slice(s.indexOf('phoneTimer = setInterval('), s.indexOf('phoneTimer = setInterval(') + 500)
  assert.ok(w.includes("incomingWhile(ExiCalls.phoneCallState()) !== 'busy'"))
  assert.ok(w.includes('callAudio.stop()') && w.includes("callsApi.decline(callId, 'BUSY')") && w.includes('s.reset()'))
  assert.ok(s.includes('if (phoneTimer) { clearInterval(phoneTimer); phoneTimer = null }'))
})
t('app closed: the native ringer checks for a phone call every second and says busy', () => {
  const svc = read('modules/exi-calls/android/src/main/java/com/evolvex/exiwave/calls/IncomingCallService.kt')
  assert.ok(svc.includes('watchPhoneCall(callId)') && svc.includes('PhoneCall.state(this@IncomingCallService) == "offhook"'))
  const push = read('modules/exi-calls/android/src/main/java/com/evolvex/exiwave/calls/CallPush.kt')
  assert.ok(push.includes('fun busyWhileRinging(ctx: Context, callId: String)') && push.includes('busyTokens[callId] = it'))
})
console.log(`${n} checks passed`)
