import './setup'
import assert from 'node:assert'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { panelState, panelControls, callConfirmation, CALL_COUNTDOWN_S, type PanelPhase } from '../src/features/exi/panelModel'
import { parseAppCommand, NAV_PATHS } from '../src/features/exi/panelCommands'
import { parseCallCommand, matchCallContacts, planCall } from '../src/features/exi/voiceCall'
import { exi1201Strings } from '../src/core/i18n/extra/exi1201'
import { call1201Strings } from '../src/core/i18n/extra/call1201'
import { shareViewState, fitBox, parseShareVis, captureHidden, shareJustStopped } from '../src/features/calls/screenShareModel'
import { parseCallData, acceptReaction, laneOf, riseFrom, CALL_REACTIONS, REACTION_STALE_MS } from '../src/features/calls/reactionsModel'
import { sniffMime, trustedMime, readableMediaName } from '../src/features/files/readableName'
import { caretFraction, caretScrollY } from '../src/features/status/statusComposeModel'
import { reactionNotice, reactionPreview, reactionShown } from '../src/features/home/listModel'
// eslint-disable-next-line @typescript-eslint/no-require-imports
const patchMod = require('../scripts/patch-native-deps.cjs') as { patches: { name: string; file: string; find: string; marker: string; replace: string }[]; apply: (root: string, p: unknown) => string }

let n = 0
const ok = (name: string) => { n++; console.log('  ✓ ' + name) }
const ROOT = path.join(__dirname, '..')
const read = (p: string) => fs.readFileSync(path.join(ROOT, p), 'utf8')

// ── TC-337: panel states and controls ─────────────────────────────────────────────────────────────────
{
  const all: PanelPhase[] = ['idle', 'listening', 'paused', 'recognized', 'thinking', 'speaking', 'answer', 'done', 'error', 'permission']
  const shown = new Set(all.map(panelState))
  for (const s of ['idle', 'listening', 'processing', 'recognized', 'responding', 'completed', 'error', 'permission'] as const) assert.ok(shown.has(s), `state ${s} is shown`)
  assert.deepStrictEqual(panelControls('listening', ''), { left: 'pause', mic: 'finish', youSaid: false }, 'listening: pause, mic finishes')
  assert.deepStrictEqual(panelControls('paused', 'call nee'), { left: 'resume', mic: 'start', youSaid: true }, 'paused keeps what was heard')
  assert.strictEqual(panelControls('thinking', 'call neetha').left, 'cancel', 'working: cancel')
  assert.strictEqual(panelControls('error', 'x').left, 'retry')
  assert.strictEqual(panelControls('permission', '').mic, 'allow', 'no mic permission: the mic asks for it')
  assert.strictEqual(panelControls('idle', '').left, null)
  // Every visible state has words in every language.
  for (const lang of ['en', 'te', 'ta', 'hi'] as const) {
    for (const k of Object.keys(exi1201Strings.en)) assert.ok((exi1201Strings[lang] as Record<string, string>)[k], `${lang} ${k}`)
  }
  assert.strictEqual(exi1201Strings.en['x37.st.listening'], 'Hey Exi is listening…')
  const host = read('src/features/exi/panel/ExiPanelHost.tsx')
  assert.ok(host.includes("volumeChangeEventOptions: { enabled: true"), 'waveform follows the real microphone level')
  assert.ok(host.includes("AppState.addEventListener('change'") && host.includes('pauseListening(x37Now'), 'leaving the app pauses listening cleanly')
  assert.ok(host.includes('releaseSpeech(\'exiPanel\')') && host.includes('ExpoSpeechRecognitionModule.abort()'), 'microphone released')
  assert.ok(host.includes('Linking.openSettings()'), 'permission permanently denied → Settings')
  assert.ok(/import \{ ExpoSpeechRecognitionModule, useSpeechRecognitionEvent \} from 'expo-speech-recognition'/.test(host), 'same speech engine')
  const tab = read('src/app/(tabs)/exi.tsx')
  assert.ok(tab.includes("openExiPanel({ wake: false, native: false })"), 'the mic icon opens the floating panel')
}
ok('TC-337 eight states (+ paused), controls per state, strings in 4 languages, mic → floating panel, engine kept')

