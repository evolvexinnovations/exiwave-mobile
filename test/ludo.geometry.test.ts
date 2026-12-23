import assert from 'node:assert'
import { BOARD, HOME_COLUMN, SAFE_INDICES, START_INDEX, TRACK, TRACK_LEN, cellFor, homeColumnSeatOf, startSeatOf, trackIndex } from '../src/features/games/ludo/geometry'

let passed = 0
function ok(name: string) { passed++; console.log('  ✓', name) }

// 1. track is 52 unique cells inside the board, all on the cross arms, each step adjacent to the previous
{
  assert.strictEqual(TRACK.length, TRACK_LEN)
  const seen = new Set<string>()
  for (let i = 0; i < TRACK.length; i++) {
    const [r, c] = TRACK[i]
    assert.ok(r >= 0 && r < BOARD && c >= 0 && c < BOARD, `cell ${i} inside board`)
    assert.ok((r >= 6 && r <= 8) || (c >= 6 && c <= 8), `cell ${i} on an arm`)
    assert.ok(!(r >= 6 && r <= 8 && c >= 6 && c <= 8), `cell ${i} not in the centre`)
    seen.add(`${r},${c}`)
    // Consecutive squares touch; the four turns around the centre square are diagonal ((6,5)→(5,6) …).
    const [pr, pc] = TRACK[(i + TRACK_LEN - 1) % TRACK_LEN]
    assert.strictEqual(Math.max(Math.abs(pr - r), Math.abs(pc - c)), 1, `step ${i} is one square`)
  }
  assert.strictEqual(seen.size, TRACK_LEN)
  const diagonals = TRACK.filter(([r, c], i) => { const [pr, pc] = TRACK[(i + TRACK_LEN - 1) % TRACK_LEN]; return pr !== r && pc !== c }).length
  assert.strictEqual(diagonals, 4, 'exactly four diagonal corner turns')
  ok('52-square track, contiguous, no repeats, no centre cells')
}

// 2. seat starts: 13 apart, at the documented cells
{
  assert.deepStrictEqual(cellFor(0, 0), { row: 6, col: 1, kind: 'track' })
  assert.deepStrictEqual(cellFor(1, 0), { row: 1, col: 8, kind: 'track' })
  assert.deepStrictEqual(cellFor(2, 0), { row: 8, col: 13, kind: 'track' })
  assert.deepStrictEqual(cellFor(3, 0), { row: 13, col: 6, kind: 'track' })
  for (let s = 0; s < 4; s++) assert.strictEqual(trackIndex(s, 0), START_INDEX[s])
  ok('start cells for all four seats')
}

// 3. relative 50 is the square just before each seat's home column entry
{
  const expectedTurnIn = [[7, 0], [0, 7], [7, 14], [14, 7]]
  for (let s = 0; s < 4; s++) {
    const c = cellFor(s, 50)
    assert.deepStrictEqual([c.row, c.col], expectedTurnIn[s], `seat ${s} turn-in`)
    const h = cellFor(s, 51)
    assert.strictEqual(Math.abs(h.row - c.row) + Math.abs(h.col - c.col), 1, `seat ${s} home column adjacent to turn-in`)
    assert.strictEqual(h.kind, 'home-column')
  }
  ok('pos 50 → turn-in square, pos 51 → first home-column square')
}

// 4. home columns: 5 coloured squares + the centre triangle, walking toward the centre; 57 = centre
{
  for (let s = 0; s < 4; s++) {
    assert.strictEqual(HOME_COLUMN[s].length, 6)
    for (let p = 51; p <= 56; p++) {
      const c = cellFor(s, p)
      assert.strictEqual(c.kind, 'home-column')
      assert.strictEqual(homeColumnSeatOf(c.row, c.col), s)
      if (p > 51) {
        const prev = cellFor(s, p - 1)
        assert.strictEqual(Math.abs(prev.row - c.row) + Math.abs(prev.col - c.col), 1)
      }
    }
    const last = cellFor(s, 56)
    assert.strictEqual(Math.abs(last.row - 7) + Math.abs(last.col - 7), 1, 'pos 56 touches the centre')
    assert.deepStrictEqual(cellFor(s, 57), { row: 7, col: 7, kind: 'home' })
  }
  ok('home columns and home')
}

// 5. safe squares: 4 starts + the star 8 squares after each start
{
  for (let s = 0; s < 4; s++) {
    assert.ok(SAFE_INDICES.has(trackIndex(s, 0) as number))
    assert.ok(SAFE_INDICES.has(trackIndex(s, 8) as number))
    assert.strictEqual(startSeatOf(START_INDEX[s]), s)
  }
  assert.strictEqual(SAFE_INDICES.size, 8)
  ok('eight safe squares')
}

// 6. base spots are inside the seat's own 6×6 corner and distinct per token
{
  const corner = [[0, 0], [0, 9], [9, 9], [9, 0]]
  for (let s = 0; s < 4; s++) {
    const spots = new Set<string>()
    for (let tk = 0; tk < 4; tk++) {
      const c = cellFor(s, -1, tk)
      assert.strictEqual(c.kind, 'base')
      assert.ok(c.row >= corner[s][0] && c.row < corner[s][0] + 6 && c.col >= corner[s][1] && c.col < corner[s][1] + 6, `seat ${s} token ${tk} in base`)
      spots.add(`${c.row},${c.col}`)
    }
    assert.strictEqual(spots.size, 4)
  }
  ok('base parking spots')
}

// 7. a token walking 0..50 for any seat never lands on another seat's home column
{
  for (let s = 0; s < 4; s++) for (let p = 0; p <= 50; p++) {
    const c = cellFor(s, p)
    assert.strictEqual(homeColumnSeatOf(c.row, c.col), -1, `seat ${s} pos ${p}`)
  }
  ok('track never crosses a home column')
}

console.log(`\nAll ${passed} Ludo geometry tests passed.`)
