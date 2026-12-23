import './setup'
import assert from 'node:assert'
import fs from 'node:fs'
import path from 'node:path'
import { sendToSections, activityOf, statusPartsOf, FREQUENT_MAX } from '../src/features/share/sendToModel'
import { statusMenuKeys } from '../src/features/status/statusMenuModel'
import { r5Strings } from '../src/core/i18n/extra/r1205'
import { status1130Strings as sxStrings } from '../src/core/i18n/extra/status1130'

let n = 0
const ok = (s: string) => { n++; console.log('  ✓ ' + s) }
const read = (p: string) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8')
const NOW = Date.parse('2026-12-05T12:00:00Z')
const ago = (h: number) => new Date(NOW - h * 3600_000).toISOString()

// ── "Send to…" (share from the gallery) ───────────────────────────────────────────────────────────────────
{
  const T = (kind: 'direct' | 'group', id: string, name: string) => ({ kind, id, name })
  const targets = [T('direct', 'me', 'Message yourself'), T('direct', 'a', 'Swetha'), T('direct', 'b', 'Praveen'), T('group', 'g', 'Trio gang'), T('direct', 'c', 'Balaji'), T('direct', 'd', 'Zed'), T('direct', 'e', 'Amma')]
  const by = {
    'direct:a': [{ fromMe: true, sentAt: ago(1) }, { fromMe: true, sentAt: ago(2) }, { fromMe: true, sentAt: ago(3) }],
    'group:g': [{ fromMe: true, sentAt: ago(30) }, { fromMe: false, sentAt: ago(0.5) }],
    'direct:c': [{ fromMe: false, sentAt: ago(0.2) }],                     // newest, but I never wrote → recent only
    'direct:b': [{ fromMe: true, sentAt: ago(24 * 40) }],                  // older than 30 days → not frequent
    'direct:x': [{ fromMe: true, sentAt: ago(1) }],                        // not a target (blocked / unknown) → ignored
    'weird': [{ fromMe: true, sentAt: ago(1) }],
  }
  const s = sendToSections(targets, activityOf(by, NOW))
  assert.deepStrictEqual(s.frequent.map((x) => x.id), ['a', 'g'])
  ok('Frequently contacted = the chats I sent most to in the last 30 days')
  assert.deepStrictEqual(s.recent.map((x) => x.id), ['c', 'b'])
  ok('Recent chats = newest first, without repeating the frequent ones')
  assert.deepStrictEqual(s.others.map((x) => x.name), ['Amma', 'Message yourself', 'Zed'])
  ok('everyone else once, A–Z')
  const q = sendToSections(targets, activityOf(by, NOW), ' swe ')
  assert.deepStrictEqual([q.frequent.length, q.recent.length, q.others.map((x) => x.id)], [0, 0, ['a']])
  ok('search shows one flat list of matches')
  const many = Array.from({ length: 9 }, (_, i) => T('direct', 'u' + i, 'U' + i))
  const manyBy = Object.fromEntries(many.map((m, i) => ['direct:' + m.id, Array.from({ length: i + 1 }, () => ({ fromMe: true, sentAt: ago(1) }))]))
  assert.strictEqual(sendToSections(many, activityOf(manyBy, NOW)).frequent.length, FREQUENT_MAX)
  assert.strictEqual(sendToSections(many, activityOf(manyBy, NOW)).frequent[0].id, 'u8')
  ok('at most 5 frequent, the most-messaged first')
  assert.deepStrictEqual(statusPartsOf([{ mime: 'image/jpeg' }, { mime: 'video/mp4' }, { mime: 'application/pdf' }], 'hi'), { media: 2, text: false })
  assert.deepStrictEqual(statusPartsOf([{ mime: 'application/pdf' }], 'hello'), { media: 0, text: true })
  assert.deepStrictEqual(statusPartsOf([], '  '), { media: 0, text: false })
  ok('My status takes photos / videos, or the text alone')
  const screen = read('src/app/share.tsx')
  assert.match(screen, /r5\('r5\.st\.myStatus'\)/)
  assert.match(screen, /sendShareToStatus\(s\)/)
  assert.match(screen, /sendShareToChats\(s, picked\)/)
  assert.ok(!/MultiForwardPicker/.test(screen), 'no second picker: the list is the screen')
  ok('the share opens straight on the Send to… list (My status + chats, one send button)')
  const send = read('src/features/share/shareSend.ts')
  assert.match(send, /f\.mime\.startsWith\('image\/'\) && f\.mime !== 'image\/gif'[\s\S]{0,200}preparePhoto\(/)
  assert.match(send, /\} catch \{ failed\+\+ \}   \/\/ stays in that chat/)
  ok('shared photos are shrunk and measured like chat photos; one failed chat doesn\'t stop the others')
  for (const lang of ['en', 'te', 'ta', 'hi'] as const) for (const k of ['title', 'search', 'myStatus', 'myStatusSub', 'frequent', 'recent', 'others', 'posted', 'limit'])
    assert.ok((r5Strings as Record<string, Record<string, string>>)[lang]['r5.st.' + k], lang + ' ' + k)
  ok('Send to… is in English, Telugu, Tamil and Hindi')
}

