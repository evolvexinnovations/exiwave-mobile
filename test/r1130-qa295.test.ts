import './setup'
import assert from 'node:assert'
import { readFileSync, existsSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { videoFit, callLayout } from '../src/features/calls/videoLayoutModel'
import { coveredBy, keyboardTop } from '../src/features/chat/qa1109Model'
import { STATUS_TOOLS, toolState, galleryDuration, recentsTile, AI_IMAGES_AVAILABLE } from '../src/features/status/statusAddModel'
import { status1130Strings } from '../src/core/i18n/extra/status1130'
import { rMiscStrings } from '../src/core/i18n/extra/r1116Misc'
import { STRINGS } from '../src/core/i18n/strings'
import { normalizeShare } from '../src/features/share/shareModel'

let n = 0
const ok = (name: string) => { n++; console.log('  ✓ ' + name) }
const ROOT = new URL('..', import.meta.url).pathname
const read = (p: string) => readFileSync(join(ROOT, p), 'utf8')

// ── TC-295: maximised call — remote video scaling, layout ────────────────────────────────────────
const portrait = { width: 400, height: 860 }
assert.strictEqual(videoFit({ width: 720, height: 1280 }, portrait), 'cover', 'portrait video fills a portrait screen')
assert.strictEqual(videoFit({ width: 1280, height: 720 }, portrait), 'contain', 'landscape video shown whole, not mostly cropped')
assert.strictEqual(videoFit({ width: 720, height: 720 }, portrait), 'cover')
assert.strictEqual(videoFit(undefined, portrait), 'cover', 'unknown size: fill')
assert.strictEqual(videoFit({ width: 720, height: 1280 }, { width: 860, height: 400 }), 'contain')
assert.deepStrictEqual(callLayout(['B'], 'A'), { kind: 'oneToOne', other: 'B' })
{
  const ui = read('src/features/calls/CallOverlay.tsx')
  assert.ok(ui.includes('let lastCorner'), 'my preview keeps its corner across minimise → maximise')
  assert.ok(/fullScreen \/>/.test(ui), 'full-screen remote video uses the orientation-aware fit')
  assert.ok(ui.includes("<MiniCallWindow onPress={() => setMinimized(false)} />"), 'tapping the mini window maximises')
}
ok('TC-295 remote video fit, 1:1 layout, preview corner kept, mini window maximises')

// ── TC-297: keyboard ────────────────────────────────────────────────────────────────────────────
// Native keyboard top (window dp) → covered part of the composer container.
assert.strictEqual(coveredBy(860, 560), 300, 'keyboard covering 300 dp')
assert.strictEqual(coveredBy(560, 560), 0, 'window already resized: nothing')
assert.strictEqual(coveredBy(860, 860), 0, 'keyboard hidden (top = window height)')
assert.strictEqual(coveredBy(860, null), 0)
// Fallback from keyboard events (old builds): a screenY at the screen bottom is not trusted.
assert.strictEqual(keyboardTop({ screenY: 900, height: 300 }, 900, 40), 560)
{
  const hook = read('src/features/chat/composerKeyboard.ts')
  assert.ok(hook.includes('ExiCalls.imeTopDp()'), 'insets from the window, not only keyboard events')
  assert.ok(hook.includes('watchIme'), 'keyboard height changes are followed (emoji keyboard, suggestions)')
  const bc = read('src/app/broadcast/[id].tsx')
  assert.ok(bc.includes('useComposerKeyboardInset(kbRef)') && bc.includes('paddingBottom: kb.inset'), 'broadcast uses the shared composer inset')
  assert.ok(/data=\{newestFirst\} inverted/.test(bc), 'broadcast list keeps the latest message in view when the keyboard opens')
  for (const f of ['src/app/chat/[id].tsx', 'src/app/channel/[id].tsx']) assert.ok(/use(Composer)?KeyboardInset\(kbRef\)/.test(read(f)), f)
  assert.ok(read('src/ui/keyboard.ts').includes('return useComposerKeyboardInset(ref)'), 'every keyboard-aware screen uses the same hook')
  const kt = read('modules/exi-calls/android/src/main/java/com/evolvex/exiwave/calls/ImeInsets.kt')
  assert.ok(kt.includes('WindowInsets.Type.ime()'))
  assert.ok(read('modules/exi-calls/android/src/main/java/com/evolvex/exiwave/calls/ExiCallsModule.kt').includes('Function("imeTopDp")'))
}
ok('TC-297 composer inset from IME insets, shared by chat/group/broadcast/channel; broadcast list inverted')

// ── TC-299: Add Status ──────────────────────────────────────────────────────────────────────────
assert.deepStrictEqual([...STATUS_TOOLS], ['text', 'music', 'layout', 'voice', 'ai'])
assert.strictEqual(toolState('text', { editor: false, aiImages: false }), 'ready')
assert.strictEqual(toolState('voice', { editor: false, aiImages: false }), 'ready')
assert.strictEqual(toolState('music', { editor: true, aiImages: false }), 'ready')
assert.strictEqual(toolState('layout', { editor: false, aiImages: false }), 'needsUpdate')
assert.strictEqual(toolState('ai', { editor: true, aiImages: false }), 'notAvailable', 'no fake AI generator')
assert.strictEqual(AI_IMAGES_AVAILABLE, false, 'the server has no image generation yet')
assert.strictEqual(galleryDuration(15), '00:15')
assert.strictEqual(galleryDuration(65.4), '01:05')
assert.strictEqual(galleryDuration(3723), '1:02:03')
assert.strictEqual(galleryDuration(null), '00:00')
assert.strictEqual(galleryDuration(Number.NaN), '00:00')
assert.strictEqual(recentsTile(400), Math.floor((400 - 8 - 8) / 3))
assert.ok(recentsTile(100) >= 60)
{
  const picker = read('src/features/status/StatusMediaPicker.tsx')
  assert.ok(picker.includes('const COLUMNS = 3'), 'three columns')
  assert.ok(picker.includes("resizeMethod=\"resize\""), 'thumbnails decoded at tile size')
  assert.ok(picker.includes('first: PAGE'), 'paged, never the whole gallery')
  assert.ok(picker.includes("AppState.addEventListener('change'"), 'permission changes followed on return')
  assert.ok(picker.includes("sx('sx.add.recents')"), '"Recents" title')
  const compose = read('src/features/status/ComposeStatus.tsx')
  assert.ok(compose.includes('tools={statusTools}') && compose.includes("sx('sx.add.title')"))
}
ok('TC-299 tools order and honesty, 00:15 durations, 3-column tiles, paged thumbnails')

// ── TC-301: Wave file sharing removed ───────────────────────────────────────────────────────────
assert.ok(!existsSync(join(ROOT, 'src/features/wave')), 'features/wave is gone')
assert.ok(!existsSync(join(ROOT, 'src/modules/wave.ts')), 'Wave API client is gone')
{
  const files: string[] = []
  const walk = (d: string) => { for (const f of readdirSync(d)) { const p = join(d, f); if (statSync(p).isDirectory()) walk(p); else if (/\.tsx?$/.test(f)) files.push(p) } }
  walk(join(ROOT, 'src'))
  for (const f of files) {
    const src = readFileSync(f, 'utf8')
    if (f.endsWith('src/app/wave.tsx')) {
      // Only the "Wave has ended" notice for old links: no codes, no file transfer.
      assert.ok(!/waveApi|connectTransfer|sendFile|receiveFile|Clipboard|DocumentPicker/.test(src), 'notice only')
      continue
    }
    // (modules/chatTransfer.ts may call the server's legacy /wave path for CHAT TRANSFER only — not navigation.)
    if (!f.endsWith('src/modules/chatTransfer.ts')) assert.ok(!/['"]\/wave['"]/.test(src), `no navigation to /wave: ${f}`)
    assert.ok(!/features\/wave|modules\/wave|shakeToWave|useShakeToWave|canSendWithWave/.test(src), `no Wave code: ${f}`)
  }
  for (const lang of ['en', 'te', 'ta', 'hi'] as const) {
    assert.ok(!Object.keys(STRINGS[lang]).some((k) => k.startsWith('wave.')), `${lang}: no Wave strings`)
    assert.ok(STRINGS[lang]['xfer.err.noResponse' as keyof typeof STRINGS.en], `${lang}: transfer errors kept`)
    for (const k of ['rmisc.waveGone.title', 'rmisc.waveGone.body', 'rmisc.waveGone.ok'] as const) assert.ok(rMiscStrings[lang][k], `${lang} ${k}`)
  }
  const home = read('src/app/(tabs)/index.tsx')
  assert.ok(!home.includes('WAVE_ICON') && !home.includes("label=\"Wave\""), 'no Wave button or menu entry')
  const ct = read('src/modules/chatTransfer.ts')
  assert.ok(ct.includes("'/chat-transfer'"), 'chat transfer has its own API')
  assert.ok(read('src/features/transfer/chatTransfer.ts').includes('chatTransferApi.start(sealed.length)'), 'chat transfer kept')
  assert.ok(read('src/features/share/shareIntent.ts').includes("router.push('/share'"), 'shared files open "Share to…"')
  assert.ok(read('src/core/AppServices.tsx').includes('useIncomingShare()'), 'share target still active')
  assert.ok(existsSync(join(ROOT, 'src/app/share.tsx')))
  // Share to chats still validates what other apps send.
  assert.strictEqual(normalizeShare({ text: 'hi', files: [], skipped: 0 })!.text, 'hi')
}
ok('TC-301 Wave screens, routes, shake, strings and API client removed; share-to-chats and chat transfer kept')

// ── translations ────────────────────────────────────────────────────────────────────────────────
for (const lang of ['te', 'ta', 'hi'] as const) {
  for (const k of Object.keys(status1130Strings.en).filter((x) => /^sx\.(add|tool|ai|media|ok|video)/.test(x))) {
    assert.ok((status1130Strings[lang] as Record<string, string>)[k], `${lang} ${k}`)
  }
}
ok('new strings in en/te/ta/hi')

console.log(`r1130-qa295: ${n} groups passed`)
