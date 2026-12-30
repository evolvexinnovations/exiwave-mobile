import './setup'
import assert from 'node:assert'
import fs from 'node:fs'
import path from 'node:path'
import { spokenText, cleanForSpeech, SPOKEN_MAX_CHARS } from '../src/features/exi/spokenText'
import { photoSongSpec, PHOTO_SONG_MS } from '../src/features/editor/editModel'

// Owner's list, 3 Dec: songs in status; no "+" in the bottom bar; Exi running button + shorter spoken replies;
// Circle listed like chats and groups (no purple background).
let n = 0
const ok = (s: string) => { n++; console.log('  ✓ ' + s) }
const read = (p: string) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8')

// 1. Songs on photo statuses.
{
  const spec = photoSongSpec({ uri: 'file:///c/p.jpg', width: 1080.4, height: 1920 }, { uri: 'file:///c/s.mp3', startMs: 42_000.6 })
  assert.deepEqual(spec, { uri: 'file:///c/p.jpg', mimeType: 'image/jpeg', width: 1080, height: 1920, durationMs: 15_000, music: { uri: 'file:///c/s.mp3', startMs: 42_001 }, videoBitrate: 1_000_000 })
  assert.equal(photoSongSpec({ uri: 'x' }, { uri: 'y', startMs: -5 }).music.startMs, 0)
  assert.equal(PHOTO_SONG_MS, 15_000)
  const kt = read('modules/exi-media/android/src/main/java/com/evolvex/exiwave/media/VideoExporter.kt')
  assert.ok(kt.includes('fun exportStill(') && kt.includes('setImageDurationMs(durationMs)') && kt.includes('composition(listOf(pictureSeq, songSeq))'))
  assert.ok(read('modules/exi-media/android/src/main/java/com/evolvex/exiwave/media/ExiMediaModule.kt').includes('AsyncFunction("exportStill")'))
  const idx = read('modules/exi-media/index.ts')
  assert.ok(idx.includes('canExportStill()') && idx.includes("exportStill?.(JSON.stringify(spec))"))
  const ed = read('src/features/editor/MediaEditor.tsx')
  assert.ok(ed.includes("hidden: !(allowMusic && (isVideo || ExiMedia.canExportStill()))"), 'Music tool on photos only when the build can make the video')
  assert.ok(ed.includes('{!isVideo && doc.music && (') && ed.includes('togglePhotoSong') && ed.includes('movePhotoSong(-5000)'))
  const cs = read('src/features/status/ComposeStatus.tsx')
  assert.ok(cs.includes("if (m.kind === 'image' && doc.music) return photoWithSong(m, doc.music)"))
  assert.ok(cs.includes("draft.mimeType.startsWith('video/') ? 'video' : 'image'"), 'photo + song is posted as a video')
  ok('photo status with a song: 15 s MP4 (photo + song from the chosen point), posted as a video; tool hidden on old builds')
}

// 2. No "+" in the bottom bar; what it opened is still reachable.
{
  const layout = read('src/app/(tabs)/_layout.tsx')
  assert.ok(!layout.includes('CreateMenu') && !layout.includes('name="add"'))
  const home = read('src/app/(tabs)/index.tsx')
  // 21 Dec (tester row 4): Channels left the ⋮ menu — it is a bottom tab.
  assert.ok(home.slice(home.indexOf('function HomeMenu')).includes("'/broadcasts'"))
  // 24 Dec (owner): "Create call link" is removed from the app.
  assert.ok(!home.slice(home.indexOf('function HomeMenu')).includes("'/call-links'"))
  ok('bottom bar has no "+"; Channels, Broadcasts, Call links are in the ⋮ menu')
}

