import { useRef, type ReactNode } from 'react'
import { Modal, View, ScrollView, Pressable, KeyboardAvoidingView, Platform, StyleSheet } from 'react-native'
import { useTheme } from '../../ui/theme'
import { useKeyboardInset } from '../../ui/keyboard'

/**
 * A bottom-sheet form (create channel, add channel admin…) that stays above the keyboard.
 *
 * Why the old sheets hid their inputs: they used KeyboardAvoidingView with `behavior: undefined` on Android,
 * relying on the window resizing for the keyboard. RN 0.86 apps (and their Modals) run edge-to-edge, where the
 * window no longer resizes, so the sheet — pinned to the bottom — sat under the keyboard. Here the container
 * measures how much of it the keyboard covers (useKeyboardInset: 0 when the window did resize, so there's never
 * double padding) and pads by exactly that; the content scrolls when the sheet is taller than the room left.
 * iOS keeps KeyboardAvoidingView 'padding'. statusBarTranslucent makes the modal window full-screen so its
 * coordinates match the keyboard's screen coordinates.
 */
export function KeyboardSheet({ visible, onClose, children }: { visible: boolean; onClose: () => void; children: ReactNode }) {
  const t = useTheme()
  const ref = useRef<View>(null)
  const { inset, onLayout } = useKeyboardInset(ref)
  return (
    <Modal visible={visible} transparent animationType="slide" statusBarTranslucent onRequestClose={onClose}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
        <View ref={ref} onLayout={onLayout} style={{ flex: 1, justifyContent: 'flex-end', backgroundColor: t.colors.overlay, paddingTop: 48, paddingBottom: inset }}>
          <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityElementsHidden importantForAccessibility="no" />
          <ScrollView style={{ flexGrow: 0 }} keyboardShouldPersistTaps="handled" bounces={false}
            contentContainerStyle={{ backgroundColor: t.colors.card, borderTopLeftRadius: 22, borderTopRightRadius: 22, padding: t.spacing.lg, paddingBottom: t.spacing.lg + (inset > 0 ? 0 : 16), gap: 12 }}>
            {children}
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  )
}
