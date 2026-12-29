// 23 Dec (owner mockup "GIF ▶"): animated GIF profile photos in the app.
import './setup'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { GIF_MAX_BYTES, isGifAsset, gifTranslate } from '../src/features/profile/gifAvatar'

assert.equal(GIF_MAX_BYTES, 2 * 1024 * 1024)
assert.equal(isGifAsset({ mimeType: 'image/gif', uri: 'file:///x.jpg' }), true)
assert.equal(isGifAsset({ mimeType: 'image/jpeg', uri: 'file:///x.gif' }), false, 'the type wins over the name')
assert.equal(isGifAsset({ uri: 'file:///cache/ImagePicker/abc.GIF' }), true)
assert.equal(isGifAsset({ fileName: 'party.gif', uri: 'content://media/1' }), true)
assert.equal(isGifAsset({ uri: 'file:///x.png' }), false)
for (const l of ['en', 'te', 'ta', 'hi']) assert.ok(gifTranslate(l, 'gif.tooBig').includes('2 MB'))

const p = readFileSync('src/app/settings/profile.tsx', 'utf8')
assert.ok(p.includes('if (isGifAsset(a)) { await uploadGif(a.uri); return }'), 'a GIF skips the cropper')
assert.ok(p.includes("await usersApi.uploadAvatar(bytes, 'image/gif')"))
assert.ok(p.includes('bytes.length > GIF_MAX_BYTES'))
assert.ok(p.includes('me.data?.avatarAnimated') && p.includes('GIF ▶'), 'GIF badge on my photo')
assert.ok(readFileSync('src/modules/types.ts', 'utf8').includes('avatarAnimated?: boolean'))
console.log('owner-1223-gif ok')
