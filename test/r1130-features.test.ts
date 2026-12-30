import './setup'
import assert from 'node:assert'
import {
  isCommunityAdmin, isCommunityStaff, canCreateGroup, canEditCommunity, canPostAnnouncement, canChangeAnnouncement, canPinAnnouncement,
  canManageMember, roleChoices, sortMembers, formProblems, websiteOk, normalizeWebsite, groupAction, orderAnnouncements, compactCount, CATEGORIES
} from '../src/features/communities/communityModel'
import { cropRectRect, clampOffsetRect, cropRect } from '../src/ui/cropMath'
import { canReshare, reshareTarget, attribution, createReshareGate } from '../src/features/status/reshareModel'
import { removeKeepingPlace, restoreInPlace, undoWindow, DELETE_UNDO_MS, undoLabel, undoLeft } from '../src/features/chat/deleteUndoModel'
import { estimateBytes, maxDurationFor, sizeState, formatSize, formatClock, reviewActions, NOTE_QUALITY } from '../src/features/chat/videoNoteModel'
import { segmentAfterSwipe, isHorizontalSwipe, swipeOutcome, dragOffset } from '../src/features/home/homeTabs'
import { community1130Strings } from '../src/core/i18n/extra/community1130'
import { chat1130Strings } from '../src/core/i18n/extra/chat1130'
import { status1130Strings } from '../src/core/i18n/extra/status1130'

let n = 0
const ok = (name: string) => { n++; console.log('  ✓ ' + name) }

// ── TC-247: permission matrix (mirrors the server) ───────────────────────────────────────────────
assert.deepStrictEqual(['OWNER', 'ADMIN', 'MODERATOR', 'MEMBER'].map((r) => canCreateGroup(r as never)), [true, true, false, false], 'create group: owner/admin')
assert.deepStrictEqual(['OWNER', 'ADMIN', 'MODERATOR', 'MEMBER'].map((r) => canEditCommunity(r as never)), [true, true, false, false])
assert.deepStrictEqual(['OWNER', 'ADMIN', 'MODERATOR', 'MEMBER'].map((r) => canPostAnnouncement(r as never)), [true, true, true, false])
assert.deepStrictEqual(['OWNER', 'ADMIN', 'MODERATOR', 'MEMBER'].map((r) => canPinAnnouncement(r as never)), [true, true, true, false])
assert.strictEqual(isCommunityAdmin(null), false)
assert.strictEqual(isCommunityStaff(undefined), false)
assert.strictEqual(canChangeAnnouncement('MODERATOR', true), true)
assert.strictEqual(canChangeAnnouncement('MODERATOR', false), false)
assert.strictEqual(canChangeAnnouncement('ADMIN', false), true)
assert.strictEqual(canChangeAnnouncement('MEMBER', true), false)
assert.strictEqual(canManageMember('MODERATOR', 'MEMBER'), true)
assert.strictEqual(canManageMember('MODERATOR', 'MODERATOR'), false)
assert.strictEqual(canManageMember('ADMIN', 'MODERATOR'), true)
assert.strictEqual(canManageMember('ADMIN', 'ADMIN'), false)
assert.strictEqual(canManageMember('OWNER', 'ADMIN'), true)
assert.strictEqual(canManageMember('OWNER', 'OWNER'), false)
assert.strictEqual(canManageMember('MEMBER', 'MEMBER'), false)
assert.deepStrictEqual(roleChoices('OWNER', 'MEMBER'), ['ADMIN', 'MODERATOR', 'OWNER'])
assert.deepStrictEqual(roleChoices('ADMIN', 'MEMBER'), ['MODERATOR'])
assert.deepStrictEqual(roleChoices('ADMIN', 'ADMIN'), [])
assert.deepStrictEqual(roleChoices('MODERATOR', 'MEMBER'), [])
assert.deepStrictEqual(sortMembers([{ role: 'MEMBER', displayName: 'a' }, { role: 'OWNER', displayName: 'z' }, { role: 'MODERATOR', displayName: 'm' }, { role: 'ADMIN', displayName: 'b' }]).map((m) => m.role), ['OWNER', 'ADMIN', 'MODERATOR', 'MEMBER'])
ok('community roles: owner/admin create groups & edit; staff post; moderators manage members only')

