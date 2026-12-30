import './setup'
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { dialogTone, dismissIndex, orderButtons, toneIsDanger } from '../src/ui/dialogTone'
import { closedCallsNeed } from '../src/features/calls/closedCallsModel'
import { callTargetOfKey } from '../src/features/chat/callTarget'
import { filterCircles } from '../src/features/communities/circleFilter'
import { pickCountryIso } from '../src/shared/countries'
import { installEpochFrom, hiddenBeforeInstall } from '../src/core/install/installEpochModel'
import { videoQualityFor, p2pMediaAttempts, P2P_HD_VIDEO, callShowsOverLock } from '../src/features/calls/callConnectModel'

// 17 Dec tester sheet, third round (TC43–TC48).
const src = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8')
let n = 0
const ok = (s: string) => { n++; console.log('  ✓ ' + s) }

// TC43: the text status has no bordered box (the text fills the screen).
const cs = src('src/features/status/ComposeStatus.tsx')
assert.ok(!cs.includes("borderRadius: 22, borderWidth: 1, borderColor: 'rgba(255,255,255,0.22)'") && cs.includes("// 17 Dec (TC42/TC43): the text fills the screen (no card)"))
ok('TC43 full-screen text status without a box')

// TC44: calls ring with ExiWave closed — the phone clock no longer drops call pushes; the server says when the call is over; one-time setup ask.
const push = src('modules/exi-calls/android/src/main/java/com/evolvex/exiwave/calls/CallPush.kt')
assert.ok(!push.includes('if (expired(sentTime, System.currentTimeMillis()))') && push.includes('STALE_MS = 10 * 60_000L'))
assert.ok(push.includes('optBoolean("alerted", true) == false') && push.includes('call already over on the server: stop ringing'))
assert.equal(closedCallsNeed({ battery: false, fullScreen: false }), 'battery')
assert.equal(closedCallsNeed({ battery: true, fullScreen: false }), 'fullScreen')
assert.equal(closedCallsNeed({ battery: true, fullScreen: true }), null)
// 18 Dec: "Display over other apps" (calls open on screen while the phone is in use); each asked once.
assert.equal(closedCallsNeed({ battery: true, overlay: false, fullScreen: false }), 'overlay')
assert.equal(closedCallsNeed({ battery: false, overlay: false, fullScreen: false }, new Set(['battery'])), 'overlay')
assert.equal(closedCallsNeed({ battery: false, overlay: false, fullScreen: true }, new Set(['battery', 'overlay'])), null)
assert.ok(src('src/app/_layout.tsx').includes('void offerClosedCallsSetup()'))
ok('TC44 incoming calls with ExiWave closed')

// TC45: Clear chat also clears that chat's calls.
const store = src('src/features/chat/messageStore.ts')
assert.ok(store.includes('await callsApi.clearLogWith(target)') && store.includes("queryKey: ['calls']"))
assert.deepEqual(callTargetOfKey('direct:u1'), { peerId: 'u1' })
assert.deepEqual(callTargetOfKey('group:g1'), { groupId: 'g1' })
assert.equal(callTargetOfKey('channel:x'), null)
ok('TC45 clear chat clears its call history')

// TC46/TC47: one popup design everywhere.
assert.equal(dialogTone('Block Gowthami @ Evolve X?', 'Blocked contacts…', [{ text: 'Cancel', style: 'cancel' }, { text: 'Block', style: 'destructive' }]), 'block')
assert.equal(dialogTone('Unblock Raj?', undefined, [{ text: 'Cancel', style: 'cancel' }, { text: 'Unblock' }]), 'confirm')
assert.equal(dialogTone('Delete message?', undefined, [{ text: 'Cancel', style: 'cancel' }, { text: 'Delete', style: 'destructive' }]), 'delete')
assert.equal(dialogTone('Log out?', undefined, [{ text: 'Cancel', style: 'cancel' }, { text: 'Log out', style: 'destructive' }]), 'logout')
assert.equal(dialogTone("Couldn't send", 'Try again.', [{ text: 'OK' }]), 'error')
assert.equal(dialogTone('Saved', undefined, [{ text: 'OK' }]), 'success')
assert.equal(dialogTone('ప్రశ్న?', undefined, [{ text: 'రద్దు', style: 'cancel' }, { text: 'సరే' }]), 'confirm')
assert.ok(toneIsDanger('delete') && !toneIsDanger('block'))
assert.equal(dismissIndex([{ text: 'Cancel', style: 'cancel' }, { text: 'Go' }], false), 0)
assert.equal(dismissIndex([{ text: 'OK' }], false), 0)
assert.equal(dismissIndex([{ text: 'A' }, { text: 'B' }], false), null)
assert.equal(dismissIndex([{ text: 'A' }, { text: 'B' }], true), 'plain')
assert.deepEqual(orderButtons([{ text: 'Block', style: 'destructive' as const }, { text: 'Cancel', style: 'cancel' as const }], 'block').map((b) => b.text), ['Cancel', 'Block'])
assert.deepEqual(orderButtons([{ text: 'Cancel', style: 'cancel' as const }, { text: 'Retry' }], 'error').map((b) => b.text), ['Retry', 'Cancel'])
const host = src('src/ui/ExiDialog.tsx')
assert.ok(host.includes('Alert.alert = ((title: string') && src('src/app/_layout.tsx').includes('<ExiDialogHost />'))
assert.ok(src('src/app/contact/[id].tsx').includes("blocked ? undefined : tr('chat.blockHint')"))
ok('TC46/47 ExiWave popup design for every popup')

