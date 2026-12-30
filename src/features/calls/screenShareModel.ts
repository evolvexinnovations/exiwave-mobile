/**
 * Screen sharing, viewer side and sharer side (TC-341 / TC-342, 1 Dec). Pure — tested in
 * test/r1201-qa337.test.ts.
 */

/** What the viewer's screen-share area shows. */
export type ShareView = 'connecting' | 'active' | 'paused' | 'reconnecting'

/**
 * - reconnecting: the call's media path is reconnecting, or the sharer's connection dropped (TC-140)
 * - paused:       the sharer's phone says the app they chose isn't on their screen (Android records black then)
 * - connecting:   the screen track is there but its size isn't known yet (no picture has been described)
 * - active:       the picture is flowing
 */
export function shareViewState(i: { hasSize: boolean; peerPaused: boolean; reconnecting: boolean; peerInterrupted: boolean }): ShareView {
  if (i.reconnecting || i.peerInterrupted) return 'reconnecting'
  if (i.peerPaused) return 'paused'
  if (!i.hasSize) return 'connecting'
  return 'active'
}

/**
 * The biggest box with the shared screen's aspect ratio that fits the area (fit-centre, never cropped or
 * stretched). Unknown size → the whole area (the renderer letterboxes inside it).
 */
export function fitBox(area: { width: number; height: number }, content: { width: number; height: number } | null | undefined): { width: number; height: number } {
  const aw = Math.max(0, area.width), ah = Math.max(0, area.height)
  if (!content || !(content.width > 0) || !(content.height > 0) || !aw || !ah) return { width: aw, height: ah }
  const r = content.width / content.height
  return aw / ah > r ? { width: Math.round(ah * r), height: ah } : { width: aw, height: Math.round(aw / r) }
}

/** The data-channel message telling the viewer whether the shared app is on screen: { t: 'share-vis', visible }. */
export function parseShareVis(p: Record<string, unknown> | null | undefined): boolean | null {
  if (!p || p.t !== 'share-vis' || typeof p.visible !== 'boolean') return null
  return p.visible
}

/** Native visibility ('visible' | 'hidden' | 'unknown') → is the share hidden? Unknown is never "hidden". */
export function captureHidden(v: string | null | undefined): boolean {
  return v === 'hidden'
}

/** The other person's screen track went away (they stopped, or Android ended it): say so once. */
export function shareJustStopped(prev: string | null | undefined, next: string | null | undefined): boolean {
  return prev === 'screen_share' && next !== 'screen_share'
}
