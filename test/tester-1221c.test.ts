import './setup'
import assert from 'node:assert'
import fs from 'node:fs'
import path from 'node:path'
import { lkStrings } from '../src/core/i18n/extra/look1221'

// 21 Dec 2026 tester round, rows 14-17 (video calls). Source checks only; the phone test is separate.
let n = 0
const ok = (s: string) => { n++; console.log('  ✓ ' + s) }
const read = (p: string) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8')
const ov = read('src/features/calls/CallOverlay.tsx')
const fnBody = (name: string) => { const i = ov.indexOf(name); assert.ok(i >= 0, name); return ov.slice(i, ov.indexOf('\n}\n', i)) }

{
  // Row 14: a "Mini screen" button that shrinks the call into the floating window (top right), in a row that fits.
  const more = fnBody('function MoreCallActions()')
  // 22 Dec (owner): Mini Screen tries Android's floating window first, else the in-app one at the top right.
  assert.ok(more.includes("label={lkT('lk.call.mini')}") && more.includes('openMiniScreen(setMinimized)'))
  const mini = fnBody('function MiniCallWindow(')
  assert.ok(mini.includes('let at = { x: width - W - 12, y: insets.top + 64 }'), 'starts top right')
  const one = fnBody('function OneToOneCall()')
  const rows = one.slice(one.indexOf('<CallAction icon={muted'))
  const firstRow = rows.slice(0, rows.indexOf('</View>'))
  assert.ok(!firstRow.includes('<MoreCallActions />') && !firstRow.includes("cx('cx.captions')"), 'first row: mute, video, flip, speaker only')
  const second = rows.slice(rows.indexOf('</View>'))
  assert.ok(second.indexOf("label={tr('call.end')}") < second.indexOf('<MoreCallActions />'), 'Mini screen beside End')
  ok('row 14: Mini screen button (visible, beside End) opens the floating window at the top right')
}
{
  // Row 15: the floating window shows my small self-preview too; PiP switched off by Android is explained.
  assert.ok(fnBody('function PipView()').includes('<MiniSelf bigIsMine={v.mine} />'))
  assert.ok(fnBody('function MiniCallWindow(').includes('<MiniSelf bigIsMine={v.mine} />'))
  assert.ok(ov.includes('ExiCalls.setAutoPip(true, 9, 16)'), 'auto picture-in-picture on Home still on')
  assert.ok(fnBody('function PipOffNote()').includes('ExiCalls.openPipSettings()'))
  const kt = read('modules/exi-calls/android/src/main/java/com/evolvex/exiwave/calls/ExiCallsModule.kt')
  assert.ok(kt.includes('Function("pipAllowed")') && kt.includes('OPSTR_PICTURE_IN_PICTURE') && kt.includes('android.settings.PICTURE_IN_PICTURE_SETTINGS'))
  const idx = read('modules/exi-calls/index.ts')
  assert.ok(idx.includes('pipAllowed: () => true') && idx.includes('openPipSettings: () => false'), 'older builds: safe stand-ins')
  ok('row 15: PiP shows the other person + my small preview; "floating video is off" note opens the switch')
}
{
  // Row 16: incoming VIDEO call has its own full-screen look.
  assert.ok(fnBody('function IncomingCall()').includes("media === 'VIDEO' ? <IncomingVideoCall /> : <IncomingVoiceCall />"))
  const v = fnBody('function IncomingVideoCall()')
  // 22 Dec: restyled by the owner's mockup — the essentials stay.
  for (const s of ["lk('lk.call.incomingVideo')", "lk('lk.call.e2e')", 'color="#EF4444"', 'icon="videocam" color={BRAND.green}', '<PeerAvatar']) assert.ok(v.includes(s), s)
  ok('row 16: incoming video call screen: photo background, name, "Incoming video call…", red Decline, green video Accept')
}
{
  // Row 17: no red sharing banner / explanation while I share; the TC-342 "they see nothing" warning stays.
  const one = fnBody('function OneToOneCall()')
  assert.ok(!one.includes("par('par.call.sharing')") && !one.includes("c1130('share.protectedNote')"))
  assert.ok(one.includes("screenSharing && shareHidden && <Txt") && one.includes("c1201('ss.meHidden')"))
  ok('row 17: no "Sharing your screen" banner or text over the call')
}
{
  for (const l of ['te', 'ta', 'hi'] as const) for (const k of ['lk.call.mini', 'lk.call.pipOff', 'lk.call.pipOn', 'lk.call.incomingVideo', 'lk.call.videoCall', 'lk.call.e2e'] as const) assert.ok(lkStrings[l][k], l + k)
  ok('new texts in en/te/ta/hi')
}
console.log(`tester-1221c (rows 14-17): ${n} ok`)
