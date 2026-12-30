import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

// 30 Dec (owner): single-app screen share failed; the screen changed look while a screen was shared; group / video
// call screens still had the old look.
let n = 0
const t = (name: string, f: () => void) => { f(); n++; console.log('ok', name) }
const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8')
const ov = read('src/features/calls/CallOverlay.tsx')

t('single app: the capture service starts at once on the main thread, and the capture waits for it', () => {
  const { patches } = require('../scripts/patch-native-deps.cjs') as { patches: { marker: string; replace: string }[] }
  const now = patches.find((p) => p.marker === 'EXIWAVE-PATCH fgs-now')!
  assert.ok(now.replace.indexOf('MediaProjectionService.launch(activity);') < now.replace.indexOf('ThreadUtils.runOnExecutor'))
  assert.ok(now.replace.includes('MediaProjectionService.awaitForeground(3000);'))
  assert.ok(patches.some((p) => p.marker === 'EXIWAVE-PATCH fgs-set' && p.replace.includes('inForeground = true;')))
  assert.ok(patches.some((p) => p.marker === 'EXIWAVE-PATCH fgs-clear'))
})
t('a "couldn\'t start" note goes once sharing works', () => {
  assert.ok(read('src/core/calls/callStore.ts').includes("set(r === 'on' ? { screenSharing: true, notice: null } : { screenSharing: false })"))
})
t('a voice call stays the voice call screen while the other person shares', () => {
  assert.ok(ov.includes("if (media !== 'VIDEO' && (mode === 'none' || (boxed && !!remoteVideo))) {"))
  assert.ok(ov.includes('share={boxed ? remoteVideo : null}'))
  assert.ok(ov.includes('<ShareStage trackRef={share} who={peerId} name={name} />'))
})
t('group and video call screens use the same look (theme colours, round labelled buttons)', () => {
  const g = ov.slice(ov.indexOf('function GroupCallScreen() {'), ov.indexOf('function OneToOneCall() {'))
  assert.ok(g.includes('<CallSurfaceContext.Provider value={surface}>') && g.includes('colors={look.gradient}'))
  const o = ov.slice(ov.indexOf('function OneToOneCall() {'))
  assert.ok(o.includes('<CallSurfaceContext.Provider value={surface}>'))
  const ca = ov.slice(ov.indexOf('function CallAction('), ov.indexOf('/** Emoji tray + raise hand'))
  assert.ok(ca.includes('useContext(CallSurfaceContext)') && ca.includes("active ? th.colors.primary"))
})
console.log(`${n} checks passed`)