// ── TC-338: recognise → interpret → resolve → confirm → execute ────────────────────────────────────────
{
  const book = [{ name: 'Neetha', phone: '+919800000001', userId: 'u1' }, { name: 'Neetha Rao', phone: '+919800000002' }, { name: 'Ravi', phone: '+919800000003', userId: 'u3' }, { name: 'Ravi Kumar', phone: '+919800000004', userId: 'u4' }]
  const exact = planCall(parseCallCommand('call Neetha')!, matchCallContacts('Neetha', book))
  assert.strictEqual(exact.kind, 'call')
  assert.strictEqual(callConfirmation((exact as { target: { score: number } }).target.score), 'countdown', 'exact name: countdown with Cancel / Call now')
  assert.strictEqual(CALL_COUNTDOWN_S, 3)
  assert.strictEqual(callConfirmation(80), 'ask', 'a sound-alike ("Neeta") is never called without a tap')
  assert.strictEqual(planCall(parseCallCommand('call Ravi')!, matchCallContacts('Ravi', [...book, { name: 'Ravi', phone: '+919800000009' }])).kind, 'choose', 'two Ravis: you choose')
  // Other commands.
  assert.deepStrictEqual(parseAppCommand('open chat with Neetha'), { kind: 'chat', name: 'Neetha' })
  assert.deepStrictEqual(parseAppCommand("Hey Exi, open Neetha's chat"), { kind: 'chat', name: 'Neetha' })
  assert.deepStrictEqual(parseAppCommand('message Ravi Kumar'), { kind: 'chat', name: 'Ravi Kumar' })
  assert.deepStrictEqual(parseAppCommand('send a message to Neetha saying I am late'), { kind: 'chat', name: 'Neetha', body: 'I am late' })
  assert.deepStrictEqual(parseAppCommand('tell Ravi that dinner is at 8'), { kind: 'chat', name: 'Ravi', body: 'dinner is at 8' })
  assert.deepStrictEqual(parseAppCommand('open settings'), { kind: 'nav', to: 'settings' })
  assert.deepStrictEqual(parseAppCommand('go to my calls'), { kind: 'nav', to: 'calls' })
  assert.deepStrictEqual(parseAppCommand('show my status'), { kind: 'nav', to: 'status' })
  assert.strictEqual(parseAppCommand('message me tomorrow at 5'), null, 'a reminder, not a chat')
  assert.strictEqual(parseAppCommand('remind me to call mom at 6'), null)
  assert.strictEqual(parseAppCommand('what is the weather'), null, 'everything else → Exi’s server')
  assert.strictEqual(parseAppCommand('open the pod bay doors'), null, 'unknown places are not invented')
  for (const p of Object.values(NAV_PATHS)) assert.ok(p.startsWith('/'))
  const host = read('src/features/exi/panel/ExiPanelHost.tsx')
  assert.ok(host.includes('acting.current') && host.includes('if (acting.current) return'), 'one action at a time: no duplicate calls')
  assert.ok(host.includes('setDraft(directKey(p.userId), body)'), 'a spoken message becomes a draft — never sent without Send')
  assert.ok(host.includes("x('x37.youSaid')"), '"You said" with Cancel / Try again')
  assert.ok(host.includes('<PeerAvatar') && host.includes('maxHeight: 280'), 'contacts with photos, scrolling list')
}
ok('TC-338 safe call confirmation, disambiguation, chat / message-draft / navigation commands, no duplicates')

