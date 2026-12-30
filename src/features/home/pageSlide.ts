import { Animated } from 'react-native'

/**
 * The horizontal position of the home screen's content under the top tabs (Chats | Status | Groups | Circle).
 * The home screen's swipe drives it; the brand bar, the top tabs and the bottom navigation stay still
 * (3 Dec owner request — TC-222/223 used to move the whole page). 0 = at rest.
 */
export const pageSlideX = new Animated.Value(0)

/** Put the page back at rest (another tab opened, the screen lost focus mid-swipe). */
export function resetPageSlide(): void {
  pageSlideX.stopAnimation()
  pageSlideX.setValue(0)
}
