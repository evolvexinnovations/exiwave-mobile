/**
 * The headline of a "Recent matches" row (phone, 1 Dec: "You won! · Sudoku · Solo · Score 0" while Wins said 0).
 * A solo game has nobody to beat — it always ranks 1st — so it reads "Finished", never "You won!", and a score of
 * 0 is not shown. Pure; tested in test/r1201-qa348.test.ts.
 */
export type RecentHeadline = 'won' | 'draw' | 'place' | 'finished'

export function recentHeadline(o: { game: string; rank: number; myScore: number | null; solo: boolean }): RecentHeadline {
  if (o.solo) return 'finished'
  // Chess: a draw ranks both players 1st with score 0 (contract §4); only score 1 is a win.
  if (o.game === 'CHESS' && o.rank === 1 && o.myScore === 0) return 'draw'
  if (o.rank === 1) return 'won'
  return o.rank > 0 ? 'place' : 'finished'
}

/** Show "· Score N" on the row? Not for chess (win/draw says it), and not a solo 0. */
export function showRecentScore(o: { game: string; myScore: number | null; solo: boolean }): boolean {
  if (o.myScore == null || o.game === 'CHESS') return false
  return !(o.solo && o.myScore === 0)
}
