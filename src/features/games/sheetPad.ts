/**
 * Padding for the full-screen game sheets (Play with Friends, Play solo, Challenge, Invite more) — tester row 38
 * (23 Nov): the header slid under the status bar and Start under the navigation bar. RN-free so it can be tested.
 * Android draws the sheet edge-to-edge, so it pads by the bars measured INSIDE the sheet; an iOS page sheet already
 * sits below the status bar, so only the home indicator is padded there. Never less than 8 dp at the bottom.
 */
export function sheetPadding(os: string, insets: { top: number; bottom: number }): { paddingTop: number; paddingBottom: number } {
  const top = os === 'android' ? Math.max(0, insets.top) : 0
  return { paddingTop: top, paddingBottom: Math.max(8, insets.bottom) }
}
