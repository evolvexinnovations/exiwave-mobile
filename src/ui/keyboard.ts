import type { RefObject } from 'react'
import type { View } from 'react-native'
import { useComposerKeyboardInset } from '../features/chat/composerKeyboard'
import { keyboardOverlap } from './keyboardMath'

export { keyboardOverlap }

/**
 * Android keyboard inset for a full-height screen container. Android 15+ apps run edge-to-edge, where the
 * window no longer shrinks for the keyboard (`softwareKeyboardLayoutMode: 'resize'` is ignored), so the
 * composer ended up under the keyboard. This measures the container against the keyboard's top edge and
 * returns exactly the covered height — 0 on phones that still resize the window, so there's never double
 * padding. Re-measures when the container's layout changes (call `onLayout` from the container). iOS: 0
 * (KeyboardAvoidingView handles it there).
 */
export function useKeyboardInset(ref: RefObject<View | null>): { inset: number; onLayout: () => void } {
  // Same as the chat composer's: also derives the keyboard top from its height, because on Android 15+
  // edge-to-edge RN reports the bottom of the screen as screenY (the old version padded by 0).
  return useComposerKeyboardInset(ref)
}
