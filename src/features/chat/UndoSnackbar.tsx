import { useEffect, useState } from 'react'
import { View, Pressable, Animated, Easing } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { Txt } from '../../ui/components'
import { useTheme } from '../../ui/theme'
import { useMessageStore } from './messageStore'
import { undoLabel, undoLeft } from './deleteUndoModel'
import { useC30T } from '../../core/i18n/extra/chat1130'

/**
 * "Message deleted for you · Undo" (TC-234). Shown in the chat the messages were deleted from, for the Undo
 * window, with a bar that runs down. Undo brings the same messages back in place; when the window ends the
 * deletion becomes final on this phone (the store does that, even if this chat was left meanwhile).
 */
export function UndoSnackbar({ chatKey }: { chatKey: string }) {
  const t = useTheme()
  const c30 = useC30T()
  const undo = useMessageStore((s) => s.deleteUndo)
  const undoHide = useMessageStore((s) => s.undoHide)
  const mine = undo && undo.key === chatKey ? undo : null
  const [bar] = useState(() => new Animated.Value(1))
  const [shown] = useState(() => new Animated.Value(0))
  useEffect(() => {
    if (!mine) { Animated.timing(shown, { toValue: 0, duration: 140, useNativeDriver: true }).start(); return }
    Animated.timing(shown, { toValue: 1, duration: 160, easing: Easing.out(Easing.quad), useNativeDriver: true }).start()
    bar.setValue(undoLeft(mine.until, Date.now(), mine.windowMs))
    Animated.timing(bar, { toValue: 0, duration: Math.max(0, mine.until - Date.now()), easing: Easing.linear, useNativeDriver: true }).start()
  }, [mine?.token]) // eslint-disable-line react-hooks/exhaustive-deps
  if (!mine) return null
  const text = undoLabel(mine.count) === 'one' ? c30('c30.del.one') : c30('c30.del.many', { n: mine.count })
  return (
    <Animated.View accessibilityLiveRegion="polite" style={{ position: 'absolute', left: 12, right: 12, bottom: 12, zIndex: 30, elevation: 30, opacity: shown, transform: [{ translateY: shown.interpolate({ inputRange: [0, 1], outputRange: [16, 0] }) }] }}>
      <View style={{ borderRadius: 14, backgroundColor: t.dark ? '#2A2740' : '#1F1B33', overflow: 'hidden', shadowColor: '#000', shadowOpacity: 0.3, shadowRadius: 10, shadowOffset: { width: 0, height: 4 } }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingLeft: 14, paddingRight: 6, paddingVertical: 6 }}>
          <Ionicons name="trash-outline" size={18} color="#fff" />
          <Txt color="#fff" weight="600" style={{ flex: 1 }} numberOfLines={1}>{text}</Txt>
          <Pressable onPress={() => { undoHide(mine.token) }} accessibilityRole="button" accessibilityLabel={c30('c30.del.undo')} hitSlop={8}
            style={({ pressed }) => [{ paddingHorizontal: 14, height: 38, borderRadius: 10, justifyContent: 'center' }, pressed && { backgroundColor: 'rgba(255,255,255,0.12)' }]}>
            <Txt weight="800" color="#C4B5FD">{c30('c30.del.undo').toUpperCase()}</Txt>
          </Pressable>
        </View>
        <Animated.View style={{ height: 3, backgroundColor: '#8B5CF6', transform: [{ scaleX: bar }], transformOrigin: 'left' }} />
      </View>
    </Animated.View>
  )
}
