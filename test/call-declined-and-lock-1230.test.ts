import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { LEAVE_MESSAGE_SCREEN_MS, canLeaveMessage } from '../src/features/calls/missedCallModel'

// 30 Dec (owner): "Call declined" stayed on screen; with the phone off a call showed the chat list for a second first.
let n = 0
const t = (name: string, f: () => void) => { f(); n++; console.log('ok', name) }
const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8')

t('declined call screen goes back by itself after 4 s (still offers a voice/video message)', () => {
  assert.equal(LEAVE_MESSAGE_SCREEN_MS, 4000)
  assert.equal(canLeaveMessage({ outgoing: true, isGroup: false, endReason: 'DECLINED', connected: false }), true)
})
t('End on an ended call closes the screen at once', () => {
  const s = read('src/core/calls/callStore.ts')
  const h = s.slice(s.indexOf('async hangUp() {'), s.indexOf('async hangUp() {') + 300)
  assert.match(h, /if \(get\(\)\.phase === 'ended'\) \{ get\(\)\.reset\(\); return \}/)
})
t('incoming call shows instantly and covers the app (no chat list flash)', () => {
  const s = read('src/features/calls/CallOverlay.tsx')
  const inc = s.slice(s.indexOf("if (phase === 'incoming') {"), s.indexOf("if (phase === 'incoming') {") + 900)
  assert.ok(inc.includes('<Modal visible animationType="none" presentationStyle="fullScreen"'))
  assert.ok(inc.includes('<View pointerEvents="none" style={[FILL, { zIndex: 5000, elevation: 60 }]}>'))
  assert.ok(!inc.includes('animationType="slide"'))
})
console.log(`${n} checks passed`)
