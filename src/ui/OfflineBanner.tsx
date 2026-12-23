import { useEffect, useState } from 'react'
import { STRIP_HEIGHT, useStripInset } from './stripInset'
import { ActivityIndicator, Pressable, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Ionicons } from '@expo/vector-icons'
import { Txt } from './components'
import { useTheme } from './theme'
import { useNetT } from '../core/i18n/extra/net1130'
import { useConnectivity, checkInternet } from '../core/network/connectivity'
import { noticeForm, CARD_AUTO_COLLAPSE_MS } from '../core/network/connectivityModel'

const OFFLINE = '#B45309'   // the amber ExiWave already used for "offline"
const BACK = '#15803D'

/**
 * The offline notice (TC-09), driven only by the central connectivity manager (core/network/connectivity).
 * Mounted at the root, ABOVE the start-up loader too, so launching with no internet shows it straight away.
 *
 * - Offline: a card at the top — offline icon, "No Internet Connection", "Please check your internet
 *   connection and try again.", Retry and ✕. It never blocks the app: after a few seconds (or ✕) it shrinks
 *   to a slim "No internet connection" line that taps pass through, which stays while offline.
 * - Back online: a short green "Back online", then nothing. Data refreshes on its own.
 */
export function OfflineBanner() {
  const offline = useConnectivity((s) => s.offlineShown)
  const status = useConnectivity((s) => s.status)
  const shownAt = useConnectivity((s) => s.shownAt)
  const dismissed = useConnectivity((s) => s.dismissed)
  const backUntil = useConnectivity((s) => s.backUntil)
  const checking = useConnectivity((s) => s.checking)
  const dismiss = useConnectivity((s) => s.dismiss)
  const insets = useSafeAreaInsets()
  const t = useTheme()
  const tr = useNetT()
  const [now, setNow] = useState(() => Date.now())

  // Re-render when the card should collapse, and when "Back online" should go away.
  useEffect(() => {
    const due = offline && !dismissed && shownAt !== null ? shownAt + CARD_AUTO_COLLAPSE_MS : !offline && backUntil > 0 ? backUntil : 0
    if (!due) return
    const h = setTimeout(() => setNow(Date.now()), Math.max(0, due - Date.now()) + 30)
    return () => clearTimeout(h)
  }, [offline, dismissed, shownAt, backUntil])

  // `now` advances by the timer above (no clock reads during render).
  const form = noticeForm(offline, backUntil > now, dismissed, shownAt, now)
  // 3 Dec (phone test): the slim strip covered every screen's header (chat name, back button). While it shows,
  // screens move down by its height instead (Screen reads useStripInset).
  const slim = form === 'back' || form === 'strip'
  useEffect(() => { useStripInset.setState({ inset: slim ? STRIP_HEIGHT : 0 }) }, [slim])
  if (form === 'none') return null

  if (form === 'back' || form === 'strip') {
    const back = form === 'back'
    return (
      <View pointerEvents="none" accessibilityLiveRegion="polite" accessibilityRole="alert"
        style={{ position: 'absolute', top: 0, left: 0, right: 0, zIndex: 1000, elevation: 1000, paddingTop: insets.top, height: insets.top + STRIP_HEIGHT, paddingHorizontal: 16, backgroundColor: back ? BACK : OFFLINE, flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <Ionicons name={back ? 'cloud-done' : 'cloud-offline'} size={16} color="#fff" />
        <Txt size="sm" weight="700" color="#fff" style={{ flex: 1 }}>{back ? tr('net.back') : tr('net.strip')}</Txt>
      </View>
    )
  }

  return (
    <View pointerEvents="box-none" style={{ position: 'absolute', top: 0, left: 0, right: 0, zIndex: 1000, elevation: 1000, paddingTop: insets.top + 8, paddingHorizontal: 12 }}>
      <View accessibilityLiveRegion="assertive" accessibilityRole="alert"
        style={{ backgroundColor: t.colors.surface, borderRadius: 16, borderWidth: 1, borderColor: t.colors.border, borderLeftWidth: 4, borderLeftColor: OFFLINE, padding: 12, flexDirection: 'row', gap: 12, shadowColor: '#000', shadowOpacity: 0.2, shadowRadius: 8, shadowOffset: { width: 0, height: 3 }, elevation: 8 }}>
        <View style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: OFFLINE + '22', alignItems: 'center', justifyContent: 'center' }}>
          <Ionicons name="cloud-offline-outline" size={22} color={OFFLINE} />
        </View>
        <View style={{ flex: 1, gap: 2 }}>
          <Txt size="md" weight="700">{tr('net.title')}</Txt>
          <Txt size="sm" muted>{status === 'noInternet' ? tr('net.noInternetBody') : tr('net.body')}</Txt>
          <Pressable onPress={() => { void checkInternet(true) }} disabled={checking} accessibilityRole="button" accessibilityLabel={tr('net.retry')} hitSlop={8}
            style={{ alignSelf: 'flex-start', marginTop: 8, flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: t.colors.primary, borderRadius: 18, paddingHorizontal: 14, paddingVertical: 7, opacity: checking ? 0.7 : 1 }}>
            {checking ? <ActivityIndicator size="small" color={t.colors.primaryText} /> : <Ionicons name="refresh" size={15} color={t.colors.primaryText} />}
            <Txt size="sm" weight="700" color={t.colors.primaryText}>{checking ? tr('net.checking') : tr('net.retry')}</Txt>
          </Pressable>
        </View>
        <Pressable onPress={dismiss} accessibilityRole="button" accessibilityLabel={tr('net.dismiss')} hitSlop={10} style={{ padding: 2, alignSelf: 'flex-start' }}>
          <Ionicons name="close" size={20} color={t.colors.textMuted} />
        </Pressable>
      </View>
    </View>
  )
}
