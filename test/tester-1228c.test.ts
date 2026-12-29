// 28 Dec tester sheet (phone) rows 29–31.
import './setup'
import assert from 'node:assert/strict'
import { readFileSync, existsSync } from 'node:fs'
import { groupAlbums, albumKindOf, albumTiles, albumLabelOf, ALBUM_GAP_MS, type AlbumCandidate } from '../src/features/chat/albumModel'
import { t28Strings } from '../src/core/i18n/extra/tester1228'

const read = (p: string) => readFileSync(p, 'utf8')

// Row 29: the phone re-reads a person's profile when the server says it changed (the server now says so after a
// privacy change too — see the server's PhonePrivacyFanoutIT).
{
  const sync = read('src/features/contacts/profileSync.ts')
  assert.ok(sync.includes("f.type === 'profile.updated'") && sync.includes("invalidateQueries({ queryKey: ['profile', id] })"), 'row 29: profile re-read on profile.updated')
  console.log('ok row 29 (phone side)')
}

// Row 30: tone previews use loaded, reused players and wait until a sound is loaded.
{
  const cn = read('src/app/contact/notifications.tsx')
  assert.ok(cn.includes('for (const k of Object.keys(SOUNDS) as (keyof typeof SOUNDS)[]) playerFor(k)'), 'row 30: previews loaded when the screen opens')
  assert.ok(cn.includes("p.addListener('playbackStatusUpdate', (st) => { if (st.isLoaded) go() })"), 'row 30: a tone not loaded yet starts once it is')
  assert.ok(cn.includes("onPick={(v) => { setNotify(key, { tone: v }); preview.play('tone', previewSoundFor('tone', v, chat)) }}"), 'row 30: picking a tone plays it')
  assert.ok(!cn.includes('const p = createAudioPlayer(SOUNDS[sound])\n        player.current = p\n        p.play()'), 'row 30: no fresh player played before loading')
  const np = read('src/features/notifications/NotifParts.tsx')
  assert.ok(np.includes('const filePlayers = new Map') && np.includes('if (player.isLoaded) { start(); return }'), 'row 30: Settings tone preview too')
  console.log('ok row 30')
}

