import { useEffect, useRef, useState } from 'react'
import { Animated, View, TextInput, Pressable, Easing } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { LinearGradient } from 'expo-linear-gradient'
import { Txt, lineFactor } from '../../../ui/components'
import { EXI } from './exiTheme'
import { Bars } from './motion'

/**
 * The input row: a rounded field and one round button that is a microphone until there is text,
 * then becomes Send (the two icons cross-fade and the button gives a small press of acknowledgement).
 * While Exi listens, the field shows a five-bar waveform and the live transcript in place of the input.
 * 3 Dec (owner): while Exi is working on an answer or reading it aloud, that same button is a "running" button —
 * a spinning ring around a stop square — and tapping it stops Exi. (Before, a "Speaking… Stop" pill floated
 * over the conversation.)
 * 12 Dec (owner): compact redesign - a round "+" (add a photo) on the left, a 46 px navy pill with a subtle purple
 * border, a sparkle inside it that shows / hides prompt ideas, and the purple mic / send button on the right.
 */
export function InputBar({ value, onChangeText, onSend, onMic, onStopListening, onStopRunning, running, onFocus, listening, heard, busy, placeholder, listeningHint, labels, onAttach, attachDisabled, onIdeas, ideasOpen, inputRef }: {
  /** 18 Dec: lets "Edit" on a prompt put the cursor in the field. */
  inputRef?: React.Ref<TextInput>
  value: string
  onChangeText: (s: string) => void
  onSend: () => void
  onMic: () => void
  onStopListening: () => void
  /** Exi is thinking or speaking: the button stops it. */
  running?: boolean
  onStopRunning?: () => void
  onFocus?: () => void
  listening: boolean
  heard: string
  busy: boolean
  placeholder: string
  listeningHint: string
  labels: { speak: string; send: string; stop: string; stopRunning?: string; attach?: string; ideas?: string; ideasHide?: string }
  /** The "+" button: add a photo to the next question. */
  onAttach?: () => void
  attachDisabled?: boolean
  /** The sparkle in the field: show / hide prompt ideas. */
  onIdeas?: () => void
  ideasOpen?: boolean
}) {
  const hasText = value.trim().length > 0
  const [morph] = useState(() => new Animated.Value(hasText ? 1 : 0))
  const [pop] = useState(() => new Animated.Value(1))
  const first = useRef(true)
  useEffect(() => {
    if (first.current) { first.current = false; return } // no pop on first paint
    Animated.timing(morph, { toValue: hasText ? 1 : 0, duration: 180, easing: Easing.out(Easing.quad), useNativeDriver: true }).start()
    Animated.sequence([
      Animated.timing(pop, { toValue: 0.92, duration: 80, useNativeDriver: true }),
      Animated.spring(pop, { toValue: 1, friction: 5, tension: 160, useNativeDriver: true })
    ]).start()
  }, [hasText, morph, pop])
  // 3 Dec (phone): the text is cleared while the running button is up, so the mic/send button wasn't mounted
  // when it cross-faded and came back showing Send on an empty field. Put it in the right state on return.
  useEffect(() => {
    if (!running) { morph.setValue(hasText ? 1 : 0); pop.setValue(1) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [running])

  const fontSize = 15
  return (
    <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 8, paddingHorizontal: 10, paddingTop: 6, paddingBottom: 8 }}>
      {!!onAttach && (
        <Pressable onPress={onAttach} disabled={attachDisabled || listening} accessibilityRole="button" accessibilityLabel={labels.attach ?? labels.speak} accessibilityState={{ disabled: !!attachDisabled || listening }} hitSlop={4}
          style={({ pressed }) => [{ width: 40, height: 40, marginBottom: 3, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.08)', borderWidth: 1, borderColor: EXI.hairline, opacity: attachDisabled || listening ? 0.4 : pressed ? 0.7 : 1 }]}>
          <Ionicons name="add" size={22} color={EXI.text} />
        </Pressable>
      )}
      <View style={{ flex: 1, minHeight: 46, borderRadius: 23, backgroundColor: EXI.input, borderWidth: 1, borderColor: listening ? EXI.electric : ideasOpen ? EXI.borderStrong : EXI.border, paddingLeft: 16, paddingRight: 6, flexDirection: 'row', alignItems: 'center', gap: 6 }}>
        {listening ? (
          <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 44 }} accessibilityLiveRegion="polite">
            <Bars active color={EXI.electric} height={16} width={3} gap={3} />
            <Txt numberOfLines={2} color={heard ? EXI.text : EXI.faint} style={{ flexShrink: 1 }}>{heard || listeningHint}</Txt>
          </View>
        ) : (
          <TextInput ref={inputRef} value={value} onChangeText={onChangeText} placeholder={placeholder} placeholderTextColor={EXI.faint}
            multiline maxLength={4000} submitBehavior="blurAndSubmit" onSubmitEditing={onSend} returnKeyType="send" onFocus={onFocus}
            accessibilityLabel={placeholder} selectionColor={EXI.violet}
            style={{ flex: 1, color: EXI.text, fontSize, lineHeight: Math.round(fontSize * lineFactor()), paddingTop: 10, paddingBottom: 10, maxHeight: 110, textAlignVertical: 'center' }} />
        )}
        {!listening && !hasText && onIdeas && (
          <Pressable onPress={onIdeas} hitSlop={6} accessibilityRole="button" accessibilityLabel={ideasOpen ? (labels.ideasHide ?? labels.ideas) : labels.ideas} accessibilityState={{ expanded: !!ideasOpen }}
            style={({ pressed }) => [{ width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center', backgroundColor: ideasOpen ? 'rgba(139,92,246,0.22)' : 'transparent' }, pressed && { opacity: 0.6 }]}>
            <Ionicons name="sparkles-outline" size={20} color={ideasOpen ? EXI.text : EXI.violet} />
          </Pressable>
        )}
      </View>
      {listening ? (
        <Pressable onPress={onStopListening} accessibilityRole="button" accessibilityLabel={labels.stop}
          style={({ pressed }) => [{ width: 46, height: 46, borderRadius: 23, backgroundColor: EXI.danger, alignItems: 'center', justifyContent: 'center' }, pressed && { opacity: 0.8 }]}>
          <Ionicons name="stop" size={19} color="#fff" />
        </Pressable>
      ) : running && onStopRunning ? (
        <RunningButton onPress={onStopRunning} label={labels.stopRunning ?? labels.stop} />
      ) : (
        <Animated.View style={{ transform: [{ scale: pop }] }}>
          <Pressable onPress={hasText ? onSend : onMic} disabled={busy} accessibilityRole="button" accessibilityLabel={hasText ? labels.send : labels.speak} accessibilityState={{ disabled: busy }}
            style={({ pressed }) => [{ width: 46, height: 46, borderRadius: 23, overflow: 'hidden', opacity: busy ? 0.5 : pressed ? 0.85 : 1, shadowColor: EXI.violet, shadowOpacity: 0.6, shadowRadius: 10, shadowOffset: { width: 0, height: 2 }, elevation: 5 }]}>
            <LinearGradient colors={EXI.gradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
              <Animated.View style={{ position: 'absolute', opacity: morph.interpolate({ inputRange: [0, 1], outputRange: [1, 0] }), transform: [{ scale: morph.interpolate({ inputRange: [0, 1], outputRange: [1, 0.6] }) }] }}>
                <Ionicons name="mic" size={21} color="#fff" />
              </Animated.View>
              <Animated.View style={{ position: 'absolute', opacity: morph, transform: [{ scale: morph.interpolate({ inputRange: [0, 1], outputRange: [0.6, 1] }) }] }}>
                <Ionicons name="arrow-up" size={21} color="#fff" />
              </Animated.View>
            </LinearGradient>
          </Pressable>
        </Animated.View>
      )}
    </View>
  )
}

/** A stop square inside a ring that keeps turning while Exi works or speaks. */
export function RunningButton({ onPress, label }: { onPress: () => void; label: string }) {
  const [spin] = useState(() => new Animated.Value(0))
  useEffect(() => {
    const a = Animated.loop(Animated.timing(spin, { toValue: 1, duration: 900, easing: Easing.linear, useNativeDriver: true }))
    a.start()
    return () => a.stop()
  }, [spin])
  const rotate = spin.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] })
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label} hitSlop={4}
      style={({ pressed }) => [{ width: 46, height: 46, alignItems: 'center', justifyContent: 'center' }, pressed && { opacity: 0.75 }]}>
      <View style={{ position: 'absolute', width: 46, height: 46, borderRadius: 23, borderWidth: 3, borderColor: 'rgba(139,92,246,0.25)' }} />
      <Animated.View style={{ position: 'absolute', width: 46, height: 46, borderRadius: 23, borderWidth: 3, borderColor: 'transparent', borderTopColor: EXI.violet, borderRightColor: EXI.electric, transform: [{ rotate }] }} />
      <View style={{ width: 34, height: 34, borderRadius: 17, backgroundColor: EXI.surfaceSolid, alignItems: 'center', justifyContent: 'center' }}>
        <View style={{ width: 12, height: 12, borderRadius: 3, backgroundColor: EXI.violet }} />
      </View>
    </Pressable>
  )
}
