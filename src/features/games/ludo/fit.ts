/**
 * Ludo board sizing (tester row 102: the whole game — board, dice, players, recent events, controls — fits the
 * screen without scrolling). The board takes whatever space is left after the fixed parts, limited by width
 * AND height. RN-free; tested in test/r1116-misc.test.ts.
 */
import { BOARD } from './geometry'

/** Wooden frame: ~0.42 cell of padding on each side (+ a little slack). */
export const LUDO_FRAME_CELLS = 0.9
/** Extra px under the board (the frame's raised bottom lip). */
export const LUDO_FRAME_LIP = 5
/** Never draw cells smaller than this (tokens stay tappable); below it the screen scrolls instead. */
export const LUDO_MIN_CELL = 13
/** Widest board we draw (tablets). */
export const LUDO_MAX_BOARD = 440

/** Cell size (px) for a board that fits in an `areaW` × `areaH` box. */
export function ludoCellFor(areaW: number, areaH: number): number {
  const span = BOARD + LUDO_FRAME_CELLS
  const byW = Math.min(Math.max(0, areaW), LUDO_MAX_BOARD) / span
  const byH = Math.max(0, areaH - LUDO_FRAME_LIP) / span
  return Math.max(LUDO_MIN_CELL, Math.floor(Math.min(byW, byH)))
}

/** Outer height of the framed board for a cell size. */
export function ludoBoardHeight(cell: number): number {
  return Math.ceil(cell * (BOARD + LUDO_FRAME_CELLS) + LUDO_FRAME_LIP)
}

/** The board area never shrinks below the smallest board (then the page scrolls rather than squash it). */
export const LUDO_MIN_AREA = ludoBoardHeight(LUDO_MIN_CELL)