// Row 31: albums.
{
  const at = (s: number) => new Date(Date.UTC(2026, 11, 28, 10, 0, s)).toISOString()
  const photo = (id: string, s: number, extra: Partial<AlbumCandidate> = {}, body: Partial<AlbumCandidate['body']> = {}): AlbumCandidate =>
    ({ id, senderId: 'me', fromMe: true, sentAt: at(s), ...extra, body: { transferId: 't' + id, mimeType: 'image/jpeg', ...body } })
  assert.equal(albumKindOf(photo('a', 0)), 'photo')
  assert.equal(albumKindOf(photo('a', 0, {}, { mimeType: 'image/gif' })), 'gif')
  assert.equal(albumKindOf(photo('a', 0, {}, { mimeType: 'video/mp4' })), 'video')
  assert.equal(albumKindOf(photo('a', 0, {}, { text: 'caption' })), null, 'a caption keeps it on its own')
  assert.equal(albumKindOf(photo('a', 0, {}, { viewOnce: true })), null)
  assert.equal(albumKindOf(photo('a', 0, {}, { sticker: true })), null)
  assert.equal(albumKindOf(photo('a', 0, {}, { mimeType: 'application/pdf' })), null)
  assert.equal(albumKindOf(photo('a', 0, { deleted: true })), null)

  // 11 sent together → one album, newest drawn, the rest hidden, order kept
  const eleven = Array.from({ length: 11 }, (_, i) => photo('p' + i, i, {}, { mimeType: i % 3 === 0 ? 'image/gif' : 'image/jpeg' }))
  const a = groupAlbums(eleven)
  assert.equal(a.byHead.size, 1)
  assert.deepEqual(a.byHead.get('p10'), eleven.map((m) => m.id))
  assert.equal(a.hidden.size, 10)
  assert.equal(a.headOf.get('p0'), 'p10')
  const tiles = albumTiles(a.byHead.get('p10')!)
  assert.equal(tiles.shown.length, 4); assert.equal(tiles.more, 7, '"+7" like the mockup')
  assert.equal(albumLabelOf(eleven.map((m) => albumKindOf(m)!)), 'photosGifs')
  assert.equal(t28Strings.en['t28.album.photosGifs'].replace('{n}', '11'), '11 photos & GIFs')

  // a single photo, another sender, a text in between, or a long gap break it up
  assert.equal(groupAlbums([photo('x', 0)]).byHead.size, 0)
  const mixed = groupAlbums([photo('a', 0), photo('b', 1), { ...photo('c', 2), senderId: 'her', fromMe: false }, { ...photo('d', 3), senderId: 'her', fromMe: false }])
  assert.deepEqual([...mixed.byHead.entries()], [['b', ['a', 'b']], ['d', ['c', 'd']]])
  const text: AlbumCandidate = { id: 't', senderId: 'me', fromMe: true, sentAt: at(2), body: { text: 'hi' } }
  assert.equal(groupAlbums([photo('a', 0), text, photo('b', 3)]).byHead.size, 0)
  assert.equal(groupAlbums([photo('a', 0), photo('b', ALBUM_GAP_MS / 1000 + 5)]).byHead.size, 0)
  assert.equal(albumLabelOf(['video', 'video']), 'videos')
  assert.equal(albumLabelOf(['photo', 'video']), 'photosVideos')
  assert.equal(albumLabelOf(['photo', 'gif', 'video']), 'items')
  for (const lang of ['en', 'te', 'ta', 'hi'] as const) {
    for (const k of ['photos', 'gifs', 'videos', 'photosGifs', 'photosVideos', 'items', 'forward']) assert.ok(t28Strings[lang][`t28.album.${k}` as keyof typeof t28Strings.en], `${lang} t28.album.${k}`)
  }

  const chat = read('src/app/chat/[id].tsx')
  assert.ok(chat.includes('const listData = useMemo(() => rows.filter((m) => !albums.hidden.has(m.id)).reverse(), [rows, albums])'), 'row 31: items drawn inside the album')
  assert.ok(chat.includes('{albums.byHead.has(item.id) ? (\n                <AlbumBubble'), 'row 31: album bubble in the list')
  assert.ok(chat.includes("router.push({ pathname: '/media/album'"), 'row 31: a tap opens every item')
  assert.ok(chat.includes("opacity: more > 0 ? 1 : 0") && chat.includes('`+${more}`'), 'row 31: "+N" on the fourth tile (always mounted)')
  assert.ok(chat.includes('mid = albums.headOf.get(mid) ?? mid'), 'row 31: jumping to an item in an album goes to the album')
  assert.ok(existsSync('src/app/media/album.tsx'), 'row 31: album page')
  console.log('ok row 31')
}

// 28 Dec (owner): "replace the word community with circle everywhere". No text shown to people may say community —
// in any language (కమ్యూనిటీ / சமூக / कम्युनिटी were the te / ta / hi words). Keys and code names keep "community".
{
  const { readdirSync, statSync } = require('node:fs') as typeof import('node:fs')
  const { join } = require('node:path') as typeof import('node:path')
  const files: string[] = []
  const walk = (d: string) => { for (const n of readdirSync(d)) { const p = join(d, n); if (statSync(p).isDirectory()) walk(p); else if (/\.tsx?$/.test(p)) files.push(p) } }
  walk('src')
  const bad: string[] = []
  for (const f of files) {
    const lines = read(f).split('\n')
    lines.forEach((line, i) => {
      if (/^\s*(\/\/|\*|\/\*|import )/.test(line)) return
      if (/కమ్యూనిటీ|சமூக|कम्युनिटी/.test(line)) bad.push(`${f}:${i + 1}`)
      for (const m of line.matchAll(/'([^'\n]*)'|"([^"\n]*)"|`([^`]*)`|>([^<>{}]*)</g)) {
        const v = m[1] ?? m[2] ?? m[3] ?? m[4] ?? ''
        if (/communit/i.test(v) && (/\s/.test(v.trim()) || /^Communit/.test(v))) bad.push(`${f}:${i + 1}: ${v.slice(0, 60)}`)
      }
    })
  }
  assert.deepEqual(bad, [], 'no visible "community" text')
  console.log('ok community → circle')
}
