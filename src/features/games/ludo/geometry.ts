/**
 * Standard 15×15 Ludo board geometry. Coordinates are (row, col) with row 0 at the TOP of the board.
 *
 *   seat 0 RED    base top-left     start cell (6,1)   home column row 7, cols 1..5 (entered from (7,0))
 *   seat 1 GREEN  base top-right    start cell (1,8)   home column col 7, rows 1..5 (entered from (0,7))
 *   seat 2 YELLOW base bottom-right start cell (8,13)  home column row 7, cols 13..9 (entered from (7,14))
 *   seat 3 BLUE   base bottom-left  start cell (13,6)  home column col 7, rows 13..9 (entered from (14,7))
 *
 * Tokens move clockwise along the 52-square outer track; seat starts are 13 squares apart. The
 * contract gives each token a position RELATIVE to its seat: -1 base, 0..50 track (51 squares, the
 * 52nd one before the start is never visited because the token turns into its home column), 51..56
 * home column (five squares + the coloured centre triangle), 57 home (centre). `cellFor` maps that to
 * an absolute cell; safe squares are the 4 start cells + the 4 stars (relative index 8 for each seat).
 */

export type CellKind = 'base' | 'track' | 'home-column' | 'home'
export interface Cell { row: number; col: number; kind: CellKind }

export const BOARD = 15
export const TRACK_LEN = 52
export const SEATS = 4
export const START_INDEX = [0, 13, 26, 39] as const

/** Absolute track, clockwise from seat 0's start (6,1). Index i → cell. */
export const TRACK: readonly (readonly [number, number])[] = (() => {
  const t: [number, number][] = []
  for (let c = 1; c <= 5; c++) t.push([6, c])      // 0..4   left arm, top row →
  for (let r = 5; r >= 0; r--) t.push([r, 6])      // 5..10  top arm, left col ↑
  t.push([0, 7], [0, 8])                           // 11,12  across the top →
  for (let r = 1; r <= 5; r++) t.push([r, 8])      // 13..17 top arm, right col ↓ (13 = green start)
  for (let c = 9; c <= 14; c++) t.push([6, c])     // 18..23 right arm, top row →
  t.push([7, 14], [8, 14])                         // 24,25  down the right ↓
  for (let c = 13; c >= 9; c--) t.push([8, c])     // 26..30 right arm, bottom row ← (26 = yellow start)
  for (let r = 9; r <= 14; r++) t.push([r, 8])     // 31..36 bottom arm, right col ↓
  t.push([14, 7], [14, 6])                         // 37,38  across the bottom ←
  for (let r = 13; r >= 9; r--) t.push([r, 6])     // 39..43 bottom arm, left col ↑ (39 = blue start)
  for (let c = 5; c >= 0; c--) t.push([8, c])      // 44..49 left arm, bottom row ←
  t.push([7, 0], [6, 0])                           // 50,51  up the left ↑ (50 = red's turn-in square)
  return t
})()

/** Home column cells per seat, in walking order (pos 51..55), then the centre triangle (pos 56). */
export const HOME_COLUMN: readonly (readonly (readonly [number, number])[])[] = [
  [[7, 1], [7, 2], [7, 3], [7, 4], [7, 5], [7, 6]],
  [[1, 7], [2, 7], [3, 7], [4, 7], [5, 7], [6, 7]],
  [[7, 13], [7, 12], [7, 11], [7, 10], [7, 9], [7, 8]],
  [[13, 7], [12, 7], [11, 7], [10, 7], [9, 7], [8, 7]]
]

/** Top-left corner (row, col) of each seat's 6×6 base. */
export const BASE_ORIGIN: readonly (readonly [number, number])[] = [[0, 0], [0, 9], [9, 9], [9, 0]]