// TC48: Select all in the call selection bar (toggles).
const calls = src('src/app/(tabs)/calls.tsx')
assert.ok(calls.includes('onPress={() => setSel(allOn ? [] : all)}') && calls.includes('accessibilityRole="checkbox"'))
ok('TC48 Select all in Calls')
// Owner's Circle UI: search + filter (All / Owned by me / Joined) on the Circle list.
const cl = [{ name: 'Evolve X Innovations', myRole: 'OWNER' }, { name: 'Technology Circle', myRole: 'MEMBER', description: 'code' }, { name: 'Let’s Rock', myRole: 'OWNER' }]
assert.deepEqual(filterCircles(cl, '', 'owned').map((c) => c.name), ['Evolve X Innovations', 'Let’s Rock'])
assert.deepEqual(filterCircles(cl, '', 'joined').map((c) => c.name), ['Technology Circle'])
assert.deepEqual(filterCircles(cl, 'CODE', 'all').map((c) => c.name), ['Technology Circle'])
ok('Circle list search + filter')
// 18 Dec (owner): calls outside ExiWave — name on the call, ringing after opening it, video clarity.
{
  const kt = src('modules/exi-calls/android/src/main/java/com/evolvex/exiwave/calls/CallPush.kt')
  assert.ok(kt.includes('AppVisibility.visible &&') && kt.includes('f["callerName"].orEmpty()'))
  assert.ok(src('modules/exi-calls/android/src/main/java/com/evolvex/exiwave/calls/ExiCallsPackage.kt').includes('object AppVisibility'))
  const push = src('src/core/push/push.ts')
  const tap = push.slice(push.indexOf("case 'call.incoming':"))
  assert.ok(tap.indexOf('void dismissCallNotifications(data.callId)') < tap.indexOf('presentIncoming('), 'clear the notification before ringing')
  assert.ok(tap.includes('.callAudio.ensureRinging()'))
  const lk = src('src/core/calls/livekitSession.ts')
  assert.ok(lk.includes('adaptiveStream: false') && lk.includes('pub.setVideoQuality('))
  assert.equal(videoQualityFor(1, false), 'high'); assert.equal(videoQualityFor(3, false), 'medium'); assert.equal(videoQualityFor(3, true), 'high')
  assert.equal(p2pMediaAttempts('VIDEO')[0].video, P2P_HD_VIDEO)
  ok('calls outside ExiWave: name, ringtone, video quality')
}
// 18 Dec (owner): an ExiWave call opens the app's call screen by itself, like WhatsApp.
{
  const svc = src('modules/exi-calls/android/src/main/java/com/evolvex/exiwave/calls/IncomingCallService.kt')
  assert.ok(svc.includes('openCallScreen(intent.getStringExtra(EXTRA_URL).orEmpty())') && svc.includes('Settings.canDrawOverlays(this)') && svc.includes('km.isKeyguardLocked'))
  const pkg = src('modules/exi-calls/android/src/main/java/com/evolvex/exiwave/calls/ExiCallsPackage.kt')
  assert.ok(pkg.includes('a.setShowWhenLocked(on); a.setTurnScreenOn(on)') && pkg.includes('contains("call-action")'))
  assert.ok(src('modules/exi-calls/android/src/main/AndroidManifest.xml').includes('android.permission.SYSTEM_ALERT_WINDOW') && src('app.config.ts').includes("'android.permission.SYSTEM_ALERT_WINDOW'"))
  assert.ok(src('src/features/calls/fullScreenRing.ts').includes('ExiCalls.setCallOverLock(lockOn)'))
  assert.ok(callShowsOverLock('incoming') && callShowsOverLock('active') && !callShowsOverLock('idle') && !callShowsOverLock('ended'))
  assert.ok(src('src/app/call-action.tsx').includes('callAudio.ensureRinging()'))
  assert.ok(src('src/features/notifications/NotifParts.tsx').includes("c30('c30.dx.overApps')"))
  ok('calls open on screen like WhatsApp')
}
// 18 Dec (owner): no Carrom in Games.
assert.ok(!src('src/app/(tabs)/games.tsx').includes('game="CARROM"'))
ok('Carrom removed from Games')
// 18 Dec (owner): no "Unknown caller" while joining a group call; the group-call banner follows the call;
// emojis aren't clipped (Txt line height follows a custom font size).
{
  const store = src('src/core/calls/callStore.ts')
  assert.ok(store.includes("group: { callId, groupId, starterId: '', participants: [] } })") && store.includes("group: { callId: '', groupId, starterId: '', participants: [] } })"))
  assert.ok((store.match(/refreshGroupCallBanner\(/g) ?? []).length >= 4)
  assert.ok(src('src/features/calls/callerIdentity.ts').includes("if (!userId) return { title: cx('cx.exiCall')"))
  assert.ok(src('src/ui/components.tsx').includes('ownSize && !own?.lineHeight ? ownSize : fontSize')) // 22 Dec: scaled by Settings → Font size
  assert.ok(src('src/app/chat/[id].tsx').includes("<Txt style={{ fontSize: 26, lineHeight: 34, textAlign: 'center' }}>{e}</Txt>"))
  ok('group call name/banner, emoji line height')
}
// 18 Dec (owner): Copy and Edit on my Exi prompts (Copy on Exi's answers too).
{
  const b = src('src/features/exi/ui/TurnBubble.tsx'); const e = src('src/app/(tabs)/exi.tsx')
  assert.ok(b.includes("icon: 'copy-outline' as const, label: labels.copy") && b.includes("icon: 'create-outline' as const, label: labels.edit"))
  assert.ok(e.includes('Clipboard.setStringAsync(s)') && e.includes('setText(s); setTimeout(() => inputRef.current?.focus(), 50)') && src('src/features/exi/ui/InputBar.tsx').includes('<TextInput ref={inputRef}'))
  ok('Exi prompts: Copy and Edit')
}
// 18 Dec (owner): reinstall without a backup — old groups and calls aren't listed (restoring brings them back).
{
  assert.equal(installEpochFrom(0, 5000), 5000); assert.equal(installEpochFrom(12, 5000), 0)
  const epoch = Date.parse('2026-12-18T06:00:00Z')
  assert.ok(hiddenBeforeInstall('2026-12-15T10:00:00Z', epoch))
  assert.ok(!hiddenBeforeInstall('2026-12-18T06:30:00Z', epoch))
  assert.ok(!hiddenBeforeInstall('2026-12-15T10:00:00Z', 0), 'update of an existing install: hide nothing')
  assert.ok(!hiddenBeforeInstall(null, epoch))
  assert.ok(src('src/modules/calls.ts').includes('sinceInstall(p.items, (c) => c.createdAt)'))
  assert.ok(src('src/app/(tabs)/index.tsx').includes('!hiddenBeforeInstall(g.createdAt, installEpoch())'))
  assert.ok(src('src/app/_layout.tsx').includes('initInstallEpoch().finally(') && src('src/app/restore.tsx').includes('await forgetInstallEpoch()'))
  ok('fresh install without a backup starts clean')
}
// 18 Dec (owner): the sign-in screen preselected 🇺🇸 +1 in India (phone language "English (United States)").
assert.equal(pickCountryIso({ sim: 'in', timeZone: 'Asia/Kolkata', localeRegion: 'US' }), 'IN')
assert.equal(pickCountryIso({ sim: '', timeZone: 'Asia/Calcutta', localeRegion: 'US' }), 'IN')
assert.equal(pickCountryIso({ sim: null, timeZone: 'America/New_York', localeRegion: 'US' }), 'US')
assert.equal(pickCountryIso({ sim: 'AE', timeZone: 'Asia/Kolkata', localeRegion: 'US' }), 'AE')
assert.equal(pickCountryIso({}), 'IN')
ok('sign-in country: SIM, then time zone, then language region')
console.log(`tester-1217c: ${n} groups passed`)
