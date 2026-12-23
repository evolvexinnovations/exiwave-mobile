import './setup'
import assert from 'node:assert'
import {
  colorChoices, seatsAtTable, seatStatus, iAmAway, robotChance, ludoPath, homeArrivals, diceSpot, canRollNow,
  ludoFitFor, ludoFixedHeight, stillMine, rankingMarks, LUDO_PICK_ORDER, LUDO_COLOR_KEYS, SEAT_CORNER, HOME_SPARKLE_MS, LUDO_STEP_MS
} from '../src/features/games/ludo/r1123Ludo'
import { cellFor } from '../src/features/games/ludo/geometry'
import { LUDO_MIN_CELL } from '../src/features/games/ludo/fit'
import { sheetPadding } from '../src/features/games/sheetPad'
import { r1123GamesStrings } from '../src/core/i18n/extra/r1123Games'
import { rMiscStrings } from '../src/core/i18n/extra/r1116Misc'

let n = 0
const ok = (name: string) => { n++; console.log('  ✓ ' + name) }

// ---- 112: lobby colours — Red, Green, Blue, Yellow; a taken colour is not available to others
const players = [
  { userId: 'me', seat: 0, left: false },
  { userId: 'bob', seat: 3, left: false },
  { userId: 'gone', seat: 1, left: true }
]
const ch = colorChoices(players, 'me')
assert.deepStrictEqual(ch.map((c) => c.key), ['red', 'green', 'blue', 'yellow'])
assert.deepStrictEqual(LUDO_PICK_ORDER.map((s) => LUDO_COLOR_KEYS[s]), ['red', 'green', 'blue', 'yellow'])
assert.strictEqual(ch[0].mine, true); assert.strictEqual(ch[0].free, false)
assert.strictEqual(ch[2].takenBy, 'bob'); assert.strictEqual(ch[2].free, false); assert.strictEqual(ch[2].mine, false)
assert.strictEqual(ch[1].free, true, 'a player who left does not hold a colour')
assert.strictEqual(ch[3].free, true)
ok('colour choices: mine / taken by someone else / free (leavers free their colour)')
assert.deepStrictEqual(seatsAtTable([{ seat: 3 }, { seat: 0 }]), [0, 3])
assert.deepStrictEqual(seatsAtTable([{ seat: 2 }], { tokens: { '0': [-1], '2': [-1] } } as never), [0, 2])
assert.deepStrictEqual(SEAT_CORNER, ['tl', 'tr', 'br', 'bl'])
ok('players sit at their own colour’s corner, any seats 0–3')

// ---- 113: statuses — not everyone "Waiting"; only the active player may roll; dice beside the roller's photo
const base = { turnSeat: 2, phase: 'ROLL' as const, finished: [] as number[], tokens: { '0': [57, 10, -1, -1], '2': [-1, -1, -1, -1], '3': [], '1': [-1, -1, -1, -1] } }
assert.strictEqual(seatStatus(base, 2, { left: false }).kind, 'turn')
const idle = seatStatus(base, 0, { left: false })
assert.strictEqual(idle.kind, 'idle'); assert.strictEqual(idle.home, 1); assert.strictEqual(idle.total, 4)
assert.strictEqual(seatStatus(base, 1, null).kind, 'empty')
assert.strictEqual(seatStatus({ ...base, finished: [1] }, 1, { left: false }).kind, 'finished')
assert.strictEqual(seatStatus({ ...base, finished: [1] }, 1, { left: false }).place, 1)
assert.strictEqual(seatStatus(base, 0, { left: true }).kind, 'left')
assert.strictEqual(seatStatus({ ...base, phase: 'DONE' }, 2, { left: false }).kind, 'idle')
const kinds = [0, 1, 2].map((s) => seatStatus(base, s, { left: false }).kind)
assert.ok(kinds.filter((k) => k === 'turn').length === 1, 'exactly one player is on turn')
ok('each player has their own status; exactly one is on turn')
assert.strictEqual(diceSpot(1, 0), 'avatar')
assert.strictEqual(diceSpot(0, 0), 'center')
assert.strictEqual(diceSpot(null, 0), null)
const room = { myTurn: true, mySeat: 2, state: 'PLAYING' as const }
assert.strictEqual(canRollNow(room, { turnSeat: 2, phase: 'ROLL' }, false), true)
assert.strictEqual(canRollNow(room, { turnSeat: 2, phase: 'ROLL' }, true), false, 'not while a request is in flight')
assert.strictEqual(canRollNow({ ...room, myTurn: false }, { turnSeat: 2, phase: 'ROLL' }, false), false)
assert.strictEqual(canRollNow({ ...room, mySeat: 1 }, { turnSeat: 2, phase: 'ROLL' }, false), false)
assert.strictEqual(canRollNow(room, { turnSeat: 2, phase: 'MOVE' }, false), false)
ok('my roll on the big centre dice, others beside their photo; only the active player can roll')