// ── TC-339 / TC-340: verified (existing) ───────────────────────────────────────────────────────────────
{
  const w = { withText: '{name} reacted {emoji} to your message: “{text}”', noText: '{name} reacted {emoji} to your message' }
  assert.strictEqual(reactionNotice('Neetha', '👍', 'hello', w), 'Neetha reacted 👍 to your message: “hello”')
  assert.strictEqual(reactionNotice('Neetha', '👍', null, w), 'Neetha reacted 👍 to your message', 'previews off: no message text')
  const a = { key: 'direct:u1', from: 'me', emoji: '👍', targetText: 'hello', at: '2026-12-01T10:00:00Z' }
  assert.strictEqual(reactionPreview(a as never, 'me', () => 'Neetha', { you: 'You', youReacted: 'You reacted {emoji} to “{text}”', nameReacted: '{name} reacted {emoji} to “{text}”' }), 'You reacted 👍 to “hello”')
  assert.ok(reactionShown(a as never, '2026-12-01T09:59:00Z') && !reactionShown(a as never, '2026-12-01T10:01:00Z'), 'shown until a newer message')
  const notifier = read('src/features/chat/notifier.ts')
  assert.ok(notifier.includes('if (r.from === myId) continue'), 'the reactor is never notified')
  assert.ok(notifier.includes('identifier = r.envelopeId ? `react:${r.envelopeId}`'), 'one notification per reaction')
  assert.ok(notifier.includes('preview ? r.targetText : null'), 'notification preview setting respected')
}
ok('TC-339/340 reaction notice and chat-list preview behave as specified (existing code, unchanged)')

// ── TC-341: receiver layout ─────────────────────────────────────────────────────────────────────────
{
  assert.strictEqual(shareViewState({ hasSize: false, peerPaused: false, reconnecting: false, peerInterrupted: false }), 'connecting')
  assert.strictEqual(shareViewState({ hasSize: true, peerPaused: false, reconnecting: false, peerInterrupted: false }), 'active')
  assert.strictEqual(shareViewState({ hasSize: true, peerPaused: true, reconnecting: false, peerInterrupted: false }), 'paused')
  assert.strictEqual(shareViewState({ hasSize: true, peerPaused: true, reconnecting: true, peerInterrupted: false }), 'reconnecting')
  assert.strictEqual(shareViewState({ hasSize: true, peerPaused: false, reconnecting: false, peerInterrupted: true }), 'reconnecting')
  assert.deepStrictEqual(fitBox({ width: 360, height: 500 }, { width: 1080, height: 2400 }), { width: 225, height: 500 }, 'portrait phone screen: full height, centred')
  assert.deepStrictEqual(fitBox({ width: 360, height: 500 }, { width: 1920, height: 1080 }), { width: 360, height: 203 }, 'landscape: full width')
  assert.deepStrictEqual(fitBox({ width: 360, height: 500 }, null), { width: 360, height: 500 })
  assert.deepStrictEqual(fitBox({ width: 0, height: 500 }, { width: 10, height: 10 }), { width: 0, height: 500 })
  assert.ok(shareJustStopped('screen_share', 'camera') && shareJustStopped('screen_share', undefined) && !shareJustStopped('camera', null))
  const ui = read('src/features/calls/CallOverlay.tsx')
  assert.ok(ui.includes('<ShareStage trackRef={remoteVideo}') && ui.includes('<ShareChip trackRef={remoteVideo}'), 'header / shared screen / controls regions')
  assert.ok(ui.includes('paddingBottom: Math.max(insets.bottom + 16, 32)'), 'controls above the navigation bar')
  assert.ok(!/SHARE_BOX/.test(ui), 'no fixed share box')
  const lk = read('src/core/calls/livekitSession.ts')
  assert.ok(lk.includes('x.source === Track.Source.ScreenShare) ?? live[0]'), 'a shared screen is not replaced by the camera')
  for (const lang of ['te', 'ta', 'hi'] as const) for (const k of Object.keys(call1201Strings.en)) assert.ok((call1201Strings[lang] as Record<string, string>)[k], `${lang} ${k}`)
}
ok('TC-341 share states, fit-centre box, insets-aware controls, screen preferred over camera, strings')

