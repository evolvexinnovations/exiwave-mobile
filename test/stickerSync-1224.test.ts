import { strict as assert } from 'node:assert'
import { diff, extFor, keyOf, mimeForUri, plan, EMPTY_MEMO, type ServerSticker } from '../src/features/stickers/stickerSyncModel'

let n = 0
const t = (name: string, fn: () => void) => { fn(); n++; console.log('ok -', name) }
const srv = (key: string, kind: ServerSticker['kind'] = 'IMAGE', extra: Partial<ServerSticker> = {}): ServerSticker =>
  ({ key, kind, favourite: true, createdByMe: false, updatedAt: '2026-12-24T10:00:00Z', ...extra })
const H = 'sha_' + 'a'.repeat(32), H2 = 'sha_' + 'b'.repeat(32)

t('keys match the server (emoji_, sha_, gif_, legacy ids via the memo)', () => {
  assert.equal(keyOf({ id: 'emoji_😂', uri: '', emoji: '😂' }, EMPTY_MEMO), 'emoji_😂')
  assert.equal(keyOf({ id: H, uri: 'x' }, EMPTY_MEMO), H)
  assert.equal(keyOf({ id: 'gif_abc', uri: 'x' }, EMPTY_MEMO), 'gif_abc')
  assert.equal(keyOf({ id: 'stk_1_ab', uri: 'x' }, EMPTY_MEMO), null)
  assert.equal(keyOf({ id: 'stk_1_ab', uri: 'x' }, { synced: [], keys: { stk_1_ab: H } }), H)
})
t('first sync: phone favourites go up, web stickers come down', () => {
  const p = plan([{ id: H, uri: 'f' }, { id: 'emoji_🔥', uri: '', emoji: '🔥' }], [srv(H2), srv('emoji_😂', 'EMOJI', { emoji: '😂' })], EMPTY_MEMO)
  assert.deepEqual(p.upload.map((s) => s.id), [H, 'emoji_🔥'])
  assert.deepEqual(p.addLocal.map((s) => s.key), [H2, 'emoji_😂'])
  assert.equal(p.removeLocal.length, 0)
})
t('deleted on another device = removed here; never uploaded again', () => {
  const p = plan([{ id: H, uri: 'f' }], [], { synced: [H], keys: {} })
  assert.deepEqual(p.removeLocal.map((s) => s.id), [H])
  assert.equal(p.upload.length, 0)
})
t('already in step: nothing to do; a GIF without a preview is skipped', () => {
  const p = plan([{ id: H, uri: 'f' }], [srv(H), srv('gif_x', 'GIF', { gif: null })], { synced: [H], keys: {} })
  assert.equal(p.upload.length + p.removeLocal.length + p.addLocal.length, 0)
})
t('diff and file types', () => {
  const d = diff([{ id: 'a', uri: '' }, { id: 'b', uri: '' }], [{ id: 'b', uri: '' }, { id: 'c', uri: '' }])
  assert.deepEqual(d.added.map((s) => s.id), ['c']); assert.deepEqual(d.removed.map((s) => s.id), ['a'])
  assert.equal(extFor('image/gif'), 'gif'); assert.equal(extFor(undefined), 'webp')
  assert.equal(mimeForUri('file:///x/sticker.png'), 'image/png'); assert.equal(mimeForUri('file:///x/s.webp'), 'image/webp')
})
console.log(`stickerSync-1224: ${n} groups passed`)