// Create form: name, description, photo, cover required; no sector / verification anywhere.
// 3 Dec (owner): only the name is required now (photo, cover and description optional).
assert.deepStrictEqual(formProblems({ name: '', description: '', hasAvatar: false, hasCover: false }), ['name'])
assert.deepStrictEqual(formProblems({ name: 'Exi Tech', description: 'Builders', hasAvatar: true, hasCover: true }), [])
assert.deepStrictEqual(formProblems({ name: 'Exi Tech', description: '', hasAvatar: false, hasCover: false }), [], 'images and description optional')
assert.deepStrictEqual(formProblems({ name: 'x', description: 'y', hasAvatar: true, hasCover: true, website: 'not a site' }), ['website'])
assert.strictEqual(websiteOk('exiwave.org'), true)
assert.strictEqual(websiteOk('javascript:alert(1)'), false)
assert.strictEqual(normalizeWebsite('exiwave.org'), 'https://exiwave.org')
assert.strictEqual(normalizeWebsite('http://a.example.com'), 'http://a.example.com')
assert.ok(!CATEGORIES.includes('SECTOR' as never) && CATEGORIES.length >= 8)
ok('create community: essentials only, website checked like the server')

assert.strictEqual(groupAction({ member: true }), 'open')
assert.strictEqual(groupAction({ member: false, state: 'REQUESTED' }), 'requested')
assert.strictEqual(groupAction({ member: false, state: 'NONE' }), 'join')
assert.strictEqual(groupAction({ member: false }), 'join', 'older server: no state')
const ann = orderAnnouncements([
  { id: 'old', createdAt: '2026-11-01', pinnedAt: null },
  { id: 'new', createdAt: '2026-11-30', pinnedAt: null },
  { id: 'pinA', createdAt: '2026-10-01', pinnedAt: '2026-11-10' },
  { id: 'pinB', createdAt: '2026-10-02', pinnedAt: '2026-11-20' }
])
assert.deepStrictEqual(ann.map((a) => a.id), ['pinB', 'pinA', 'new', 'old'])
assert.strictEqual(compactCount(999), '999')
assert.strictEqual(compactCount(1200), '1.2k')
assert.strictEqual(compactCount(1000), '1k')
assert.strictEqual(compactCount(25400), '25k')
ok('groups: Open / Join / Requested; announcements pinned first; compact counts')

// Cover banner crop: 3:1 frame stays inside the image and keeps its shape.
{
  const g = { imageW: 4000, imageH: 3000, frameW: 360, frameH: 120 }
  const r = cropRectRect(g, 1, 0, 0)
  assert.ok(Math.abs(r.width / r.height - 3) < 0.02, 'keeps 3:1')
  assert.ok(r.originX >= 0 && r.originY >= 0 && r.originX + r.width <= 4000 && r.originY + r.height <= 3000)
  const far = clampOffsetRect(g, 2, 99999, -99999)
  const r2 = cropRectRect(g, 2, far.tx, far.ty)
  assert.ok(r2.originX >= 0 && r2.originY + r2.height <= 3000, 'never outside')
  // The square crop (profile photos) is unchanged.
  const sq = cropRect({ imageW: 1000, imageH: 500, frame: 300 }, 1, 0, 0)
  assert.strictEqual(sq.width, sq.height)
}
ok('cover crop 3:1 inside the image; square crop unchanged')

