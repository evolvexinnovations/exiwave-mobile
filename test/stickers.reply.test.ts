import './setup'
import assert from 'node:assert'
import { replyAuthorLabel } from '../src/features/chat/replyAuthor'
import { favouriteIdForBytes, favouriteIdForEmoji, favouriteExt } from '../src/features/stickers/favouriteId'
import { useChatExtras } from '../src/features/chat/chatExtras'

let n = 0
const ok = (name: string) => { n++; console.log('  ✓ ' + name) }
const names: Record<string, string> = { a: 'Asha (saved by me)', b: 'Bala' }
const nameOf = (id: string) => names[id] ?? id

// A replies to B's message. On B's phone the quote must say "You", not the name A saved for B.
assert.strictEqual(replyAuthorLabel({ author: 'Bala Kumar', authorId: 'b' }, { fromMe: true, senderId: 'b' }, 'b', 'You', nameOf), 'You')
// On A's phone it shows B's name as A has it.
assert.strictEqual(replyAuthorLabel({ author: 'Bala Kumar', authorId: 'b' }, { fromMe: false, senderId: 'b' }, 'a', 'You', nameOf), 'Bala')
// A quotes their own message: B sees A's name, never A's "You".
assert.strictEqual(replyAuthorLabel({ author: 'You', authorId: 'a' }, { fromMe: false, senderId: 'a' }, 'b', 'You', nameOf), 'Asha (saved by me)')
// Quoted message no longer here: use the id (newer apps) ...
assert.strictEqual(replyAuthorLabel({ author: 'Bala Kumar', authorId: 'b' }, undefined, 'b', 'You', nameOf), 'You')
assert.strictEqual(replyAuthorLabel({ author: 'You', authorId: 'a' }, undefined, 'b', 'You', nameOf), 'Asha (saved by me)')
// ... or what an old app sent.
assert.strictEqual(replyAuthorLabel({ author: 'Bala Kumar' }, undefined, 'b', 'You', nameOf), 'Bala Kumar')
assert.strictEqual(replyAuthorLabel({}, undefined, 'b', 'You', nameOf), '')
ok('reply quote: "You" for my own messages on every phone, my own contact name for others')

const a = new Uint8Array([1, 2, 3, 4, 5]); const b = new Uint8Array([1, 2, 3, 4, 6])
assert.strictEqual(favouriteIdForBytes(a), favouriteIdForBytes(new Uint8Array([1, 2, 3, 4, 5])))
assert.notStrictEqual(favouriteIdForBytes(a), favouriteIdForBytes(b))
assert.match(favouriteIdForBytes(a), /^sha_[0-9a-f]{32}$/)
assert.strictEqual(favouriteIdForEmoji(' 😀 '), favouriteIdForEmoji('😀'))
assert.strictEqual(favouriteExt('image/gif'), 'gif'); assert.strictEqual(favouriteExt('image/png'), 'png'); assert.strictEqual(favouriteExt(undefined), 'webp')
ok('favourites: the same sticker (same bytes / same emoji) always gets the same id')

const st = useChatExtras.getState()
const before = st.savedStickers.length
assert.strictEqual(st.saveSticker({ id: 'sha_x', uri: 'file:///x.webp', savedAt: '2026-11-03T00:00:00Z' }), 'saved')
assert.strictEqual(useChatExtras.getState().saveSticker({ id: 'sha_x', uri: 'file:///other.webp', savedAt: '2026-11-03T00:01:00Z' }), 'exists')
assert.strictEqual(useChatExtras.getState().savedStickers.length, before + 1)
assert.strictEqual(useChatExtras.getState().saveSticker({ id: 'sha_y', uri: 'file:///y.webp', savedAt: '2026-11-03T00:02:00Z' }), 'saved')
assert.strictEqual(useChatExtras.getState().savedStickers.length, before + 2)
useChatExtras.getState().removeSticker('sha_x')
assert.ok(!useChatExtras.getState().savedStickers.some((s) => s.id === 'sha_x'))
assert.strictEqual(useChatExtras.getState().saveSticker({ id: 'sha_x', uri: 'file:///x.webp', savedAt: '2026-11-03T00:03:00Z' }), 'saved')
ok('favourites: a duplicate says "already saved" and is not added twice; unique stickers all save; remove works')
console.log(`stickers & replies: ${n} checks passed`)
