import './setup'
import assert from 'node:assert'
import fs from 'node:fs'
import path from 'node:path'
import { nextSongStart } from '../src/features/editor/editModel'
import { community1130Strings } from '../src/core/i18n/extra/community1130'
import { secStrings } from '../src/core/i18n/extra/security1203'
import { home1202Strings } from '../src/core/i18n/extra/home1202'
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { keepPhotoPermissions } = require('../plugins/withPhotoPermission.js') as { keepPhotoPermissions: (m: Manifest) => Manifest }

type Perm = { $: Record<string, string> }
type Manifest = { manifest: { $?: Record<string, string>; 'uses-permission'?: Perm[] } }

// Phone test of build 484394, 3 Dec afternoon (iQOO I2301, Android 15). Each block is something seen on the phone.
let n = 0
const ok = (s: string) => { n++; console.log('  ✓ ' + s) }
const read = (p: string) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8')

// 1. Photos permission on Android 14+: a library declared READ_MEDIA_IMAGES with maxSdkVersion=33, so "Allow all"
//    granted videos only (phone log: grant results READ_MEDIA_VIDEO + VISUAL_USER_SELECTED, no IMAGES).
{
  const IMG = 'android.permission.READ_MEDIA_IMAGES'
  const VID = 'android.permission.READ_MEDIA_VIDEO'
  const m: Manifest = { manifest: { $: { 'xmlns:android': 'http://schemas.android.com/apk/res/android' }, 'uses-permission': [
    { $: { 'android:name': 'android.permission.CAMERA' } },
    { $: { 'android:name': IMG, 'android:maxSdkVersion': '33' } },
    { $: { 'android:name': IMG } }
  ] } }
  const out = keepPhotoPermissions(m).manifest
  assert.equal(out.$!['xmlns:tools'], 'http://schemas.android.com/tools')
  const imgs = out['uses-permission']!.filter((p) => p.$['android:name'] === IMG)
  assert.equal(imgs.length, 1, 'one READ_MEDIA_IMAGES')
  assert.equal(imgs[0]!.$['android:maxSdkVersion'], undefined)
  assert.equal(imgs[0]!.$['tools:remove'], 'android:maxSdkVersion,android:minSdkVersion', 'library limits removed at merge time')
  const vids = out['uses-permission']!.filter((p) => p.$['android:name'] === VID)
  assert.equal(vids.length, 1, 'READ_MEDIA_VIDEO added when missing')
  assert.ok(out['uses-permission']!.some((p) => p.$['android:name'] === 'android.permission.CAMERA'), 'other permissions untouched')
  // Running prebuild twice changes nothing more.
  const again = keepPhotoPermissions(JSON.parse(JSON.stringify({ manifest: out })) as Manifest).manifest
  assert.deepEqual(again, out)
  assert.ok(read('app.config.ts').includes("'./plugins/withPhotoPermission.js'"))
  ok('photos permission kept for Android 14+ (library maxSdkVersion=33 removed), idempotent, registered')
}

// 2. Message search: matching messages were drawn in the normal list, which is never shown while searching.
{
  const home = read('src/app/(tabs)/index.tsx')
  assert.ok(home.includes('messages={messageSection}'), 'the search screen gets the messages')
  const sr = home.slice(home.indexOf('function SearchResults('))
  assert.ok(sr.includes('ListFooterComponent={messages ? <>{messages}</> : null}'), 'and shows them')
  assert.ok(!home.includes('ListFooterComponent={messageHits.length ? ('), 'no longer in the (hidden) normal list')
  assert.ok(sr.includes('const nothing = !chats.length && !businesses.length && !people.length && !resolving && !messages'))
  assert.ok(sr.includes("title={home1202Now('h12.noResults')}"), '"No results" instead of a blank screen')
  for (const l of ['en', 'te', 'ta', 'hi'] as const) assert.ok(home1202Strings[l]['h12.noResults'].length > 1)
  ok('search shows matching messages, and "No results" when nothing matches')
}

// 3. Exi: Send showed on an empty field after a reply (the button was off screen while the field was cleared).
{
  const bar = read('src/features/exi/ui/InputBar.tsx')
  assert.ok(bar.includes('if (!running) { morph.setValue(hasText ? 1 : 0); pop.setValue(1) }'))
  ok('Exi: mic/send button back in the right state after the running button')
}

// 4. Two routes declared that don't exist (warning logged on every render).
{
  const root = read('src/app/_layout.tsx')
  assert.ok(!root.includes('name="call/[id]"') && !root.includes('name="call/incoming"'))
  ok('root layout declares only screens that exist')
}