// ── TC-342: single-app capture ───────────────────────────────────────────────────────────────────────
{
  assert.strictEqual(parseShareVis({ t: 'share-vis', visible: false }), false)
  assert.strictEqual(parseShareVis({ t: 'share-vis', visible: 'no' }), null)
  assert.strictEqual(parseShareVis({ t: 'hold', on: true }), null)
  assert.ok(captureHidden('hidden') && !captureHidden('unknown') && !captureHidden('visible'))
  // Patches on a pristine copy of the library files.
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'exi342-'))
  const scc = patchMod.patches.filter((p) => p.file.endsWith('ScreenCaptureController.java'))
  assert.strictEqual(scc.length, 3)
  const target = path.join(tmp, scc[0].file)
  fs.mkdirSync(path.dirname(target), { recursive: true })
  const orig = fs.existsSync('/tmp/claude-0/SCC.orig.java') ? fs.readFileSync('/tmp/claude-0/SCC.orig.java', 'utf8')
    : fs.readFileSync(path.join(ROOT, scc[0].file), 'utf8')
  if (!orig.includes('EXIWAVE-PATCH')) {
    fs.writeFileSync(target, orig)
    for (const p of scc) assert.strictEqual(patchMod.apply(tmp, p), 'applied', p.name)
    for (const p of scc) assert.strictEqual(patchMod.apply(tmp, p), 'already', p.name)
  }
  const live = fs.readFileSync(path.join(ROOT, scc[0].file), 'utf8')
  assert.ok(live.includes('public void onCapturedContentVisibilityChanged(boolean isVisible)'), 'visibility of the shared app is followed')
  assert.ok(live.includes('public void onCapturedContentResize(int width, int height)') && live.includes('c.changeCaptureFormat(width, height, DEFAULT_FPS)'), 'capture follows the app’s size')
  assert.ok(live.includes('if (contentSized) return;'), 'orientation listener defers to Android’s size')
  assert.ok(!live.includes('FLAG_SECURE'), 'protected content is not bypassed')
  const gum = fs.readFileSync(path.join(ROOT, patchMod.patches[0].file), 'utf8')
  assert.ok(gum.includes('EXIWAVE-PATCH app-or-screen') && !gum.includes('createConfigForDefaultDisplay'), 'Android offers one app or the whole screen')
  const mod = read('modules/exi-calls/android/src/main/java/com/evolvex/exiwave/calls/ExiCallsModule.kt')
  assert.ok(mod.includes('Function("screenCaptureVisible")'))
  const store = read('src/core/calls/callStore.ts')
  assert.ok(store.includes("sendData({ t: 'share-vis', visible: !hidden })") && store.includes('peerSharePaused: !vis'), 'sharer and viewer both told')
}
ok('TC-342 capture patches (visibility, resize, picker), native bridge, sharer/viewer signalling')

// ── TC-343: call reactions ────────────────────────────────────────────────────────────────────────────
{
  assert.deepStrictEqual([...CALL_REACTIONS], ['👍', '❤️', '😂', '😮', '👏', '🎉'])
  const m = parseCallData({ t: 'react', emoji: '🎉', id: 'abc', at: 1000 })
  assert.deepStrictEqual(m, { t: 'react', emoji: '🎉', id: 'abc', at: 1000 })
  const seen = new Set<string>()
  assert.ok(acceptReaction(seen, m!, 1500), 'first time: shown')
  assert.ok(!acceptReaction(seen, m!, 1600), 'duplicate: dropped')
  assert.ok(!acceptReaction(seen, { t: 'react', emoji: '👍', id: 'old', at: 0 }, REACTION_STALE_MS + 10), 'stale: dropped')
  assert.ok(acceptReaction(seen, { t: 'react', emoji: '👍' }, 5), 'older apps (no id) still work')
  for (let i = 0; i < 500; i++) acceptReaction(seen, { t: 'react', emoji: '👍', id: `x${i}`, at: 5 }, 5)
  assert.ok(seen.size <= 401, 'memory bounded')
  const lanes = new Set(Array.from({ length: 30 }, (_, i) => laneOf(`r${i}`)))
  assert.deepStrictEqual([...lanes].sort(), [-1, 0, 1], 'three steady lanes')
  assert.strictEqual(laneOf('same'), laneOf('same'), 'a reaction never changes lane')
  assert.strictEqual(riseFrom(400, 40), 180, 'rises up to 180 px')
  assert.strictEqual(riseFrom(150, 40), 88, 'stops below the status bar')
  assert.strictEqual(riseFrom(10, 40), 0)
  const ui = read('src/features/calls/CallOverlay.tsx')
  assert.ok(ui.includes('<AvatarReactionLayer />') && ui.includes('measureInWindow'), 'drawn from the avatar centre as the top layer')
  assert.ok(ui.includes('offset={laneOf(f.id) + lane}'), 'video tiles: no jumping lanes either')
}
ok('TC-343 six reactions, ids + times (no duplicates / stale), steady lanes, rise from the avatar centre')

