import { useEffect, useRef } from 'react'
import { ScrollView, TextInput, View, Dimensions, type ScrollViewProps } from 'react-native'
import { useKeyboardInset } from './keyboard'
import { scrollToReveal } from './keyboardMath'

/**
 * 21 Dec (tester row 7: "Edit Profile — the Name / About field is hidden behind the keyboard"): on Android 15+
 * apps are edge-to-edge and the window no longer shrinks for the keyboard, so a plain ScrollView leaves the
 * field you're typing in underneath it. This one adds room for the keyboard at the bottom and scrolls the
 * focused field up just above the keyboard.
 */
export function KeyboardAwareScroll({ children, contentContainerStyle, ...rest }: ScrollViewProps & { children: React.ReactNode }) {
  const box = useRef<View | null>(null)
  const scroll = useRef<ScrollView | null>(null)
  const y = useRef(0)
  const { inset, onLayout } = useKeyboardInset(box)
  function reveal(kb: number) {
    const input = TextInput.State.currentlyFocusedInput?.() as unknown as View | null
    if (!input?.measureInWindow) return
    input.measureInWindow((_x, top, _w, height) => {
      const by = scrollToReveal({ fieldTop: top, fieldHeight: height, windowHeight: Dimensions.get('window').height, keyboard: kb, margin: 24 })
      if (by > 0) scroll.current?.scrollTo({ y: y.current + by, animated: true })
    })
  }
  useEffect(() => {
    if (inset <= 0) return
    // Let the padding lay out first, then bring the field into view.
    const h = setTimeout(() => reveal(inset), 60)
    return () => clearTimeout(h)
  }, [inset])
  return (
    <View ref={box} onLayout={onLayout} style={{ flex: 1 }}>
      <ScrollView ref={scroll} keyboardShouldPersistTaps="handled" scrollEventThrottle={16} {...rest}
        onScroll={(e) => { y.current = e.nativeEvent.contentOffset.y; rest.onScroll?.(e) }}
        contentContainerStyle={[contentContainerStyle, { paddingBottom: inset + 24 }]}>
        {children}
      </ScrollView>
    </View>
  )
}
