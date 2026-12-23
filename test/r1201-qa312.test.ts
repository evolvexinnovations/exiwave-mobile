import './setup'
import assert from 'node:assert'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { wallpaperWrite, effectiveWallpaper, ownWallpaperCount, wallpaperPhotoProblem } from '../src/features/wallpaper/wallpaperFrame'
import { galleryAccess } from '../src/features/status/statusMediaRules'
import { callAlert, nativeRingJson, DEFAULT_RING, GLOBAL_TONES } from '../src/features/contacts/contactNotifyModel'
import { planPhoneWrite } from '../src/features/contacts/phoneSyncModel'
import { numberResult, isSelfNumber, type SelfCheck } from '../src/features/chat/searchModel'
import { toE164 } from '../src/shared/phone'
import { rsetStrings } from '../src/core/i18n/extra/r1116Settings'
import { rConStrings } from '../src/core/i18n/extra/r1123Contacts'
import { chat1130Strings } from '../src/core/i18n/extra/chat1130'

let n = 0
const ok = (name: string) => { n++; console.log('  ✓ ' + name) }
const ROOT = new URL('..', import.meta.url).pathname
const read = (p: string) => readFileSync(join(ROOT, p), 'utf8')

// ── TC-312: wallpaper scope and precedence ─────────────────────────────────────────────────────
const P = { kind: 'photo', uri: 'file:///w.jpg' }
assert.deepStrictEqual(wallpaperWrite(P, 'chat', 'direct:B'), { setChat: { key: 'direct:B', wallpaper: P } }, 'This chat only: just B')
assert.deepStrictEqual(wallpaperWrite(P, 'all', 'direct:B'), { setDefault: P, clearChat: 'direct:B' }, 'All chats: default, B follows it')
assert.deepStrictEqual(wallpaperWrite(P, 'everywhere', 'direct:B'), { setDefault: P, clearAllChats: true }, 'All chats + replace own wallpapers')
assert.deepStrictEqual(wallpaperWrite(P, 'all', null), { setDefault: P }, 'from Settings: the default')
assert.deepStrictEqual(wallpaperWrite({ kind: 'none' }, 'all', null), { setDefault: null })
const per = { 'direct:B': 'b', 'direct:C': 'c' }
assert.strictEqual(effectiveWallpaper('direct:B', per, 'g', 'builtin'), 'b', 'own wallpaper is an explicit override')
assert.strictEqual(effectiveWallpaper('direct:D', per, 'g', 'builtin'), 'g', 'others follow the default')
assert.strictEqual(effectiveWallpaper('direct:D', per, null, 'builtin'), 'builtin')
assert.strictEqual(ownWallpaperCount(per, 'direct:B'), 1)
assert.strictEqual(ownWallpaperCount({}, null), 0)
ok('TC-312 scopes: this chat / all chats / all + replace; precedence own > default > built-in')

