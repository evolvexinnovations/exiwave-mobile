import './setup'
import assert from 'node:assert'
import fs from 'node:fs'
import path from 'node:path'
import { newestBackupAt } from '../src/features/backup/restoreOffer'
import { groupMissed } from '../src/features/calls/callHistory'
import { forwardTraceRequest } from '../src/features/chat/forwardTraceModel'
import { loginLocationKey, roundCoord, validFix, placeLine } from '../src/features/devices/loginLocationModel'
import { secStrings } from '../src/core/i18n/extra/security1203'

let n = 0
const ok = (s: string) => { n++; console.log('  ✓ ' + s) }
const read = (p: string) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8')

// 1. Backup: after a reinstall the cloud backup counts ("No cloud backup yet" was shown above "ExiWave cloud: 817 B").
assert.equal(newestBackupAt(null, '2026-11-30T10:00:00Z'), '2026-11-30T10:00:00Z')
assert.equal(newestBackupAt('2026-12-01T10:00:00Z', '2026-11-30T10:00:00Z'), '2026-12-01T10:00:00Z')
assert.equal(newestBackupAt('2026-11-01T10:00:00Z', '2026-11-30T10:00:00Z'), '2026-11-30T10:00:00Z')
assert.equal(newestBackupAt(null, null), null)
assert.ok(read('src/app/settings/backup.tsx').includes("lastBackup ? `${tr('backup.last')} ${shortDate(lastBackup)}`"))
ok('backup title uses the newer of this phone’s record and the cloud backup')

// 3. Grouped missed calls keep every call; Call info lists them.
const me = 'me'
const c = (id: string, from: string) => ({ id, callerId: from, calleeId: me, media: 'AUDIO' as const, createdAt: `2026-10-27T20:2${id}:00Z` })
const g = groupMissed([c('1', 'a'), c('2', 'a'), c('3', 'b')], me)
assert.deepEqual(g.map((x) => x.ids), [['1', '2'], ['3']])
assert.ok(read('src/app/(tabs)/calls.tsx').includes("ids: ids.join(',')") && read('src/app/call/details.tsx').includes("rc('rcall.allCalls')"))
ok('"Missed voice call (2)" → Call info shows both calls with their times')

// 4. Editor tools share the width (no hidden "Filter").
const ed = read('src/features/editor/MediaEditor.tsx')
// 11 Dec: the tool circles are sized to the screen width (no scrolling row), so none is cut off.
assert.ok(ed.includes('const size = simple ? 48 : Math.max(36, Math.min(52, Math.floor((room - GAP * (shown.length + extras - 1)) / (shown.length + extras))))') && !ed.includes('<ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ flexDirection: \'row\', alignItems: \'center\', gap: 10'))
ok('photo editor: every tool visible, none cut off at the edge')

// 5. Offline strip pushes screens down instead of covering the header.
assert.ok(read('src/ui/OfflineBanner.tsx').includes('useStripInset.setState({ inset: slim ? STRIP_HEIGHT : 0 })'))
assert.ok(read('src/ui/components.tsx').includes("const below = strip && edges.includes('top') ? { paddingTop: strip } : null"))
ok('"No internet connection" strip no longer covers the chat name / back button')

// 6. Unsaved person with a hidden number: "~ Name".
const names = read('src/features/chat/names.ts')
assert.ok(names.includes("return unsavedNameLabel(q.data?.displayName) ?? tr('common.exiUser')"))
ok('unsaved person with hidden number shows "~ Name" (ExiWave user only when nothing is known)')

// ---- Security records (3 Dec)
const ORIGIN = '1b9d6bcd-bbfd-4b2d-9b5d-ab8dfbbd4bed'
const got = { id: 'cm-77', fromMe: false, senderId: 'user-a', body: {} }
assert.deepEqual(forwardTraceRequest(got, 'me', { kind: 'direct', id: 'user-c' }, 'fw-1', 1),
  { clientMessageId: 'fw-1', toUserId: 'user-c', originUserId: 'user-a', sourceMessageId: 'cm-77', hops: 1 }, 'first forward: who sent it to me')
