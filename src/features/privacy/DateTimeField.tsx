import { useState } from 'react'
import { Platform, Pressable, View } from 'react-native'
import DateTimePicker, { DateTimePickerAndroid } from '@react-native-community/datetimepicker'
import { Ionicons } from '@expo/vector-icons'
import { Txt } from '../../ui/components'
import { useTheme } from '../../ui/theme'
import { useLocale } from '../../core/i18n'
import { withDate, withTime, startOfDay, MAX_AHEAD_MS } from './timerRuleModel'

/**
 * 12 Dec (owner): a date chip and a time chip for a Timer Rule start / end. Past days can't be picked (minimumDate is
 * today); on iOS past times today can't be picked either. Android's clock dialog has no minimum, so a past time
 * there is caught by the screen's validation (inline message, Save disabled) - never saved, never a crash.
 * Pickers open through DateTimePickerAndroid.open() (no mounted dialog to crash on unmount - see TimePicker.tsx);
 * every open is guarded so a native error can't take the screen down.
 */
export function DateTimeField({ value, onChange, now, label, testID }: {
  value: Date
  onChange: (d: Date) => void
  /** The current time (server-corrected): the earliest that may be picked. */
  now: number
  label: string
  testID?: string
}) {
  const locale = useLocale()
  const [iosMode, setIosMode] = useState<'date' | 'time' | null>(null)
  const minDay = startOfDay(now)
  const maxDay = new Date(now + MAX_AHEAD_MS)
  const dateLabel = safe(() => value.toLocaleDateString(locale, { weekday: 'short', day: 'numeric', month: 'short' }), value.toDateString())
  const timeLabel = safe(() => value.toLocaleTimeString(locale, { hour: 'numeric', minute: '2-digit' }), value.toTimeString().slice(0, 5))
  const sameDayAsNow = startOfDay(value.getTime()).getTime() === minDay.getTime()

  function open(mode: 'date' | 'time') {
    try {
      if (Platform.OS === 'android') {
        DateTimePickerAndroid.open({
          value, mode, is24Hour: false,
          ...(mode === 'date' ? { minimumDate: minDay, maximumDate: maxDay } : {}),
          onChange: (e, d) => {
            if (e.type !== 'set' || !d) return
            onChange(mode === 'date' ? withDate(value, d) : withTime(value, d))
          }
        })
        return
      }
      setIosMode(mode)
    } catch (err) {
      console.warn('[timer-rules] picker failed to open', err)
    }
  }

  return (
    <View style={{ gap: 6 }}>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <Chip icon="calendar-outline" text={dateLabel} a11y={`${label}: ${dateLabel}`} onPress={() => open('date')} testID={testID ? `${testID}-date` : undefined} />
        <Chip icon="time-outline" text={timeLabel} a11y={`${label}: ${timeLabel}`} onPress={() => open('time')} testID={testID ? `${testID}-time` : undefined} />
      </View>
      {iosMode && Platform.OS !== 'android' && (
        <DateTimePicker value={value} mode={iosMode} display="spinner" is24Hour={false}
          minimumDate={iosMode === 'date' ? minDay : sameDayAsNow ? new Date(now) : undefined}
          maximumDate={iosMode === 'date' ? maxDay : undefined}
          onChange={(e, d) => {
            if (d) onChange(iosMode === 'date' ? withDate(value, d) : withTime(value, d))
            if (e.type !== 'set' || iosMode === 'date') setIosMode(null)
          }} />
      )}
    </View>
  )
}

function Chip({ icon, text, a11y, onPress, testID: id }: { icon: keyof typeof Ionicons.glyphMap; text: string; a11y: string; onPress: () => void; testID?: string }) {
  const t = useTheme()
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={a11y} testID={id}
      style={({ pressed }) => [{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8, height: 44, paddingHorizontal: 12, borderRadius: 12, backgroundColor: t.colors.surfaceAlt, borderWidth: 1, borderColor: t.colors.border }, pressed && { opacity: 0.7 }]}>
      <Ionicons name={icon} size={17} color={t.colors.primary} />
      <Txt weight="600" numberOfLines={1} style={{ flexShrink: 1 }}>{text}</Txt>
    </Pressable>
  )
}

function safe(f: () => string, fallback: string): string {
  try { return f() } catch { return fallback }
}