// ---- 114: step-by-step movement, Home pin + 1 s sparkle, Home count
assert.deepStrictEqual(ludoPath(10, 14), [11, 12, 13, 14])
assert.deepStrictEqual(ludoPath(-1, 0), [0])
assert.deepStrictEqual(ludoPath(53, 57), [54, 55, 56, 57])
assert.deepStrictEqual(ludoPath(30, -1), [-1], 'a capture goes straight back to base')
assert.deepStrictEqual(ludoPath(5, 5), [])
assert.strictEqual(ludoPath(48, 54).length, 6, 'a 6 walks six squares (track into the home column)')
// each step is a real, adjacent square for every seat
for (let seat = 0; seat < 4; seat++) {
  const steps = [44, ...ludoPath(44, 56)].map((p) => cellFor(seat, p))
  for (let i = 1; i < steps.length; i++) {
    const d = Math.abs(steps[i].row - steps[i - 1].row) + Math.abs(steps[i].col - steps[i - 1].col)
    assert.strictEqual(d, 1, `seat ${seat} step ${i} is one square`)
  }
}
assert.ok(6 * LUDO_STEP_MS <= 1000, 'a six walks in under a second')
ok('tokens walk the dice value one adjacent square at a time')
assert.deepStrictEqual(homeArrivals({ '0': [56, 10] }, { '0': [57, 10] }), { 0: 1 })
assert.deepStrictEqual(homeArrivals({ '0': [57, 10] }, { '0': [57, 12] }), {})
assert.deepStrictEqual(homeArrivals(null, { '0': [57] }), {})
assert.strictEqual(HOME_SPARKLE_MS, 1000)
ok('home arrivals detected (pin + 1-second sparkle), count from the server tokens')

// ---- 115: Away symbol, robot n of 5, elimination
const awayView = { ...base, turnSeat: 0, away: [0], robotTurns: { '0': 3 }, maxRobotTurns: 5 }
const a = seatStatus(awayView, 0, { left: false })
assert.strictEqual(a.kind, 'away'); assert.strictEqual(a.robotNow, true)
assert.deepStrictEqual(robotChance(a), { used: 3, left: 2, max: 5 })
assert.strictEqual(seatStatus({ ...awayView, turnSeat: 2 }, 0, { left: false }).robotNow, false)
assert.strictEqual(iAmAway(awayView, 0), true)
assert.strictEqual(iAmAway(awayView, 2), false)
const elim = { ...base, eliminated: [3], left: [3], tokensPer: 4 }
const e = seatStatus(elim, 3, { left: false })
assert.strictEqual(e.kind, 'eliminated'); assert.strictEqual(e.home, 0); assert.strictEqual(e.total, 4)
ok('away players show Away + robot n/5; eliminated players are marked and their tokens are gone')

// ---- 116: leaving removes the match from my lists; final ranking marks
const v = { state: 'PLAYING' as const, players: [{ userId: 'me', left: true }, { userId: 'bob', left: false }] } as never
assert.strictEqual(stillMine(v, 'me'), false)
assert.strictEqual(stillMine(v, 'bob'), true)
assert.strictEqual(stillMine(null, 'me'), false)
const marks = rankingMarks({ eliminated: [3] }, [{ userId: 'a', seat: 3, left: false }, { userId: 'b', seat: 1, left: true }, { userId: 'c', seat: 0, left: false }])
assert.deepStrictEqual(marks, { a: 'eliminated', b: 'left', c: null })
assert.strictEqual(rMiscStrings.en['rmisc.game.leaveTitle'], 'Leave Game?')
assert.strictEqual(rMiscStrings.en['rmisc.game.leaveBtn'], 'Leave Game')
ok('a match I left is not "mine" any more; ranking marks Eliminated / Left')

// ---- 37: the whole Ludo screen fits a 360×640 dp phone (status 24 + nav 48, header 72) without scrolling
for (const [w, h, top, bottom] of [[360, 640, 24, 48], [360, 640, 24, 16], [393, 851, 28, 24], [412, 915, 32, 48], [430, 932, 59, 34]]) {
  const f = ludoFitFor(w, h, { top, bottom }, 72)
  assert.ok(f.fits, `${w}x${h} fits`)
  assert.ok(f.cell >= LUDO_MIN_CELL)
  const used = 72 + ludoFixedHeight() + Math.ceil(f.cell * 15.9 + 5)
  assert.ok(used <= h - top - bottom, `${w}x${h}: ${used} <= ${h - top - bottom}`)
  assert.ok(f.cell * 15.9 <= w - 20, `${w}: board within the width`)
}
ok('Ludo fits 360×640 and larger phones without scrolling')

// ---- 38: game sheets clear the status and navigation bars
assert.deepStrictEqual(sheetPadding('android', { top: 24, bottom: 48 }), { paddingTop: 24, paddingBottom: 48 })
assert.deepStrictEqual(sheetPadding('android', { top: 0, bottom: 0 }), { paddingTop: 0, paddingBottom: 8 })
assert.deepStrictEqual(sheetPadding('ios', { top: 47, bottom: 34 }), { paddingTop: 0, paddingBottom: 34 })
ok('Play with Friends sheet is padded by the bars measured inside the sheet')

// ---- strings: every language has every key, real translations
const keys = Object.keys(r1123GamesStrings.en)
for (const lang of ['te', 'ta', 'hi'] as const) {
  const tr = r1123GamesStrings[lang] as Record<string, string>
  for (const k of keys) assert.ok(tr[k] && tr[k].trim().length > 0, `${lang} ${k}`)
  const same = keys.filter((k) => tr[k] === (r1123GamesStrings.en as Record<string, string>)[k])
  assert.ok(same.length === 0, `${lang} has untranslated: ${same.join(', ')}`)
}
ok('r1123Games strings complete in en, te, ta, hi')

console.log(`r1123-games: ${n} checks passed`)
