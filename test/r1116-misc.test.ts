import './setup'
import assert from 'node:assert'
import { normalizeShare, setPendingShare, getPendingShare, subscribePendingShare } from '../src/features/share/shareModel'
import { ludoCellFor, ludoBoardHeight, LUDO_MIN_CELL, LUDO_MAX_BOARD, LUDO_MIN_AREA } from '../src/features/games/ludo/fit'
import { createdOnLabel } from '../src/features/groups/createdOn'
import { rMiscStrings } from '../src/core/i18n/extra/r1116Misc'

let n = 0
const ok = (name: string) => { n++; console.log('  ✓ ' + name) }

// ---- 58: share sheet → "Share to…"
{
  assert.strictEqual(normalizeShare(null), null)
  assert.strictEqual(normalizeShare({ text: null, subject: null, files: [], skipped: 0 }), null)
  const s = normalizeShare({ text: '  https://exiwave.org  ', subject: 'ExiWave', files: [], skipped: 0 })!
  assert.deepStrictEqual(s, { files: [], text: 'ExiWave\nhttps://exiwave.org', skipped: 0, target: 'chat' })
  const f = normalizeShare({
    text: 'look', subject: null, skipped: 1,
    files: [
      { uri: 'file:///data/user/0/x/cache/shared-in/1-0-a.jpg', name: 'a.jpg', mime: 'IMAGE/JPEG', size: 1234 },
      { uri: 'file:///data/user/0/x/cache/shared-in/1-0-a.jpg', name: 'dup', mime: 'image/jpeg', size: 1 },
      { uri: 'content://evil/1', name: 'x', mime: 'image/png', size: 1 },
      { uri: 'file:///c/2-1-doc.pdf', name: '', mime: '', size: 'NaN' },
      7,
    ],
  })!
  assert.strictEqual(f.files.length, 2)
  assert.deepStrictEqual(f.files[0], { uri: 'file:///data/user/0/x/cache/shared-in/1-0-a.jpg', name: 'a.jpg', mime: 'image/jpeg', size: 1234 })
  assert.deepStrictEqual(f.files[1], { uri: 'file:///c/2-1-doc.pdf', name: '2-1-doc.pdf', mime: 'application/octet-stream', size: 0 })
  assert.strictEqual(f.text, 'look')
  assert.strictEqual(f.skipped, 1)
  // Only skipped items still reports (so the person learns why nothing came through).
  assert.deepStrictEqual(normalizeShare({ files: [], skipped: 2 }), { files: [], text: null, skipped: 2, target: 'chat' })
  // The "ExiConnect" share-sheet entry (activity-alias) → pick a business; anything else stays a chat share.
  assert.strictEqual(normalizeShare({ text: 'hi', files: [], skipped: 0, target: 'connect' })!.target, 'connect')
  assert.strictEqual(normalizeShare({ text: 'hi', files: [], skipped: 0, target: 'evil' })!.target, 'chat')
}
ok('native share results are validated: only our file:// copies, no duplicates, text + subject joined')
{
  let calls = 0
  const off = subscribePendingShare(() => { calls++ })
  setPendingShare({ files: [], text: 'hi', skipped: 0 })
  assert.strictEqual(getPendingShare()?.text, 'hi')
  setPendingShare(null)
  off()
  setPendingShare({ files: [], text: 'again', skipped: 0 })
  assert.strictEqual(calls, 2)
  setPendingShare(null)
}
ok('pending-share inbox notifies the Wave screen and clears')

// ---- 102: Ludo board fits the height left on screen
{
  // A typical 393 × ~700 dp phone: ~330 px left for the board between the banner and the players row.
  const cell = ludoCellFor(369, 330)
  assert.ok(ludoBoardHeight(cell) <= 330, 'board fits the height')
  assert.ok(cell * 15.9 <= 369, 'and the width')
  assert.strictEqual(cell, 20)
  // Wide but short (small phone / big font): height decides.
  assert.ok(ludoCellFor(400, 260) < ludoCellFor(400, 400))
  assert.ok(ludoBoardHeight(ludoCellFor(400, 260)) <= 260)
  // Tall but narrow: width decides, capped on tablets.
  assert.strictEqual(ludoCellFor(300, 2000), Math.floor(300 / 15.9))
  assert.strictEqual(ludoCellFor(2000, 2000), Math.floor(LUDO_MAX_BOARD / 15.9))
  // Never smaller than the minimum (the page scrolls instead), and the area keeps that much room.
  assert.strictEqual(ludoCellFor(100, 50), LUDO_MIN_CELL)
  assert.strictEqual(LUDO_MIN_AREA, ludoBoardHeight(LUDO_MIN_CELL))
}
ok('Ludo cell size is limited by width AND height, with a minimum')

// ---- 104: group created date
{
  const d = new Date(2023, 8, 12, 10, 24)
  assert.strictEqual(createdOnLabel(d), '12 Sep 2023, 10:24 AM')
  assert.strictEqual(createdOnLabel(new Date(2025, 0, 3, 0, 5)), '3 Jan 2025, 12:05 AM')
  assert.strictEqual(createdOnLabel(new Date(2025, 11, 31, 12, 0)), '31 Dec 2025, 12:00 PM')
  assert.strictEqual(createdOnLabel(new Date(2025, 5, 1, 23, 59).toISOString()), '1 Jun 2025, 11:59 PM')
  assert.strictEqual(createdOnLabel(undefined), null)
  assert.strictEqual(createdOnLabel('not a date'), null)
  assert.strictEqual(rMiscStrings.en['rmisc.group.createdOn'].replace('{date}', createdOnLabel(d)!), 'Created on 12 Sep 2023, 10:24 AM')
}
ok('"Created on 12 Sep 2023, 10:24 AM" in local time; nothing for a missing date')

// ---- 43, 61, 62: exact wording; every language complete
{
  const en = rMiscStrings.en
  assert.strictEqual(en['rmisc.game.leaveTitle'], 'Leave Game?')
  assert.strictEqual(en['rmisc.game.leaveBody'], 'Are you sure you want to leave this game? Your current match will end, and you will lose this game.')
  assert.strictEqual(en['rmisc.game.leaveBtn'], 'Leave Game')
  assert.strictEqual(en['rmisc.game.cancel'], 'Cancel')
  const keys = Object.keys(en)
  for (const lang of ['te', 'ta', 'hi'] as const) {
    const tr = rMiscStrings[lang]
    assert.deepStrictEqual(Object.keys(tr).sort(), [...keys].sort(), lang)
    for (const k of keys) {
      const v = tr[k as keyof typeof en]
      assert.ok(v && v.trim(), `${lang} ${k}`)
      if (en[k as keyof typeof en].includes('{date}')) assert.ok(v.includes('{date}'), `${lang} ${k} placeholder`)
      if (en[k as keyof typeof en].includes('{n}')) assert.ok(v.includes('{n}'), `${lang} ${k} placeholder`)
    }
  }
}
ok('tester wording is exact (Leave Game?) and te/ta/hi are complete')

console.log(`\nr1116-misc: ${n} checks passed`)
