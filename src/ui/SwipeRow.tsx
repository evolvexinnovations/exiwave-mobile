import { useEffect, useRef, useState, type ReactNode } from 'react'
import { View, Animated, PanResponder } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { isHorizontalSwipe, rowSwipeAction, ROW_SWIPE_AT } from './swipeModel'

/**
 * A list row that can be swiped: right → `onRight` (e.g. call back), left → `onLeft` (e.g. delete). The action's
 * icon shows behind the row while dragging; the row springs back either way. Taps and vertical scrolling are
 * untouched (only a clearly sideways drag is taken).
 */
export function SwipeRow({ children, onRight, onLeft, rightIcon, leftIcon, rightColor = '#22C55E', leftColor = '#EF4444', disabled }: {
  children: ReactNode; onRight?: () => void; onLeft?: () => void
  rightIcon?: keyof typeof Ionicons.glyphMap; leftIcon?: keyof typeof Ionicons.glyphMap; rightColor?: string; leftColor?: string; disabled?: boolean
}) {
  // Latest handlers for the gesture callbacks (read only inside the gesture, never while drawing).
  const cb = useRef({ onRight, onLeft, disabled })
  useEffect(() => { cb.current = { onRight, onLeft, disabled } }, [onRight, onLeft, disabled])
  const [x] = useState(() => new Animated.Value(0))
  // eslint-disable-next-line react-hooks/refs -- the refs are read only inside gesture callbacks, never during render
  const [pan] = useState(() => PanResponder.create({
    onMoveShouldSetPanResponder: (_e, g) => !cb.current.disabled && isHorizontalSwipe(g.dx, g.dy) && (g.dx > 0 ? !!cb.current.onRight : !!cb.current.onLeft),
    onPanResponderMove: (_e, g) => x.setValue(Math.max(-140, Math.min(140, g.dx))),
    onPanResponderRelease: (_e, g) => {
      const a = rowSwipeAction(g.dx)
      Animated.spring(x, { toValue: 0, useNativeDriver: false, friction: 7 }).start()
      if (a === 'right') cb.current.onRight?.()
      if (a === 'left') cb.current.onLeft?.()
    },
    onPanResponderTerminate: () => Animated.spring(x, { toValue: 0, useNativeDriver: false }).start(),
    onPanResponderTerminationRequest: () => true,
  }))
  const rightOpacity = x.interpolate({ inputRange: [0, ROW_SWIPE_AT], outputRange: [0, 1], extrapolate: 'clamp' })
  const leftOpacity = x.interpolate({ inputRange: [-ROW_SWIPE_AT, 0], outputRange: [1, 0], extrapolate: 'clamp' })
  return (
    <View collapsable={false}>
      {onRight && rightIcon && (
        <Animated.View pointerEvents="none" style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: 140, backgroundColor: rightColor, opacity: rightOpacity, justifyContent: 'center', paddingLeft: 24 }}>
          <Ionicons name={rightIcon} size={24} color="#fff" />
        </Animated.View>
      )}
      {onLeft && leftIcon && (
        <Animated.View pointerEvents="none" style={{ position: 'absolute', right: 0, top: 0, bottom: 0, width: 140, backgroundColor: leftColor, opacity: leftOpacity, justifyContent: 'center', alignItems: 'flex-end', paddingRight: 24 }}>
          <Ionicons name={leftIcon} size={24} color="#fff" />
        </Animated.View>
      )}
      <Animated.View {...pan.panHandlers} style={{ transform: [{ translateX: x }] }}>{children}</Animated.View>
    </View>
  )
}