assert.deepEqual(forwardTraceRequest({ ...got, fromMe: true }, 'me', { kind: 'group', id: 'g1' }, 'fw-2', 1),
  { clientMessageId: 'fw-2', toGroupId: 'g1', originUserId: 'me', sourceMessageId: 'cm-77', hops: 1 }, 'forwarding my own message: I am the origin')
assert.deepEqual(forwardTraceRequest({ ...got, body: { forwarded: true, forwardScore: 4, forwardOrigin: ORIGIN } }, 'me', { kind: 'direct', id: 'user-d' }, 'fw-3', 5),
  { clientMessageId: 'fw-3', toUserId: 'user-d', originId: ORIGIN, hops: 5 }, 'later forwards keep the origin id')
assert.equal(forwardTraceRequest({ ...got, body: { forwardOrigin: 'not-a-uuid' } }, 'me', { kind: 'direct', id: 'x' }, 'f', 2)?.originUserId, 'user-a', 'a bad origin id is ignored')
assert.equal(forwardTraceRequest(got, '', { kind: 'direct', id: 'x' }, 'f', 1), null)
const chat = read('src/app/chat/[id].tsx')
assert.ok(chat.includes('const forwardOrigin = await traceForward(msg, myId, target, hops)') && chat.includes('...(forwardOrigin ? { forwardOrigin } : {})'))
assert.ok(read('src/features/chat/messageStore.ts').includes('{ forwardOrigin: o.forwardOrigin }'))
assert.ok(read('src/features/chat/forwardTrace.ts').includes("apiPost<{ originId: string }>('/forwards', fp ? { ...req, ...fp } : req)") && read('src/features/chat/forwardTrace.ts').includes('return null'))
ok('forwards: origin recorded on the server (admins only), origin id travels inside the encrypted message; failures never block sending')

assert.notEqual(loginLocationKey('d1'), loginLocationKey('d2'))
assert.equal(roundCoord(17.385044), 17.385)
assert.ok(validFix(17.38, 78.48) && !validFix(95, 0) && !validFix(NaN, 1) && !validFix('1', 2))
assert.equal(placeLine({ city: 'Hyderabad', region: 'Telangana', country: 'IN', ip: '49.207.1.2' }), 'Hyderabad, Telangana, IN · 49.207.1.2')
assert.equal(placeLine({ city: null, region: null, country: null, ip: '10.0.0.1' }), '10.0.0.1')
const loc = read('src/features/devices/loginLocation.ts')
assert.ok(loc.indexOf("secNow('sec.loc.body')") < loc.indexOf('requestForegroundPermissionsAsync'), 'explained before Android asks')
assert.ok(loc.includes('if (!yes) return') && !loc.includes('watchPositionAsync') && !loc.includes('Background'), 'one fix, only after consent, never in the background')
assert.ok(read('src/core/AppServices.tsx').includes('void askLoginLocationOnce(keysDeviceId)'))
ok('sign-in location: explained first, asked once per sign-in, one position only, never tracked')

const ss = read('src/features/settings/SettingsSections.tsx')
assert.ok(ss.includes("router.push('/settings/login-activity' as never)") && ss.includes("router.push('/settings/address' as never)"))
assert.ok(fs.existsSync(path.join(__dirname, '..', 'src/app/settings/login-activity.tsx')) && fs.existsSync(path.join(__dirname, '..', 'src/app/settings/address.tsx')))
for (const lang of ['te', 'ta', 'hi'] as const) for (const k of Object.keys(secStrings.en)) assert.ok((secStrings[lang] as Record<string, string>)[k]?.trim(), `${lang} ${k}`)
ok('Settings → Account: Login activity and Address (private); all strings in 4 languages')

console.log(`fixes-1203: ${n} passed`)
