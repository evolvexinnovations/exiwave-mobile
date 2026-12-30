import { useEffect, useRef, useState, type RefObject } from 'react'
import { AppState, Dimensions, Keyboard, Platform, findNodeHandle, type KeyboardEvent, type View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { ExiCalls } from '../../../modules/exi-calls'
import { keyboardTop, coveredBy } from './qa1109Model'

/**
 * Android keyboard inset for screens with a message box at the bottom (chat, broadcast, channel, status text,
 * forms): keeps the box right above the keyboard. Used by every such screen through this one hook.
 *
 * The app is edge-to-edge (React Native 0.86, Android 15+): the window no longer shrinks for the keyboard
 * (`softwareKeyboardLayoutMode: 'resize'` is ignored), so the container pads itself by exactly what the keyboard
 * covers — 0 on phones where the window did shrink, so there is never double padding.
 *
 * TC-297 root cause: the keyboard height came only from React Native's keyboard events. On some phones those report
 * the bottom of the screen as the keyboard top and a height without the navigation bar, or arrive before the
 * keyboard has finished opening, or don't come again when the keyboard changes height (emoji keyboard, suggestion
 * strip) — and the message box stayed (partly) behind the keyboard, as seen in broadcast lists. Now the keyboard's
 * real size is read from the window's IME insets (what Android itself lays out edge-to-edge apps with) and watched
 * while the screen is open, so opening, resizing and closing the keyboard are all followed. Phones/builds that
 * can't report insets fall back to the old event-based calculation.
 *
 * iOS: 0 (KeyboardAvoidingView handles it there).
 */
/**
 * `ownWindow` (TC-348): the screen is a React Native Modal — its own Android window, the one the keyboard types
 * into. The activity's insets know nothing about that window's keyboard (the status text editor's lines slid behind
 * the keyboard), so the insets of the view's own window are read instead (asynchronously, on the main thread).
 */
export function useComposerKeyboardInset(ref: RefObject<View | null>, opts?: { ownWindow?: boolean }): { inset: number; onLayout: () => void } {
  const ownWindow = !!opts?.ownWindow
  const [inset, setInset] = useState(0)
  const insets = useSafeAreaInsets()
  const bottomInset = useRef(insets.bottom)
  useEffect(() => { bottomInset.current = insets.bottom }, [insets.bottom])
  const kb = useRef<{ screenY?: number; height?: number } | null>(null)
  const insetRef = useRef(0)
  const apply = (next: number) => { if (Math.abs(next - insetRef.current) > 1) { insetRef.current = next; setInset(next) } }
  const fromEvents = (): number | null => {
    const e = kb.current
    return e ? keyboardTop(e, Dimensions.get('screen').height, bottomInset.current) : null
  }
  const place = (node: View, top: number | null) => {
    if (top == null) { apply(0); return }
    // The container is flex:1 and the inset is its paddingBottom, so its bottom edge does not move.
    node.measureInWindow((_x, y, _w, h) => apply(coveredBy(y + h, top)))
  }
  const measure = () => {
    const node = ref.current
    if (!node) return
    if (ownWindow && Platform.OS === 'android') {
      const tag = findNodeHandle(node)
      if (tag == null) { place(node, fromEvents()); return }
      void ExiCalls.imeTopDpFor(tag).then((v) => {
        const n = ref.current
        if (!n) return
        place(n, typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : fromEvents())
      }, () => { const n = ref.current; if (n) place(n, fromEvents()) })
      return
    }
    const native = imeTop()
    place(node, native >= 0 ? native : fromEvents())
  }
  const measureRef = useRef(measure)
  useEffect(() => { measureRef.current = measure })
  useEffect(() => {
    if (Platform.OS !== 'android') return
    const run = () => measureRef.current()
    const timers: ReturnType<typeof setTimeout>[] = []
    const clear = () => { while (timers.length) clearTimeout(timers.pop()!) }
    const show = Keyboard.addListener('keyboardDidShow', (e: KeyboardEvent) => {
      kb.current = { screenY: e.endCoordinates.screenY, height: e.endCoordinates.height }
      clear()
      // The keyboard may still be animating: measure now and again as it settles.
      run(); for (const ms of [120, 300, 600]) timers.push(setTimeout(run, ms))
    })
    const hide = Keyboard.addListener('keyboardDidHide', () => {
      kb.current = null
      clear()
      run(); timers.push(setTimeout(run, 200))
    })
    // The window's IME insets, watched while this screen is open (also catches height changes and phones that
    // don't send keyboard events). A Modal's own window is polled directly (the shared watcher reads the activity).
    let off: () => void
    if (ownWindow) {
      const id = setInterval(() => { if (AppState.currentState === 'active') run() }, IME_POLL_MS)
      off = () => clearInterval(id)
    } else off = watchIme(run)
    return () => { show.remove(); hide.remove(); clear(); off() }
  }, [ownWindow])
  return { inset, onLayout: measure }
}

// ---- one shared watcher of the keyboard insets for all mounted screens

function imeTop(): number {
  if (Platform.OS !== 'android') return -1
  const v = ExiCalls.imeTopDp()
  return typeof v === 'number' && Number.isFinite(v) ? v : -1
}

const IME_POLL_MS = 150
const listeners = new Set<() => void>()
let timer: ReturnType<typeof setInterval> | null = null
let last = -2
function tick() {
  const v = imeTop()
  if (v < 0) { stop(); return } // this build/phone can't report insets: keyboard events only
  if (Math.abs(v - last) < 0.5) return
  last = v
  listeners.forEach((l) => { try { l() } catch { /* a screen going away */ } })
}
function start() { if (!timer && AppState.currentState === 'active') timer = setInterval(tick, IME_POLL_MS) }
function stop() { if (timer) { clearInterval(timer); timer = null } }
let appSub: { remove: () => void } | null = null
function watchIme(l: () => void): () => void {
  if (imeTop() < 0) return () => {}
  listeners.add(l)
  if (!appSub) appSub = AppState.addEventListener('change', (s) => { if (s === 'active' && listeners.size) start(); else stop() })
  start()
  return () => {
    listeners.delete(l)
    if (listeners.size === 0) { stop(); last = -2; appSub?.remove(); appSub = null }
  }
}
