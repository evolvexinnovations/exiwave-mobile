import './setup'
import assert from 'node:assert'
import fs from 'node:fs'
import path from 'node:path'
import { galleryQuery, screenshotsAlbum, toggleSelected, galleryCacheKey, RECENT_DAYS, MAX_STATUS_PICK } from '../src/features/status/galleryFilterModel'
import { remindersFor } from '../src/features/reminders/reminderFilter'
import { effectiveMediaVisible } from '../src/features/chat/mediaVisibility'
import { mediaCountOf } from '../src/features/contacts/contactInfoExtras'
import { youtubeCardOf } from '../src/features/chat/youtubeCardModel'
import { r5Strings } from '../src/core/i18n/extra/r1205'

// 5 Dec, late: the owner's mockups — only what wasn't built yet.
let n = 0
const ok = (s: string) => { n++; console.log('  ✓ ' + s) }
const read = (p: string) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8')
const NOW = Date.parse('2026-12-05T12:00:00Z')

// ── Status gallery: Photo = photos, Video = videos; All / Recent / Screenshots / Albums; tick several → Next ──
{
  assert.deepStrictEqual(galleryQuery('image', 'all', NOW, null, null), { mediaType: 'photo' })
  assert.deepStrictEqual(galleryQuery('video', 'all', NOW, null, null), { mediaType: 'video' })
  ok('Photo shows only photos, Video only videos')
  assert.deepStrictEqual(galleryQuery('image', 'recent', NOW, null, null), { mediaType: 'photo', createdAfter: NOW - RECENT_DAYS * 86400000 })
  assert.deepStrictEqual(galleryQuery('image', 'screenshots', NOW, 'shots', null), { mediaType: 'photo', album: 'shots' })
  assert.strictEqual(galleryQuery('image', 'screenshots', NOW, null, null), null)
  assert.deepStrictEqual(galleryQuery('video', 'recent', NOW, 'shots', 'alb'), { mediaType: 'video', album: 'alb' })
  ok('Recent = last 30 days, Screenshots = that folder (none → empty), a chosen album wins')
  assert.strictEqual(screenshotsAlbum([{ id: '1', title: 'Camera' }, { id: '2', title: 'Screenshots' }]), '2')
  assert.strictEqual(screenshotsAlbum([{ id: '3', title: 'Screen captures' }]), '3')
  assert.strictEqual(screenshotsAlbum([{ id: '1', title: 'Camera' }]), null)
  ok('the Screenshots folder is found by its usual names')
  const A = { id: 'a' }, B = { id: 'b' }
  assert.deepStrictEqual(toggleSelected([], A), [A])
  assert.deepStrictEqual(toggleSelected([A, B], A), [B])
  const full = Array.from({ length: MAX_STATUS_PICK }, (_, i) => ({ id: 'x' + i }))
  assert.strictEqual(toggleSelected(full, { id: 'new' }).length, MAX_STATUS_PICK)
  ok('tick / untick; at most 10')
  assert.notStrictEqual(galleryCacheKey('image', 'all', null), galleryCacheKey('video', 'all', null))
  assert.notStrictEqual(galleryCacheKey('image', 'all', null), galleryCacheKey('image', 'all', 'alb'))
  const picker = read('src/features/status/StatusMediaPicker.tsx')
  assert.match(picker, /const firstPages = new Map/)
  assert.match(picker, /useState<GalleryAccess>\(lastAccess \?\? 'unknown'\)/)
  assert.match(picker, /mediaType: \[q\.mediaType === 'video' \? MediaLibrary\.MediaType\.video : MediaLibrary\.MediaType\.photo\]/)
  assert.match(picker, /r5\('r5\.gal\.selected', \{ n: selected\.length \}\)/)
  ok('opens on what was shown last time (no loading screen), “N selected · Next”')
  const compose = read('src/features/status/ComposeStatus.tsx')
  assert.match(compose, /onPickMany=\{\(list\) => \{ void postMany\(list\) \}\}/)
  assert.match(compose, /fitStatusVideo\(\{ uri, width: g\.width, height: g\.height, duration: g\.duration \}/)
  ok('several ticked → each posted as its own status (videos cut to 30 s like a single one)')
}

// ── Text status: never behind the keyboard ──────────────────────────────────────────────────────────────
{
  const compose = read('src/features/status/ComposeStatus.tsx')
  assert.match(compose, /multiline autoFocus scrollEnabled/)
  assert.ok(!/scrollEnabled=\{false\}/.test(compose.slice(compose.indexOf("mode === 'text' ? ("), compose.indexOf("mode === 'voice' ? ("))))
  assert.match(compose, /<TextCounter limit=\{textLimit\} max=\{TEXT_MAX_CHARS\} \/>/)
  ok('the text box scrolls itself inside a card above the keyboard, “n / 700” always shown')
}

// ── Typing indicator, home swipe ────────────────────────────────────────────────────────────────────────
{
  const ov = read('src/features/chat/TypingOverlay.tsx')
  assert.ok(!/useNativeDriver: true/.test(ov))
  ok('the typing bubble fades in without the native driver (shows at once, no drag needed)')
  const home = read('src/app/(tabs)/index.tsx')
  const slide = home.indexOf('<Animated.View style={{ flex: 1, transform: [{ translateX: dragX }] }}')
  assert.ok(home.indexOf('fixedGreeting}') < slide && home.indexOf('{!fixed && !searching && fixedFilters}') < slide)
  assert.ok(home.indexOf('{!fixed && !searching && !selecting && fixedGreeting}') < home.indexOf('{!fixed && !searching && segmentPill}'))
  const header = home.slice(home.indexOf('const header = ('), home.indexOf('const fixedGreeting'))
  assert.ok(!header.includes('<GreetingStrip') && !header.includes("(['All', 'Unread', 'Favorites', 'Unknown'] as Filter[])"))
  ok('swiping tabs moves only the list: greeting, tabs and filter chips stay fixed')
}

// ── Status viewer ───────────────────────────────────────────────────────────────────────────────────────
{
  const view = read('src/app/status/view.tsx')
  const bottom = view.indexOf("placeholder={par('par.st.reply')}")
  const btn = view.indexOf("accessibilityLabel={sx('sx.rs.reshare')}")
  assert.ok(btn > bottom, 'reshare button sits next to Reply')
  assert.strictEqual(view.split("accessibilityLabel={sx('sx.rs.reshare')}").length, 2, 'only one reshare button')
  ok('Reshare sits next to Reply at the bottom')
}

// ── Contact info ────────────────────────────────────────────────────────────────────────────────────────
{
  assert.strictEqual(effectiveMediaVisible(undefined, true), true)
  assert.strictEqual(effectiveMediaVisible('default', false), false)
  assert.strictEqual(effectiveMediaVisible('off', true), false)
  assert.strictEqual(effectiveMediaVisible('on', false), true)
  ok('Media visibility: per chat On / Off, Default follows Settings')
  assert.match(read('src/features/chat/gallery.ts'), /effectiveMediaVisible\(mediaVisibilityOf\(conversationOfTransfer\(transferId\)\), useAppPrefs\.getState\(\)\.saveToGallery\)/)
  ok('saving to the gallery follows that choice')
  assert.strictEqual(mediaCountOf([{ body: { transferId: 't' } }, { body: { text: 'see https://x.org' } }, { body: { text: 'hi' } }, { deleted: true, body: { transferId: 'd' } }]), 2)
  ok('“Media, links & docs” counts files and links (not deleted ones)')
  const ci = read('src/app/contact/[id].tsx')
  // 17 Dec (TC13): Search left Contact info.
  assert.ok(!ci.includes("r5('r5.ci.search')"))
  for (const k of ["r5('r5.ci.visibility')", "r5('r5.ci.kept')", "accessibilityLabel={r5('r5.ci.online')}", 'value={mediaCount > 0 ? String(mediaCount) : undefined}'])
    assert.ok(ci.includes(k), k)
  assert.ok(ci.indexOf('{/* About, as a speech bubble above the photo') < ci.indexOf('<PhotoAvatar name={name} id={id!} size={110}'))
  ok('about bubble above the photo, online dot, Search, media count, Media visibility, Kept messages')
  assert.match(read('src/app/chat/[id].tsx'), /useState\(openSearch === '1'\)/)
  assert.match(read('src/app/starred.tsx'), /for \(const m of list\) if \(m\.kept && !m\.deleted\)/)
  ok('Search opens the chat with search open; Kept messages lists the kept ones')
}

// ── Unknown sender card ────────────────────────────────────────────────────────────────────────────────
{
  const card = read('src/features/contacts/UnknownSenderCard.tsx')
  for (const k of ["r5('r5.us.badge')", "r5('r5.us.from', { country: country.name })", "r5('r5.us.safety')", "rc('rcon.info.noCommon')", 'flagOf(country.iso)'])
    assert.ok(card.includes(k), k)
  assert.match(read('src/app/chat/[id].tsx'), /onSafety=\{\(\) => router\.push\(\{ pathname: '\/restrict\/\[id\]'/)
  ok('Unknown Sender badge, country with flag, common groups or “No common groups”, Safety tools, ✕')
}

// ── YouTube card, attach menu, jump button, reminders ─────────────────────────────────────────────────
{
  const yt = youtubeCardOf({ text: 'Check this https://www.youtube.com/watch?v=8aKpAbCdEfG ok', link: { url: 'https://www.youtube.com/watch?v=8aKpAbCdEfG', title: ' Kartika Puranam ' } })
  assert.deepStrictEqual(yt, { videoId: '8aKpAbCdEfG', url: 'https://www.youtube.com/watch?v=8aKpAbCdEfG', title: 'Kartika Puranam', thumb: 'https://i.ytimg.com/vi/8aKpAbCdEfG/hqdefault.jpg' })
  assert.strictEqual(youtubeCardOf({ text: 'https://youtu.be/8aKpAbCdEfG' })?.title, null)
  assert.strictEqual(youtubeCardOf({ text: 'https://example.com/watch?v=8aKpAbCdEfG' }), null)
  assert.strictEqual(youtubeCardOf({ text: 'https://youtu.be/8aKpAbCdEfG', transferId: 't' }), null)
  ok('a YouTube link → card with thumbnail and title; other sites keep the plain link card')
  const chat = read('src/app/chat/[id].tsx')
  assert.match(chat, /!youtubeCardOf\(msg\.body\) && !instagramCardOf\(msg\.body\) && <LinkCard/)
  assert.match(chat, /onAudio=\{\(\) => \{ void pickDocument\('audio\/\*'\) \}\}/)
  ok('the chat draws the YouTube card; the attach menu has Audio (glass tiles)')
  assert.match(read('src/features/chat/r1116Ui.tsx'), /name="arrow-down-circle-outline"/)
  ok('scroll-to-latest uses the chosen icon (#3)')
  const up = [{ id: 'u2', dueAt: '2026-12-09T10:00:00Z', state: 'SCHEDULED' }, { id: 'u1', dueAt: '2026-12-06T10:00:00Z', state: 'SCHEDULED' }]
  const done = [{ id: 'd1', dueAt: '2026-12-01T10:00:00Z', state: 'FIRED' }, { id: 'd2', dueAt: '2026-12-04T10:00:00Z', state: 'FIRED' }, { id: 'x', dueAt: '2026-12-04T10:00:00Z', state: 'CANCELLED' }]
  assert.deepStrictEqual(remindersFor('upcoming', up, done).map((r) => r.id), ['u1', 'u2'])
  assert.deepStrictEqual(remindersFor('completed', up, done).map((r) => r.id), ['d2', 'd1'])
  assert.deepStrictEqual(remindersFor('all', up, done).map((r) => r.id), ['u1', 'u2', 'd2', 'd1'])
  assert.match(read('src/app/lists/index.tsx'), /queryKey: \['reminders', 'FIRED'\]/)
  ok('Reminders: All · Upcoming (soonest first) · Completed (newest first); finished ones never reach the alarm list')
}

// ── Strings in four languages ───────────────────────────────────────────────────────────────────────────
{
  const keys = ['r5.gal.all', 'r5.gal.recent', 'r5.gal.screenshots', 'r5.gal.selected', 'r5.gal.next', 'r5.gal.posting', 'r5.gal.postedMany', 'r5.gal.longSkipped',
    'r5.ci.search', 'r5.ci.online', 'r5.ci.visibility', 'r5.ci.visibilityHint', 'r5.ci.default', 'r5.ci.on', 'r5.ci.off', 'r5.ci.kept', 'r5.ci.keptEmpty',
    'r5.us.badge', 'r5.us.from', 'r5.us.safety', 'r5.yt.play', 'r5.yt.close', 'r5.yt.full', 'r5.att.audio', 'r5.rem.all', 'r5.rem.upcoming', 'r5.rem.completed', 'r5.rem.done']
  for (const lang of ['en', 'te', 'ta', 'hi'] as const) for (const k of keys) assert.ok((r5Strings as Record<string, Record<string, string>>)[lang][k], lang + ' ' + k)
  ok('all new words in English, Telugu, Tamil and Hindi')
}
console.log(`\nowner-1205b: ${n} checks passed`)