// ── Status ⋮ menu (WhatsApp) ────────────────────────────────────────────────────────────────────────────
{
  assert.deepStrictEqual(statusMenuKeys({ own: true, kind: 'image', hasMedia: true, hasText: false, sharingAllowed: false }), ['forward', 'save', 'facebook', 'instagram', 'delete'])
  ok('my photo status: Forward, Save, Share to Facebook, Share to Instagram, Delete')
  assert.deepStrictEqual(statusMenuKeys({ own: true, kind: 'text', hasMedia: false, hasText: true, sharingAllowed: false }), ['forward', 'delete'])
  assert.deepStrictEqual(statusMenuKeys({ own: true, kind: 'voice', hasMedia: true, hasText: false, sharingAllowed: false }), ['forward', 'delete'])
  assert.deepStrictEqual(statusMenuKeys({ own: true, kind: 'image', hasMedia: false, hasText: false, sharingAllowed: false }), ['delete'])
  ok('text / voice: Forward + Delete; a photo not loaded yet: only Delete')
  assert.deepStrictEqual(statusMenuKeys({ own: false, kind: 'video', hasMedia: true, hasText: false, sharingAllowed: false }), [])
  assert.deepStrictEqual(statusMenuKeys({ own: false, kind: 'video', hasMedia: true, hasText: false, sharingAllowed: true }), ['forward', 'save', 'facebook', 'instagram'])
  ok("someone else's: only when they allowed sharing, never Delete")
  const view = read('src/app/status/view.tsx')
  assert.match(view, /<OthersMenu visible=\{menuOpen\} title=\{st\('statusx\.you'\)\}[^\n]*items=\{shareItems\}/)
  assert.ok(!/name="trash-outline" size=\{22\}/.test(view), 'delete lives in the menu now')
  ok('my status has the ⋮ menu (Delete is in it)')
  for (const lang of ['en', 'te', 'ta', 'hi'] as const) for (const k of ['sx.menu.forward', 'sx.menu.facebook', 'sx.menu.instagram', 'sx.fw.done', 'sx.fw.failed', 'sx.rs.noteNoName'])
    assert.ok((sxStrings as Record<string, Record<string, string>>)[lang][k], lang + ' ' + k)
  ok('menu words in four languages')
}

// ── Reshare: no name / number; Cancel works ────────────────────────────────────────────────────────────
{
  const view = read('src/app/status/view.tsx'), list = read('src/features/status/StatusList.tsx')
  assert.ok(!view.includes("sx('sx.rs.from')"), 'viewer shows no "Reshared from {name}"')
  assert.ok(!list.includes("sx('sx.rs.from')"), 'status list shows no name')
  const prev = view.slice(view.indexOf('function ResharePreview('), view.indexOf('async function shareStatusTo'))
  assert.ok(!/authorName|PeerAvatar|nameOf/.test(prev), 'the reshare preview shows no author')
  ok('a reshare shows only the status — no name, number or photo of who posted it')
  assert.match(prev, /<Modal visible transparent[^>]*onRequestClose=\{onCancel\}/)
  assert.match(prev, /<Pressable onPress=\{onCancel\} accessibilityRole="button" style=/)
  assert.ok(!/onPress=\{onCancel\} disabled/.test(prev), 'Cancel is never disabled')
  ok('Reshare Cancel: own window on top, back button cancels, works even while sending')
}
console.log(`\nshare-1205: ${n} checks passed`)