/**
 * Four token parking spots inside a base, as fractional board coordinates of the spot CENTRE (the
 * base's inner square spans 1..5 cells from its corner, so spots sit at 2 and 4). Unlike track cells,
 * these are centres, not cell indices — see `pixelCenter`.
 */
export function baseSpot(seat: number, token: number): { row: number; col: number } {
  const [r0, c0] = BASE_ORIGIN[seat]
  const dr = token < 2 ? 2 : 4
  const dc = token % 2 === 0 ? 2 : 4
  return { row: r0 + dr, col: c0 + dc }
}

/** Pixel centre of a cell for a board drawn with square cells of `cellPx`. */
export function pixelCenter(cell: Cell, cellPx: number): { x: number; y: number } {
  if (cell.kind === 'base') return { x: cell.col * cellPx, y: cell.row * cellPx }
  if (cell.kind === 'home') {
    return { x: (cell.col + 0.5) * cellPx, y: (cell.row + 0.5) * cellPx }
  }
  return { x: (cell.col + 0.5) * cellPx, y: (cell.row + 0.5) * cellPx }
}

/** Where a seat's finished tokens rest: inside its centre triangle, pulled toward its own side. */
export function homeRestCenter(seat: number, cellPx: number): { x: number; y: number } {
  const off = 0.55 * cellPx
  const c = 7.5 * cellPx
  const d = [[-off, 0], [0, -off], [off, 0], [0, off]][seat] ?? [0, 0]
  return { x: c + d[0], y: c + d[1] }
}

export const CENTER: Cell = { row: 7, col: 7, kind: 'home' }

/** Absolute track index of a seat-relative track position (0..50), or null when not on the track. */
export function trackIndex(seat: number, pos: number): number | null {
  if (pos < 0 || pos > 50) return null
  return (START_INDEX[seat] + pos) % TRACK_LEN
}

/**
 * Absolute board cell for a token. For `pos === -1` the base spot of `token` is returned (kind
 * 'base'); 0..50 the outer track; 51..56 the seat's home column (56 = the coloured centre triangle);
 * 57 (or anything beyond) the centre home.
 */
export function cellFor(seat: number, pos: number, token = 0): Cell {
  if (seat < 0 || seat >= SEATS || !Number.isFinite(pos)) return CENTER
  if (pos < 0) {
    const s = baseSpot(seat, Math.max(0, Math.min(3, token)))
    return { row: s.row, col: s.col, kind: 'base' }
  }
  if (pos <= 50) {
    const [row, col] = TRACK[trackIndex(seat, pos) as number]
    return { row, col, kind: 'track' }
  }
  if (pos <= 56) {
    const [row, col] = HOME_COLUMN[seat][pos - 51]
    return { row, col, kind: 'home-column' }
  }
  return CENTER
}

/** Safe squares (no captures): the four start squares and the four stars. Absolute track indices. */
export const SAFE_INDICES: ReadonlySet<number> = new Set([0, 13, 26, 39, 8, 21, 34, 47])
export const STAR_INDICES: ReadonlySet<number> = new Set([8, 21, 34, 47])

export function isSafeTrackIndex(i: number): boolean { return SAFE_INDICES.has(i) }
export function isStarTrackIndex(i: number): boolean { return STAR_INDICES.has(i) }
/** Seat whose start square this track index is, or -1. */
export function startSeatOf(i: number): number { return START_INDEX.indexOf(i as 0 | 13 | 26 | 39) }
/** Seat whose home column contains (row, col), or -1. */
export function homeColumnSeatOf(row: number, col: number): number {
  for (let s = 0; s < SEATS; s++) if (HOME_COLUMN[s].some(([r, c]) => r === row && c === col)) return s
  return -1
}

/** Seat colours (same hues in both themes; the board is a game surface, not UI chrome). */
export const SEAT_COLORS = ['#ED1C24', '#00A04A', '#FFD51C', '#26A6F2'] as const
export const SEAT_NAMES = ['red', 'green', 'yellow', 'blue'] as const
