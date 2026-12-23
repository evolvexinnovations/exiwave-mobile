import './setup'
import assert from 'node:assert'
import fs from 'node:fs'
import path from 'node:path'
import { OFFICIAL_CHANNEL_ID, officialPostMedia } from '../src/features/official/officialAccount'

// 11 Dec announcements phase 1: console pictures/videos now reach the official channel too.
let n = 0
const ok = (s: string) => { n++; console.log('  ✓ ' + s) }
const read = (p: string) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8')

assert.equal(officialPostMedia(OFFICIAL_CHANNEL_ID, 'https://cdn.exiwave.com/official/announcements/a.jpg'), 'https://cdn.exiwave.com/official/announcements/a.jpg')
ok('official channel post shows its https picture/video')
assert.equal(officialPostMedia('11111111-2222-3333-4444-555555555555', 'https://evil.example/x.jpg'), undefined)
ok('any other channel never loads a plain media link')
assert.equal(officialPostMedia(OFFICIAL_CHANNEL_ID, 'http://cdn.exiwave.com/a.jpg'), undefined)
assert.equal(officialPostMedia(OFFICIAL_CHANNEL_ID, undefined), undefined)
ok('plain http or a missing link is ignored')
const screen = read('src/app/channel/[id].tsx')
assert.ok(screen.includes('officialPostMedia(channelId, p.mediaUrl)') && screen.includes('<OfficialMediaBlock'))
ok('channel screen renders it with the same block chats use')
console.log(`announce-1211: ${n} checks passed`)