// ── TC-253: resharing ─────────────────────────────────────────────────────────────────────────────
assert.strictEqual(canReshare({ id: 's', own: false, allowShare: true }, 'me'), true)
assert.strictEqual(canReshare({ id: 's', own: false, allowShare: false }, 'me'), false, 'author turned sharing off')
assert.strictEqual(canReshare({ id: 's', own: false }, 'me'), false, 'older server: unknown = no')
assert.strictEqual(canReshare({ id: 's', own: true, allowShare: true }, 'me'), false, 'not my own')
assert.strictEqual(canReshare({ id: 'r', own: false, allowShare: true, reshare: { originalId: 'o', originalAuthorId: 'me' } }, 'me'), false, 'my own status back to me')
assert.strictEqual(reshareTarget({ id: 'r', reshare: { originalId: 'o', originalAuthorId: 'a' } }), 'o', 'reshare of a reshare = the original')
assert.strictEqual(reshareTarget({ id: 's' }), 's')
assert.strictEqual(attribution({ reshare: { originalId: 'o', originalAuthorId: 'a' } }, () => 'Bala'), 'Bala')
assert.strictEqual(attribution({ reshare: null }, () => 'x'), null)
ok('reshare shown only when the original author allows it; resharing a reshare goes to the original')

{
  const gate = createReshareGate()
  let calls = 0
  let release: () => void = () => {}
  const first = gate.run(() => new Promise<string>((r) => { calls++; release = () => r('done') }))
  const second = gate.run(async () => { calls++; return 'second' })
  void (async () => {
    assert.strictEqual(await second, undefined, 'a second tap while busy does nothing')
    release()
    assert.strictEqual(await first, 'done')
    assert.strictEqual(calls, 1)
    assert.strictEqual(gate.busy, false)
  })()
}
ok('repeated taps send one reshare')

// ── TC-234: Delete for me + Undo ──────────────────────────────────────────────────────────────────
{
  type M = { id: string; sentAt: string; kind: string; transferId?: string }
  const list: M[] = [
    { id: 'a', sentAt: '1', kind: 'text' }, { id: 'gif', sentAt: '2', kind: 'gif' }, { id: 'img', sentAt: '3', kind: 'image', transferId: 't1' },
    { id: 'vid', sentAt: '4', kind: 'video', transferId: 't2' }, { id: 'e', sentAt: '5', kind: 'text' }
  ]
  for (const ids of [['a'], ['gif'], ['img'], ['vid'], ['gif', 'img', 'vid'], ['a', 'e']]) {
    const { kept, removed } = removeKeepingPlace(list, ids)
    assert.strictEqual(kept.length, list.length - ids.length)
    const back = restoreInPlace(kept, removed)
    assert.deepStrictEqual(back, list, 'restored in place: ' + ids.join(','))
    assert.ok(back.find((m) => m.id === 'img') === list.find((m) => m.id === 'img'), 'the SAME object (id, time, media) comes back')
  }
  // New messages that arrived during the window stay where they are; no duplicates.
  const { kept, removed } = removeKeepingPlace(list, ['gif', 'vid'])
  const withNew = [...kept, { id: 'new', sentAt: '6', kind: 'text' }]
  assert.deepStrictEqual(restoreInPlace(withNew, removed).map((m) => m.id), ['a', 'gif', 'img', 'vid', 'e', 'new'])
  assert.deepStrictEqual(restoreInPlace(list, removed).map((m) => m.id), list.map((m) => m.id), 'already there: never twice')
  // The message before it was deleted meanwhile: falls back to time order.
  const lost = restoreInPlace(kept.filter((m) => m.id !== 'img'), removed.filter((r) => r.msg.id === 'vid'))
  assert.deepStrictEqual(lost.map((m) => m.id), ['a', 'vid', 'e'])
  assert.strictEqual(removeKeepingPlace(list, ['zzz']).removed.length, 0)
}
assert.strictEqual(DELETE_UNDO_MS, 5000)
assert.strictEqual(undoWindow(undefined), 5000)
assert.strictEqual(undoWindow(500), 2000)
assert.strictEqual(undoWindow(60_000), 30_000)
assert.strictEqual(undoLabel(1), 'one')
assert.strictEqual(undoLabel(3), 'many')
assert.strictEqual(undoLeft(10_000, 7_500, 5000), 0.5)
assert.strictEqual(undoLeft(10_000, 12_000, 5000), 0)
ok('delete-for-me undo: text, GIF, image, video, several; same objects back in place; 5 s window')

