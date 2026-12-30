import { useMemo, useRef, useState } from 'react'
import { View, Image, PanResponder } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { useTheme } from '../../ui/theme'
import { moveTrim, msAt, type Trim } from './editModel'

const STRIP_H = 52
const HANDLE_W = 18

/**
 * Thumbnail timeline with trim handles (rows 89, 97, 106): drag a handle to set the start/end, drag inside the
 * selection to slide it, tap anywhere to seek. The playhead shows where the preview is.
 */
export function VideoTimeline({ thumbs, durationMs, trim, maxMs, playheadMs, onTrim, onSeek, onDragEnd }: {
  thumbs: string[]; durationMs: number; trim: Trim; maxMs: number | null; playheadMs: number
  onTrim: (t: Trim, moved: 'start' | 'end' | 'window') => void; onSeek: (ms: number) => void; onDragEnd?: () => void
}) {
  const t = useTheme()
  const [w, setW] = useState(0)
  const inner = Math.max(1, w - HANDLE_W * 2)
  const latest = useRef({ trim, durationMs, maxMs, inner, onTrim, onSeek, onDragEnd })
  latest.current = { trim, durationMs, maxMs, inner, onTrim, onSeek, onDragEnd }

  const responders = useMemo(() => {
    const make = (which: 'start' | 'end' | 'window') => {
      let base = 0
      return PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderTerminationRequest: () => false,
        onPanResponderGrant: () => {
          const s = latest.current
          base = which === 'end' ? s.trim.endMs : s.trim.startMs
        },
        onPanResponderMove: (_e, g) => {
          const s = latest.current
          const ms = base + (g.dx / s.inner) * s.durationMs
          s.onTrim(moveTrim(s.trim, which, ms, s.durationMs, s.maxMs), which)
        },
        onPanResponderRelease: (e, g) => {
          const s = latest.current
          // A tap inside the selection seeks there (locationX is inside the selection box).
          if (which === 'window' && Math.abs(g.dx) < 4 && Math.abs(g.dy) < 4) {
            const startPx = s.durationMs > 0 ? (s.trim.startMs / s.durationMs) * s.inner : 0
            s.onSeek(msAt(startPx + e.nativeEvent.locationX, s.inner, s.durationMs))
          }
          s.onDragEnd?.()
        },
        onPanResponderTerminate: () => latest.current.onDragEnd?.()
      })
    }
    return { start: make('start'), end: make('end'), window: make('window') }
  }, [])

  const seekResponder = useMemo(() => PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onPanResponderGrant: (e) => {
      const s = latest.current
      s.onSeek(msAt(e.nativeEvent.locationX - HANDLE_W, s.inner, s.durationMs))
    }
  }), [])

  const x = (ms: number) => HANDLE_W + (durationMs > 0 ? (ms / durationMs) * inner : 0)
  const left = x(trim.startMs)
  const right = x(trim.endMs)
  const n = Math.max(1, thumbs.length)
  return (
    <View onLayout={(e) => setW(e.nativeEvent.layout.width)} style={{ height: STRIP_H + 8, justifyContent: 'center' }}>
      <View {...seekResponder.panHandlers} style={{ position: 'absolute', left: HANDLE_W, right: HANDLE_W, top: 4, height: STRIP_H, flexDirection: 'row', borderRadius: 6, overflow: 'hidden', backgroundColor: '#1F2433' }}>
        {thumbs.map((u, i) => <Image key={`${u}-${i}`} source={{ uri: u }} style={{ width: inner / n, height: STRIP_H }} resizeMode="cover" />)}
      </View>
      {w > 0 && (
        <>
          {/* outside the selection: dimmed */}
          <View pointerEvents="none" style={{ position: 'absolute', left: HANDLE_W, width: Math.max(0, left - HANDLE_W), top: 4, height: STRIP_H, backgroundColor: 'rgba(0,0,0,0.6)' }} />
          <View pointerEvents="none" style={{ position: 'absolute', left: right, width: Math.max(0, w - HANDLE_W - right), top: 4, height: STRIP_H, backgroundColor: 'rgba(0,0,0,0.6)' }} />
          <View {...responders.window.panHandlers} style={{ position: 'absolute', left, width: Math.max(0, right - left), top: 2, height: STRIP_H + 4, borderTopWidth: 3, borderBottomWidth: 3, borderColor: t.colors.primary }} />
          <View {...responders.start.panHandlers} hitSlop={{ left: 14, right: 6, top: 10, bottom: 10 }} accessibilityRole="adjustable"
            style={{ position: 'absolute', left: left - HANDLE_W, width: HANDLE_W, top: 2, height: STRIP_H + 4, backgroundColor: t.colors.primary, borderTopLeftRadius: 6, borderBottomLeftRadius: 6, alignItems: 'center', justifyContent: 'center' }}>
            <Ionicons name="chevron-back" size={14} color="#fff" />
          </View>
          <View {...responders.end.panHandlers} hitSlop={{ left: 6, right: 14, top: 10, bottom: 10 }} accessibilityRole="adjustable"
            style={{ position: 'absolute', left: right, width: HANDLE_W, top: 2, height: STRIP_H + 4, backgroundColor: t.colors.primary, borderTopRightRadius: 6, borderBottomRightRadius: 6, alignItems: 'center', justifyContent: 'center' }}>
            <Ionicons name="chevron-forward" size={14} color="#fff" />
          </View>
          <View pointerEvents="none" style={{ position: 'absolute', left: x(playheadMs) - 1.5, width: 3, top: 0, height: STRIP_H + 8, borderRadius: 2, backgroundColor: '#fff' }} />
        </>
      )}
    </View>
  )
}
