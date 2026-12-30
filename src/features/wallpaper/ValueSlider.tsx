import { useEffect, useMemo, useRef, useState } from 'react'
import { View, PanResponder, type LayoutChangeEvent, type GestureResponderEvent } from 'react-native'

/**
 * A plain 0–1 slider (no extra library): tap or drag anywhere on the track. Reports values while
 * dragging; `value` stays the source of truth.
 */
export function ValueSlider({ value, onChange, color, trackColor, label }: { value: number; onChange: (v: number) => void; color: string; trackColor: string; label: string }) {
  const [w, setW] = useState(0)
  const width = useRef(0)
  const cb = useRef(onChange)
  useEffect(() => { cb.current = onChange })
  const startX = useRef(0)
  const emit = (x: number) => { if (width.current > 0) cb.current(Math.max(0, Math.min(1, x / width.current))) }
  // eslint-disable-next-line react-hooks/refs -- refs are read only inside gesture callbacks
  const pan = useMemo(() => PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onMoveShouldSetPanResponder: () => true,
    onPanResponderTerminationRequest: () => false,
    // locationX is only reliable when the finger lands; after that follow the finger's movement.
    onPanResponderGrant: (e: GestureResponderEvent) => { startX.current = e.nativeEvent.locationX; emit(startX.current) },
    onPanResponderMove: (_e, g) => emit(startX.current + g.dx)
  }), [])
  const v = Math.max(0, Math.min(1, value))
  return (
    <View accessibilityRole="adjustable" accessibilityLabel={label} accessibilityValue={{ min: 0, max: 100, now: Math.round(v * 100) }}
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
      onAccessibilityAction={(e) => onChange(Math.max(0, Math.min(1, v + (e.nativeEvent.actionName === 'increment' ? 0.1 : -0.1))))}
      onLayout={(e: LayoutChangeEvent) => { width.current = e.nativeEvent.layout.width; setW(e.nativeEvent.layout.width) }}
      style={{ height: 36, justifyContent: 'center' }} {...pan.panHandlers}>
      <View pointerEvents="none" style={{ height: 4, borderRadius: 2, backgroundColor: trackColor }}>
        <View style={{ width: `${v * 100}%`, height: 4, borderRadius: 2, backgroundColor: color }} />
      </View>
      <View pointerEvents="none" style={{ position: 'absolute', left: Math.max(0, v * w - 11), width: 22, height: 22, borderRadius: 11, backgroundColor: '#fff', borderWidth: 3, borderColor: color }} />
    </View>
  )
}