// ── TC-222/223: swipe between Chats and Status ─────────────────────────────────────────────────────
assert.strictEqual(segmentAfterSwipe('chats', -1), 'groups', 'TC-222 (order since 22 Dec: Chats · Groups · Circles · Status): swipe left on Chats → Groups')
assert.strictEqual(segmentAfterSwipe('groups', 1), 'chats', 'TC-223: swipe right on Groups → Chats')
assert.strictEqual(segmentAfterSwipe('chats', 1), null, 'nothing before Chats')
assert.strictEqual(isHorizontalSwipe(8, 0), false, 'small moves do nothing')
assert.strictEqual(isHorizontalSwipe(40, 30), false, 'diagonal / scrolling does nothing')
assert.strictEqual(isHorizontalSwipe(40, 10), true)
assert.strictEqual(swipeOutcome(-50, 0.1, 400), 0, 'short drag snaps back')
assert.strictEqual(swipeOutcome(-120, 0.1, 400), -1)
assert.strictEqual(swipeOutcome(-40, 0.9, 400), -1, 'quick flick')
assert.strictEqual(dragOffset(100, 'chats'), 20, 'resistance at the first tab')
ok('swipe: left on Chats opens Status, right on Status opens Chats, small/vertical moves ignored')

// ── TC-245: video notes ───────────────────────────────────────────────────────────────────────────
const LIMIT = 25 * 1024 * 1024 - 64
assert.ok(estimateBytes(15_000, 'standard') < 3 * 1024 * 1024, '15 s standard ≈ 2.5 MB')
assert.ok(estimateBytes(60_000, 'high') < LIMIT, '60 s high fits 25 MB')
assert.ok(estimateBytes(15_000, 'high') > estimateBytes(15_000, 'standard'))
assert.strictEqual(maxDurationFor(LIMIT, 'high', 60_000), 60_000)
assert.ok(maxDurationFor(5 * 1024 * 1024, 'high', 60_000) < 20_000, 'a small limit shortens the recording')
assert.strictEqual(NOTE_QUALITY.standard.videoQuality, '480p')
assert.strictEqual(sizeState(10, 100), 'ok')
assert.strictEqual(sizeState(90, 100), 'near')
assert.strictEqual(sizeState(101, 100), 'over')
assert.strictEqual(formatSize(8.4 * 1024 * 1024), '8.4 MB')
assert.strictEqual(formatSize(LIMIT), '25.0 MB')
assert.strictEqual(formatSize(500 * 1024), '500 KB')
assert.strictEqual(formatClock(15_000), '00:15')
assert.strictEqual(formatClock(61_900), '01:01')
assert.deepStrictEqual(reviewActions(10, 100, true), { send: true, compress: false })
assert.deepStrictEqual(reviewActions(200, 100, true), { send: false, compress: true })
assert.deepStrictEqual(reviewActions(200, 100, false), { send: false, compress: false })
ok('video notes: modest quality, live estimate, real size, limit and compress offer')

// ── strings: every key in every language ──────────────────────────────────────────────────────────
for (const [name, table] of [['community1130', community1130Strings], ['chat1130', chat1130Strings], ['status1130', status1130Strings]] as const) {
  const keys = Object.keys(table.en)
  for (const lang of ['te', 'ta', 'hi'] as const) {
    const t = (table as Record<string, Record<string, string>>)[lang]
    for (const k of keys) assert.ok(t[k] && t[k].trim(), `${name}.${lang}.${k}`)
    for (const k of keys) for (const ph of (table.en as Record<string, string>)[k].match(/\{[a-z]+\}/g) ?? []) assert.ok(t[k].includes(ph), `${name}.${lang}.${k} keeps ${ph}`)
  }
}
ok('new strings complete in te / ta / hi with their placeholders')

console.log(`r1130-features: ${n} groups passed`)