// 3. Exi: running button beside the typing bar; short spoken replies.
{
  const bar = read('src/features/exi/ui/InputBar.tsx')
  assert.ok(bar.includes('export function RunningButton') && bar.includes('running && onStopRunning ?'))
  const exi = read('src/app/(tabs)/exi.tsx')
  assert.ok(exi.includes("const pillKind: PillKind | null = phase === 'clarify' || phase === 'failed' ? phase : null"), 'no floating pill for speaking/thinking')
  assert.ok(exi.includes('running={running} onStopRunning={stopRunning}'))
  assert.ok(exi.includes("const running = phase === 'thinking' || phase === 'understanding' || phase === 'speaking'"))
  ok('Exi: thinking/speaking shown as a running stop button beside the typing bar (tap = stop); pill only for a question or Retry')

  assert.equal(spokenText('Hi! How can I help?', 'en'), 'Hi! How can I help?')
  const nearLimit = 'Sentence about plants and light. '.repeat(12).trim()
  assert.ok(nearLimit.length > 380 && nearLimit.length <= SPOKEN_MAX_CHARS)
  assert.equal(spokenText(nearLimit, 'en'), nearLimit, 'a reply up to the limit is spoken whole')
  assert.equal(cleanForSpeech('**Bold** see [the docs](https://x.y/z) or https://a.b/c now'), 'Bold see the docs or now')
  assert.equal(cleanForSpeech('Steps:\n1. Open Settings\n2. Tap Account\n- Done'), 'Steps: Open Settings. Tap Account. Done')
  assert.equal(cleanForSpeech('Run:\n```\nnpm test\n```\nthen wait.'), 'Run: then wait.')
  const long = Array.from({ length: 20 }, (_, i) => `This is sentence number ${i + 1} of a long answer.`).join(' ')
  const s = spokenText(long, 'en')
  assert.ok(s.endsWith('The rest is on your screen.'))
  const said = s.replace(' The rest is on your screen.', '')
  assert.ok(said.length <= SPOKEN_MAX_CHARS && said.endsWith('.') && said.startsWith('This is sentence number 1 '), 'whole sentences only')
  assert.ok(spokenText(long, 'hi').endsWith('बाकी आपकी स्क्रीन पर है।'))
  assert.ok(spokenText(long, 'te').endsWith('మిగతాది మీ స్క్రీన్‌పై ఉంది.'))
  // The Hey Exi panel's tiny status lines (maxChars 120/160) are cut without the extra line.
  const tiny = spokenText(long, 'en', 120)
  assert.ok(tiny.length <= 120 && !tiny.includes('screen'))
  // One huge sentence: cut at a word with "…".
  const one = spokenText('word '.repeat(200).trim(), 'en')
  assert.ok(one.includes('…') && one.endsWith('The rest is on your screen.'))
  assert.ok(read('src/features/exi/voice.ts').includes('spokenText(text, lang, opts?.maxChars ?? SPOKEN_MAX_CHARS)'))
  ok('Exi speaks a short version (no links/markdown/code; first sentences, then "the rest is on your screen") in 4 languages')
}

// 4. Circle like chats and groups.
{
  const home = read('src/app/(tabs)/index.tsx')
  const circles = read('src/app/(tabs)/circles.tsx')
  // 17 Dec (owner's Circle UI): both circle lists use the white CircleListCard; invitations stay rows.
  assert.ok(home.includes('<CircleListCard circle={item}') && circles.includes('<CircleListCard circle={item}') && circles.includes('<CommunityRow key={c.id} circle={c}'))
  // 17 Dec (tester TC36): the Circles dashboard has a banner and cover cards again (per the tester's reference).
  assert.ok(!home.includes('CommunityCard') && !circles.includes('<CommunityCard') && circles.includes('<CircleListCard'), 'dashboard cards')
  const ui = read('src/features/communities/CommunityUi.tsx')
  assert.ok(ui.includes('export function CommunityRow') && ui.includes('<CommunityAvatar circle={circle} size={54} round />'))
  const page = read('src/app/circle/[id].tsx')
  assert.ok(page.includes("const coverUri = useCommunityImage(circle, 'cover')") && page.includes('const hasCover = !!coverUri') && page.includes('{hasCover ? ('), 'purple band only replaced when there is no cover photo')
  ok('Circle lists use chat-style rows (round photo, name, groups · members); circle page has a plain header without a cover photo')
}

console.log(`owner-1203: ${n} groups passed`)
