import { useEffect, useMemo, useState } from 'react'
import { Animated, Easing, View } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { Txt } from '../../ui/components'
import { useTheme } from '../../ui/theme'
import { typingDotLift } from './qa1109Model'
import { useQChatT } from '../../core/i18n/extra/qa1109Chat'

const SAMPLES = 24

/**
 * The other person's "typing…" bubble at the bottom of the conversation: three dots that rise one after
 * another (WhatsApp style). While someone records a voice message it shows a mic instead. In groups the
 * first name is shown above the dots.
 */
export function TypingBubble({ kind, name, onWallpaper, pillBg, pillText }: { kind: 'typing' | 'recording'; name?: string; onWallpaper?: boolean; pillBg?: string; pillText?: string }) {
  const t = useTheme()
  const q = useQChatT()
  const [phase] = useState(() => new Animated.Value(0))
  useEffect(() => {
    const loop = Animated.loop(Animated.timing(phase, { toValue: 1, duration: 1200, easing: Easing.linear, useNativeDriver: true }))
    loop.start()
    return () => loop.stop()
  }, [phase])
  const lifts = useMemo(() => [0, 1, 2].map((i) => {
    const inputRange = Array.from({ length: SAMPLES + 1 }, (_, k) => k / SAMPLES)
    return phase.interpolate({ inputRange, outputRange: inputRange.map((p) => -5 * typingDotLift(p, i)) })
  }), [phase])
  const dot = onWallpaper && pillText ? pillText : t.colors.textMuted
  const label = name ? q(kind === 'recording' ? 'qchat.typing.recordingA11y' : 'qchat.typing.a11y').replace('{name}', name) : q(kind === 'recording' ? 'qchat.typing.recordingSomeone' : 'qchat.typing.someone')
  return (
    <View accessible accessibilityRole="text" accessibilityLabel={label} accessibilityLiveRegion="polite"
      style={{ alignSelf: 'flex-start', marginTop: 6, marginBottom: 2 }}>
      {!!name && <Txt size="xs" weight="700" color={onWallpaper && pillText ? pillText : t.colors.primary} style={{ marginBottom: 2, marginLeft: 6 }}>{name}</Txt>}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5, height: 38, paddingHorizontal: 16, borderRadius: 18, borderBottomLeftRadius: 4,
        backgroundColor: onWallpaper && pillBg ? pillBg : t.colors.bubbleTheirs, borderWidth: onWallpaper ? 0 : 1, borderColor: t.colors.border }}>
        {kind === 'recording' && <Ionicons name="mic" size={15} color={t.colors.danger} style={{ marginRight: 2 }} />}
        {lifts.map((y, i) => (
          <Animated.View key={i} style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: dot, opacity: 0.85, transform: [{ translateY: y }] }} />
        ))}
      </View>
    </View>
  )
}