assert.strictEqual(galleryAccess({ granted: false, accessPrivileges: 'limited', canAskAgain: false }), 'limited', 'Android 14 "selected photos" is access, not refusal')
assert.strictEqual(galleryAccess({ granted: true, accessPrivileges: 'all' }), 'all')
assert.strictEqual(galleryAccess({ granted: false, canAskAgain: false }), 'blocked')
assert.strictEqual(wallpaperPhotoProblem(new Error('ENOENT: no such file')), 'gone')
assert.strictEqual(wallpaperPhotoProblem(new Error('java.lang.SecurityException: Permission Denial')), 'gone')
assert.strictEqual(wallpaperPhotoProblem(new Error('Could not decode image')), 'format')
assert.strictEqual(wallpaperPhotoProblem(new Error('ENOSPC: no space left on device')), 'storage')
assert.strictEqual(wallpaperPhotoProblem('weird'), 'unknown')
{
  const g = read('src/features/wallpaper/InAppGallery.tsx')
  assert.ok(g.includes('galleryAccess(p)'), 'limited access counts')
  assert.ok(g.includes("AppState.addEventListener('change'"), 'access re-read on return from Settings')
  assert.ok(g.includes('launchImageLibraryAsync'), 'Android photo picker (no permission) always offered')
  assert.ok(g.includes('presentPermissionsPickerAsync'), '"Allow more photos" for limited access')
  assert.ok(!/if \(p\.granted\) \{ setPerm\('granted'\)/.test(g), 'the old granted-only check is gone')
  const e = read('src/features/wallpaper/WallpaperEditor.tsx')
  assert.ok(e.includes('<SetChatWallpaper') && e.includes('setAsking(draft)'), 'Set wallpaper asks the scope inside the preview first')
  const w = read('src/app/wallpaper.tsx')
  assert.ok(w.includes('askScope={convKey ?'), 'asked only when opened from a chat')
  assert.ok(w.includes("rs('rset.wp.doneChat'") && w.includes('ToastAndroid.show'), 'confirmation after applying')
  assert.ok(w.includes('wallpaperPhotoProblem(e)'), 'meaningful photo errors')
}
ok('TC-312 permission: limited access, re-check, photo picker; errors by cause; confirmation')

// ── TC-319: shared contact Save ────────────────────────────────────────────────────────────────
{
  const sync = read('src/features/contacts/phoneSync.ts')
  assert.ok((sync.match(/withSystemDialog\(\(\) => Contacts\.requestPermissionsAsync\(\)\)/g) ?? []).length >= 2, 'permission dialogs are ExiWave\'s own: no app-lock prompt over them')
  assert.ok(sync.includes("if (input.existing === 'keep') return 'unchanged'"), 'keep the existing phone entry when asked')
  const rich = read('src/features/chat/RichAttachments.tsx')
  assert.ok(!rich.includes('presentFormAsync'), 'never leaves ExiWave for the phone\'s contact form')
  assert.ok(rich.includes("pathname: '/contact/save'"), 'Save opens the in-app screen')
  const save = read('src/app/contact/save.tsx')
  assert.ok(save.includes('phoneDuplicate(e164, name)') && save.includes("rc('rcon.dup.rename')"), 'duplicates asked about, never overwritten silently')
  assert.ok(save.includes("rc('rcon.add.email')") && save.includes("rc('rcon.add.org')"), 'email and company shown for review')
  const lock = read('src/core/chatLock.ts')
  assert.ok(lock.includes('if (promptInFlight) return promptInFlight'), 'one biometric prompt at a time')
  assert.ok(lock.includes('await untilActive()'), 'prompt only when ExiWave is in front (no lifecycle crash)')
}
assert.deepStrictEqual(planPhoneWrite([{ id: '1', name: 'Ravi K', numbers: ['098765 43210'] }], 'Ravi Kumar', '+919876543210', (x) => toE164(x, '91')), { action: 'update', id: '1', from: 'Ravi K' })
assert.deepStrictEqual(planPhoneWrite([{ id: '1', name: 'Ravi Kumar', numbers: ['+91 98765 43210'] }], 'Ravi Kumar', '+919876543210', (x) => toE164(x, '91')), { action: 'none', id: '1' })
assert.strictEqual(rConStrings.en['rcon.out.titleOk'], 'Contact saved successfully.')
ok('TC-319 no system form, marked dialogs, single prompt, duplicates asked, success text')

// ── TC-322: ringtone ──────────────────────────────────────────────────────────────────────────
assert.deepStrictEqual(DEFAULT_RING, { tone: 'exiwave', vibrate: true })
assert.deepStrictEqual([...GLOBAL_TONES], ['exiwave', 'phone', 'silent'])
assert.deepStrictEqual(callAlert(null), { ring: 'bundled', vibrate: true }, 'default: ExiWave tone')
assert.deepStrictEqual(callAlert(null, { tone: 'phone', vibrate: false }), { ring: 'default', vibrate: false })
assert.deepStrictEqual(callAlert(null, { tone: 'silent', vibrate: true }), { ring: 'none', vibrate: true })
assert.deepStrictEqual(callAlert({ tone: 'default', ringtone: 'exiwave', vibrate: 'off' }, { tone: 'phone', vibrate: true }), { ring: 'bundled', vibrate: false }, "a contact's own choice wins")
{
  const j = JSON.parse(nativeRingJson({ tone: 'phone', vibrate: true }, { 'direct:u1': { tone: 'default', ringtone: 'silent', vibrate: 'default' }, 'direct:u2': { tone: 'default', ringtone: 'default', vibrate: 'default' }, 'group:g': { tone: 'personal', ringtone: 'default', vibrate: 'default' } }))
  assert.deepStrictEqual(j, { default: { ring: 'default', vibrate: true }, callers: { u1: { ring: 'none', vibrate: true } } })
}
{
  // The new tone: ExiWave's own, synthesized (scripts/make-ringtone.py) — mono 44.1 kHz, 4 s loop, peak -6 dBFS.
  const b = readFileSync(join(ROOT, 'assets/sounds/ringtone.wav'))
  assert.strictEqual(b.toString('ascii', 0, 4), 'RIFF')
  const channels = b.readUInt16LE(22), rate = b.readUInt32LE(24), bits = b.readUInt16LE(34)
  assert.deepStrictEqual([channels, rate, bits], [1, 44100, 16])
  const dataAt = b.indexOf(Buffer.from('data')) + 8
  // The data chunk's own size (5 Dec: files can carry a metadata chunk after the sound, e.g. C2PA).
  const dataLen = b.readUInt32LE(dataAt - 4)
  const samples = dataLen / 2
  assert.ok(Math.abs(samples / rate - 4) < 0.01, 'a 4 s loop')
  let peak = 0
  for (let i = dataAt; i + 1 < dataAt + dataLen; i += 2) peak = Math.max(peak, Math.abs(b.readInt16LE(i)))
  const dbfs = 20 * Math.log10(peak / 32767)
  assert.ok(dbfs < -5.5 && dbfs > -7, `comfortable level, no clipping (${dbfs.toFixed(2)} dBFS)`)
}
{
  const svc = read('modules/exi-calls/android/src/main/java/com/evolvex/exiwave/calls/IncomingCallService.kt')
  assert.ok(svc.includes('FOREGROUND_SERVICE_TYPE_PHONE_CALL'))
  assert.ok(svc.includes('if (current == callId) return true'), 'one ring per call')
  const man = read('modules/exi-calls/android/src/main/AndroidManifest.xml')
  assert.ok(man.includes('IncomingCallService') && man.includes('FOREGROUND_SERVICE_PHONE_CALL') && man.includes('MANAGE_OWN_CALLS'))
  const push = read('modules/exi-calls/android/src/main/java/com/evolvex/exiwave/calls/CallPush.kt')
  assert.ok(push.includes('IncomingCallService.start(ctx, callId') && push.includes('ringFor(ctx, from)'), 'background calls ring through the service, with the chosen tone')
  assert.ok(push.includes('IncomingCallService.stop(ctx'), 'cancel stops it at once')
  const ringer = read('modules/exi-calls/android/src/main/java/com/evolvex/exiwave/calls/Ringer.kt')
  assert.ok(ringer.includes('dndSilences(ctx)') && ringer.includes('AUDIOFOCUS_GAIN_TRANSIENT') && ringer.includes('abandonAudioFocusRequest'), 'DND and audio focus')
  const store = read('src/core/calls/callStore.ts')
  const i = store.indexOf('function ringIncoming(')
  const body = store.slice(i, store.indexOf('\n}\n', i))
  assert.ok(body.indexOf('void dismissCallNotifications(callId)\n  callAudio.setRingProfile') > 0, 'native ring stopped before the app rings: never two ringtones')
  assert.ok(read('src/core/push/push.ts').includes("ExiCalls.cancelIncomingCall(callId ?? '')"))
  // 2 Dec: the ringtone card lives on Settings → Notifications → Notification tone (parts in NotifParts.tsx).
  assert.ok(read('src/app/settings/notification-tone.tsx').includes('<RingtoneCard />') && read('src/features/notifications/NotifParts.tsx').includes('callAudio.previewRingtone(true, callAlert(null'), 'choice + preview in Settings')
}
ok('TC-322 tone choice, native prefs, new tone file, ringing service, DND/focus, no double ring')

// ── TC-324: own number in search ───────────────────────────────────────────────────────────────
const variants = ['+91 98765 43210', '098765-43210', '(+91) 98765 43210', '9876543210', '0091 98765 43210']
const norm = variants.map((v) => toE164(v, '91'))
assert.ok(norm.every((x) => x === '+919876543210'), `formats → one identity: ${norm.join(', ')}`)
const chk: SelfCheck = { myId: 'me-id', myE164: '+919876543210', serverSelf: new Set() }
const names = { me: 'Me' }
assert.deepStrictEqual(numberResult('+919876543210', chk, null, { ...names, phoneBook: 'Me' }), { kind: 'on', userId: 'me-id', name: 'Me', phone: '+919876543210', isContact: true, self: true }, 'own number (profile) → Me, no Invite')
const serverOnly: SelfCheck = { myId: 'me-id', myE164: null, serverSelf: new Set(['+919876543210']) }
assert.strictEqual(numberResult('+919876543210', serverOnly, null, names)?.kind, 'on', 'profile not loaded: the server still says it is you')
assert.strictEqual((numberResult('+919876543210', serverOnly, null, names) as { self?: boolean }).self, true)
assert.strictEqual(numberResult('+919876543210', serverOnly, undefined, names)?.kind, 'on', 'own number even offline once known')
assert.deepStrictEqual(numberResult('+919999900000', chk, { userId: 'u2', displayName: 'Bala Profile', alreadyContact: true }, { ...names, alias: 'Bala (saved)', phoneBook: 'Bala PB' }),
  { kind: 'on', userId: 'u2', name: 'Bala (saved)', phone: '+919999900000', isContact: true }, 'saved name first')
assert.strictEqual((numberResult('+919999900000', chk, { userId: 'u2', displayName: 'Bala Profile', alreadyContact: false }, names) as { name: string }).name, 'Bala Profile', 'else the ExiWave name')
assert.deepStrictEqual(numberResult('+919111100000', chk, null, { ...names, phoneBook: 'Shop' }), { kind: 'invite', name: 'Shop', phone: '+919111100000' }, 'unregistered → Invite')
assert.strictEqual(numberResult('+919111100000', chk, undefined, names), null, 'lookup failed → no Invite guess')
assert.strictEqual(isSelfNumber('+919876543210', { myId: null, myE164: '+919876543210', serverSelf: new Set() }), false, 'signed out: never "you"')
{
  const s = read('src/features/chat/search.ts')
  assert.ok(s.includes('discoverFull(') && s.includes('selfNumbers.add(e)'), 'server self flag used')
  assert.ok(s.includes('isSelfNumber(p.e164, chk)'), 'phone-book "Me" entry is you, not an invitation')
}
ok('TC-324 formats normalise; own number → Me (server or profile); others Message; unregistered Invite')

// ── translations ──────────────────────────────────────────────────────────────────────────────
for (const lang of ['te', 'ta', 'hi'] as const) {
  for (const k of Object.keys(rsetStrings.en).filter((x) => /^rset\.wp\.(everywhere|done|pickSystem|limited|manage|noPermNeeded|err)/.test(x))) assert.ok((rsetStrings[lang] as Record<string, string>)[k], `${lang} ${k}`)
  for (const k of Object.keys(rConStrings.en).filter((x) => /^rcon\.(dup|self|add\.email|add\.org)/.test(x))) assert.ok((rConStrings[lang] as Record<string, string>)[k], `${lang} ${k}`)
  for (const k of Object.keys(chat1130Strings.en).filter((x) => x.startsWith('c30.rt.'))) assert.ok((chat1130Strings[lang] as Record<string, string>)[k], `${lang} ${k}`)
}
ok('new strings in en/te/ta/hi')

console.log(`r1201-qa312: ${n} groups passed`)
