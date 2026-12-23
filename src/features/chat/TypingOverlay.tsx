import { useEffect, useState } from 'react'
import { Animated, Easing, View } from 'react-native'
import { Txt } from '../../ui/components'
import { useTheme } from '../../ui/theme'
import { TypingBubble } from './TypingBubble'
import { TYPING_HIDE_GRACE_MS } from './typingLabel'

export type TypingOverlayState = { kind: 'typing' | 'recording'; label: string | null } | null

/**
 * TC-260: the typing indicator floats over the bottom edge of the conversation (inside the message area, above the
 * composer — never over it), so it is visible wherever the list is scrolled. Before, it was a row of the inverted
 * list: scrolled up to older messages, it was off-screen.
 *
 * Shows at once; hides after a short grace and a fade, so STOP → TYPING in quick succession doesn't flicker it.
 * It never takes touches (pointerEvents none), so it can't block the list or the jump-to-latest button.
 */
export function TypingOverlay({ state, onWallpaper, pillBg, pillText }: { state: TypingOverlayState; onWallpaper?: boolean; pillBg?: string; pillText?: string }) {
  const t = useTheme()
  const [opacity] = useState(() => new Animated.Value(0))
  // Keep the last thing shown while it fades out (a render-time update, not an effect).
  const [last, setLast] = useState<NonNullable<TypingOverlayState> | null>(state)
  if (state && (state.kind !== last?.kind || state.label !== last?.label)) setLast(state)
  const on = !!state
  useEffect(() => {
    // 5 Dec (owner: "typing shows only after I drag the chat"): a native-driven fade on a just-mounted view is often
    // not applied on Android until the next layout pass (a drag). Driven from JS it shows at once (tiny view, cheap).
    const anim = on
      ? Animated.timing(opacity, { toValue: 1, duration: 140, easing: Easing.out(Easing.quad), useNativeDriver: false })
      : Animated.sequence([Animated.delay(TYPING_HIDE_GRACE_MS), Animated.timing(opacity, { toValue: 0, duration: 200, easing: Easing.in(Easing.quad), useNativeDriver: false })])
    anim.start()
    return () => anim.stop()
  }, [on, opacity])
  if (!last) return null
  return (
    <Animated.View pointerEvents="none" accessibilityElementsHidden={!on} importantForAccessibility={on ? 'auto' : 'no-hide-descendants'}
      style={{ position: 'absolute', left: 10, right: 72, bottom: 4, opacity, transform: [{ translateY: opacity.interpolate({ inputRange: [0, 1], outputRange: [6, 0] }) }] }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <TypingBubble kind={last.kind} onWallpaper={onWallpaper} pillBg={pillBg} pillText={pillText} />
        {!!last.label && (
          <View style={{ flexShrink: 1, marginTop: 4, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 10, backgroundColor: onWallpaper && pillBg ? pillBg : t.colors.surface }}>
            <Txt size="xs" weight="600" color={onWallpaper && pillText ? pillText : t.colors.primary} numberOfLines={1}>{last.label}</Txt>
          </View>
        )}
      </View>
    </Animated.View>
  )
}

/** Height reserved at the bottom of the list while the indicator shows, so it never hides the newest message. */
export const TYPING_OVERLAY_SPACE = 48
