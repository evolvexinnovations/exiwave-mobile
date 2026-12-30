import { useEffect, useMemo, useState } from 'react'
import { View, Pressable, AppState } from 'react-native'
import { useQuery } from '@tanstack/react-query'
import { useRouter } from 'expo-router'
import { Ionicons } from '@expo/vector-icons'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { Txt } from '../../ui/components'
import { useAppPrefs } from '../../core/prefs/appPrefs'
import { useTheme, FEATURE } from '../../ui/theme'
import { tint } from '../exi/ui/tint'
import { assistantApi } from '../../modules/assistant'
import { useR23MT } from '../../core/i18n/extra/r1123Misc'
import type { ImportantDateView } from '../../modules/types'
import { bannerLines, msUntilNextMidnight, dayKey, fill, type BannerLine, type DateLike } from './birthdayModel'

const CACHE_KEY = 'exiwave.r1123.importantDates'

/** Today's date (local), re-rendered at midnight while the app is open and whenever it comes forward. */
export function useToday(): Date {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null
    const arm = () => {
      if (timer) clearTimeout(timer)
      // Capped at an hour so a phone clock / time-zone change is picked up too.
      timer = setTimeout(() => { setNow(new Date()); arm() }, Math.min(msUntilNextMidnight(new Date()), 3600_000))
    }
    arm()
    const sub = AppState.addEventListener('change', (s) => { if (s === 'active') { setNow(new Date()); arm() } })
    return () => { if (timer) clearTimeout(timer); sub.remove() }
  }, [])
  return now
}

/** Saved dates: the live list (same query as Settings → Birthdays), else the copy kept on this phone. */
function useSavedDates(): DateLike[] {
  const q = useQuery({ queryKey: ['exi', 'dates'], queryFn: assistantApi.dates.list, staleTime: 10 * 60_000, retry: false })
  const [saved, setSaved] = useState<DateLike[] | null>(null)
  useEffect(() => {
    let alive = true
    AsyncStorage.getItem(CACHE_KEY).then((raw) => { if (alive && raw) { try { const v = JSON.parse(raw) as unknown; if (Array.isArray(v)) setSaved(v as DateLike[]) } catch { /* ignore */ } } }).catch(() => {})
    return () => { alive = false }
  }, [])
  useEffect(() => {
    if (!q.data) return
    const slim = q.data.map((d: ImportantDateView) => ({ id: d.id, label: d.label, relation: d.relation ?? null, month: d.month, day: d.day, year: d.year ?? null }))
    void AsyncStorage.setItem(CACHE_KEY, JSON.stringify(slim)).catch(() => {})
  }, [q.data])
  return (q.data as DateLike[] | undefined) ?? saved ?? []
}

/**
 * Home screen, under the greeting and the line of the day (tester row 42): from 00:00 to 23:59 on a saved
 * birthday — "Today Neetha is celebrating her birthday." Stays all day (it isn't the notification, so
 * dismissing that doesn't hide it). Other saved dates show as "Today: <label>". Tap → the dates list.
 */
export function BirthdayBanner() {
  const t = useTheme()
  const m = useR23MT()
  const router = useRouter()
  const now = useToday()
  const dates = useSavedDates()
  const day = dayKey(now)
  const enabled = useAppPrefs((s) => s.showBirthdayWishes)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const lines = useMemo(() => bannerLines(dates, now), [dates, day])
  if (!enabled || lines.length === 0) return null
  const shown = lines.slice(0, 3)
  const text = (l: BannerLine) => l.kind === 'birthday'
    ? fill(m(l.pronoun === 'her' ? 'r23m.bday.her' : l.pronoun === 'his' ? 'r23m.bday.his' : 'r23m.bday.their'), { name: l.name })
    : fill(m('r23m.bday.other'), { label: l.label })
  return (
    <Pressable onPress={() => router.push('/settings/dates')} accessibilityRole="button" accessibilityLabel={`${shown.map(text).join(' ')} ${m('r23m.bday.open')}`}
      style={({ pressed }) => [{ marginHorizontal: t.spacing.lg, marginTop: -t.spacing.xs, marginBottom: t.spacing.md }, pressed && { opacity: 0.85 }]}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10, paddingHorizontal: 12, borderRadius: 16, backgroundColor: tint(FEATURE.share, t.dark, t.dark ? 0.22 : 0.14), borderWidth: 1, borderColor: tint(FEATURE.share, t.dark, 0.45) }}>
        <View style={{ width: 36, height: 36, borderRadius: 12, backgroundColor: FEATURE.share, alignItems: 'center', justifyContent: 'center' }}>
          <Ionicons name={lines[0].kind === 'birthday' ? 'gift' : 'calendar'} size={19} color="#fff" />
        </View>
        <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
          {shown.map((l) => <Txt key={l.id} weight="700" size="sm">{text(l)}</Txt>)}
          {lines.length > shown.length && <Txt size="xs" muted>{fill(m('r23m.bday.more'), { n: lines.length - shown.length })}</Txt>}
        </View>
        <Ionicons name="chevron-forward" size={16} color={t.colors.textFaint} />
      </View>
    </Pressable>
  )
}