// ── TC-344 / TC-347: readable names, real extensions ────────────────────────────────────────────────
{
  const at = new Date(2026, 11, 1, 10, 30, 45)
  const sig = (...b: number[]) => new Uint8Array([...b, ...new Array(24).fill(0)])
  assert.strictEqual(sniffMime(sig(0xff, 0xd8, 0xff, 0xe1)), 'image/jpeg')
  assert.strictEqual(sniffMime(sig(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)), 'image/png')
  assert.strictEqual(sniffMime(new Uint8Array([...'RIFF\0\0\0\0WEBP'].map((c) => c.charCodeAt(0)))), 'image/webp')
  assert.strictEqual(sniffMime(new Uint8Array([...'GIF89a'].map((c) => c.charCodeAt(0)))), 'image/gif')
  assert.strictEqual(trustedMime('image/jpeg', 'image/png'), 'image/png', 'bytes win for images')
  assert.strictEqual(readableMediaName(trustedMime('image/jpeg', 'image/png'), 'photo_1733.jpg', at), 'ExiWave_IMG_20261201_103045.png')
  assert.strictEqual(readableMediaName('image/webp', null, at), 'ExiWave_IMG_20261201_103045.webp')
  assert.strictEqual(readableMediaName('image/gif', null, at), 'ExiWave_IMG_20261201_103045.gif')
  assert.ok(!/[0-9a-f]{8}-[0-9a-f]{4}/.test(readableMediaName('image/jpeg', '8c1f0a2e-1111-2222-3333-444455556666.jpg', at)), 'no internal ids')
  assert.ok(read('src/features/files/namedCopy.ts').includes('sniffMime(headOf(uri))'), 'the saved copy is named by its real type')
}
ok('TC-344/347 readable names, extension from the file signature')

// ── TC-348: text status keeps the typed line in view ─────────────────────────────────────────────────
{
  assert.strictEqual(caretFraction('abc', 3, 20), 1)
  assert.strictEqual(caretFraction('a\n\n\n\nb', 1, 20), 0.2, 'empty lines count as lines')
  assert.strictEqual(caretFraction('x'.repeat(40) + '\nend', 40, 20), 2 / 3, 'wrapped lines count')
  assert.ok(caretFraction('నమస్తే 😊\nहिंदी', 9, 20) > 0 && caretFraction('నమస్తే 😊\nहिंदी', 9, 20) <= 1)
  assert.strictEqual(caretScrollY({ textLength: 10, caret: 2, contentHeight: 1000, viewport: 400, lineHeight: 20, fraction: 0.9 }), 530, 'line-based cursor place')
  assert.strictEqual(caretScrollY({ textLength: 100, caret: 50, contentHeight: 1000, viewport: 400, lineHeight: 20 }), 130, 'old callers unchanged')
  const cs = read('src/features/status/ComposeStatus.tsx')
  assert.ok(cs.includes('useComposerKeyboardInset(root, { ownWindow: true })'), 'the Modal’s own window is measured')
  // 5 Dec (TC-593–595): the text box now scrolls itself inside a card that ends above the keyboard (no estimating).
  assert.ok(/multiline autoFocus scrollEnabled/.test(cs), 'the text box scrolls itself (cursor line kept in view by Android)')
  assert.ok(/<TextCounter limit=\{textLimit\} max=\{TEXT_MAX_CHARS\} \/>/.test(cs), 'the n / 700 counter is always shown')
  assert.ok(cs.includes('TEXT_MAX_CHARS'), 'existing limit kept')
  const hook = read('src/features/chat/composerKeyboard.ts')
  assert.ok(hook.includes('ExiCalls.imeTopDpFor(tag)'))
  assert.ok(read('modules/exi-calls/android/src/main/java/com/evolvex/exiwave/calls/ExiCallsModule.kt').includes('AsyncFunction("imeTopDpFor")'))
}
ok('TC-348 keyboard of the composer’s own window, line-based caret, counter included, limit kept')

console.log(`r1201-qa337: ${n} groups passed`)
