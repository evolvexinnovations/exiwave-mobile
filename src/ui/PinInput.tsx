import { useEffect, useRef } from 'react'
import { Keyboard, Platform, StyleSheet, TextInput, View } from 'react-native'
import { Txt } from './components'
import { useTheme } from './theme'

/**
 * Six boxes with one invisible numeric field laid OVER them (OTP-style). Digits show as dots unless `reveal`.
 *
 * The field covers the boxes (instead of being a hidden 1×1 view) because some Android phones (vivo/iQOO,
 * seen 25 Nov on the weekly PIN screen) never open the keyboard for a tiny invisible field — especially
 * inside a full-screen Modal, where autoFocus runs before the window can take the keyboard. A tap on any
 * box is now a tap on the field itself, and focus is retried once the screen has settled.
 */
export function PinInput({ value, onChange, length = 6, autoFocus = true, reveal = false, label }: { value: string; onChange: (v: string) => void; length?: number; autoFocus?: boolean; reveal?: boolean; label?: string }) {
  const t = useTheme()
  const input = useRef<TextInput>(null)

  // Modals attach their window a moment after mount: focus again then, so the keyboard comes up by itself.
  useEffect(() => {
    if (!autoFocus) return
    const timers = [150, 450].map((ms) => setTimeout(() => focusInput(), ms))
    return () => timers.forEach(clearTimeout)
  }, [autoFocus])

  function focusInput() {
    const el = input.current
    if (!el) return
    // Already focused but the keyboard was dismissed (back button): blur/focus makes Android show it again.
    if (el.isFocused() && Platform.OS === 'android' && !Keyboard.isVisible()) {
      el.blur()
      setTimeout(() => input.current?.focus(), 50)
      return
    }
    el.focus()
  }

  return (
    <View>
      <View style={{ flexDirection: 'row', gap: 10 }} pointerEvents="none">
        {Array.from({ length }).map((_, i) => {
          const filled = i < value.length
          const active = i === value.length
          return (
            <View key={i} style={{ flex: 1, height: 56, borderRadius: t.radius.md, backgroundColor: t.colors.surface, borderWidth: active ? 2 : StyleSheet.hairlineWidth, borderColor: active ? t.colors.primary : t.colors.border, alignItems: 'center', justifyContent: 'center' }}>
              <Txt size="xxl" weight="700">{filled ? (reveal ? value[i] : '•') : ''}</Txt>
            </View>
          )
        })}
      </View>
      <TextInput
        ref={input}
        value={value}
        onChangeText={(v) => onChange(v.replace(/\D/g, '').slice(0, length))}
        onPressIn={focusInput}
        keyboardType="number-pad"
        inputMode="numeric"
        autoFocus={autoFocus}
        maxLength={length}
        secureTextEntry={!reveal}
        caretHidden
        contextMenuHidden
        autoComplete="off"
        importantForAutofill="no"
        showSoftInputOnFocus
        accessibilityLabel={label}
        // Covers the boxes but draws nothing: transparent text and background (opacity 0 views can be skipped
        // by Android's touch/IME handling, so keep it "visible" with a near-zero opacity instead).
        style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, color: 'transparent', backgroundColor: 'transparent', opacity: 0.015, fontSize: 1 }}
      />
    </View>
  )
}