// 5. Song on a photo: start past the end of a short clip; Pause shown after the clip ended; +5s wrapped.
{
  assert.equal(nextSongStart(0, 5000, 600), 0, 'a 0.6 s clip stays at 0:00')
  assert.equal(nextSongStart(0, 5000, 180_000), 5000)
  assert.equal(nextSongStart(175_000, 5000, 180_000), 179_000, 'never past the last second')
  assert.equal(nextSongStart(3000, -5000, 180_000), 0)
  assert.equal(nextSongStart(10_000, 5000, null), 15_000, 'length unknown yet: as before')
  assert.equal(nextSongStart(10_000, 5000, Number.NaN), 15_000)
  assert.equal(nextSongStart(10_000, 5000, -1), 15_000, 'a nonsense length is ignored')
  assert.equal(nextSongStart(10_000, 5000, Number.POSITIVE_INFINITY), 15_000)
  const ed = read('src/features/editor/MediaEditor.tsx')
  assert.ok(ed.includes('const startMs = nextSongStart(m.startMs, d, songMs())'))
  assert.ok(ed.includes('nextSongStart(m.startMs, 5000, songMs())') && ed.includes('nextSongStart(m.startMs, -5000, songMs())'), 'video music too')
  assert.ok(ed.includes('(!music.playing && Date.now() - photoSongAt.current > 900)'), 'Play again once the song ends')
  assert.ok(ed.includes('<Txt size="xs" weight="700" color="#fff">{formatMs(doc.music.startMs)}</Txt>'), 'time only, so +5s stays on the line')
  ok('photo song: start limited to the song, button resets at the end, one-line strip')
}

// 6. Circle pages still said "community"; Hindi follows सर्कल (masculine).
{
  for (const lang of ['en', 'te', 'ta', 'hi'] as const) {
    for (const [k, v] of Object.entries(community1130Strings[lang])) {
      assert.ok(!/communit|కమ్యూనిటీ|சமூக|कम्युनिटी|समुदाय/i.test(v), `${lang} ${k}: ${v}`)
    }
  }
  assert.equal(community1130Strings.en['cm.create'], 'Create circle')
  assert.equal(community1130Strings.en['cm.noGroupsAdmin'], 'Create the first group for this circle.')
  assert.equal(community1130Strings.en['cm.leave'], 'Leave circle')
  assert.equal(community1130Strings.hi['cm.new'], 'नया सर्कल')
  assert.equal(community1130Strings.hi['cm.mine'], 'आपके सर्कल')
  for (const f of ['wave8', 'communityx', 'r1123Contacts', 'ui']) {
    const src = read(`src/core/i18n/extra/${f}.ts`)
    const values = [...src.matchAll(/'[\w.]+'\s*:\s*'((?:\\.|[^'])*)'/g)].map((x) => x[1]!)
    assert.ok(!values.some((v) => /\bcommunit|కమ్యూనిటీ|சமூக|कम्युनिटी|समुदाय/i.test(v)), f)
  }
  ok('Circle wording in en/te/ta/hi (no "community" left in what people see)')
}

// 7. Dates: "Oct 28, 2026" on the circle page and "last seen on" used the device's US style.
{
  const page = read('src/app/circle/[id].tsx')
  assert.ok(page.includes('const dateOnly = (iso: string) => shortDate(iso) || iso.slice(0, 10)'))
  // 15 Dec: presenceLine moved to groupPresenceModel (shared with groups); the chat passes currentLocale().
  assert.ok(read('src/features/groups/groupPresenceModel.ts').includes("d.toLocaleDateString(locale, { day: 'numeric', month: 'short' })") && read('src/app/chat/[id].tsx').includes('presenceLineOf(presence.data.online, presence.data.lastSeenAt, px, currentLocale())'))
  ok('dates in the app’s own style')
}

// 8. Login activity: "Check your connection" when the server simply doesn't have the feature yet; no retry.
{
  for (const l of ['en', 'te', 'ta', 'hi'] as const) assert.ok(!/connection|కనెక్షన్|இணைப்பை|कनेक्शन/.test(secStrings[l]['sec.failed']), l)
  assert.ok(read('src/app/settings/login-activity.tsx').includes("actionTitle={tr('common.retry')} onAction={() => { void q.refetch() }}"))
  ok('Login activity: neutral error with Try again')
}

// 9. Small screens.
{
  assert.ok(read('src/features/games/soloUi.tsx').includes("numberOfLines={2}>{qm('qmisc.games.soloSetupSub')}"), 'Play solo subtitle not cut')
  assert.ok(read('src/features/privacy/privacyRows.tsx').includes("value: tr(me.data?.photoVisibility === 'NOBODY' ? 'privacy.photo.nobody'"), 'profile photo row shows its value')
  const chat = read('src/app/chat/[id].tsx')
  assert.ok(chat.includes("accessibilityLabel={rListNow('rlist.starred')}"), 'a starred message is read as "Starred", not "Star"')
  assert.ok((chat.match(/accessibilityLabel=\{label\}/g) ?? []).length === 5, 'every tick has a spoken label')
  ok('Play solo subtitle, profile photo value, Starred and tick labels')
}

console.log(`phone-1203b: ${n} groups passed`)
