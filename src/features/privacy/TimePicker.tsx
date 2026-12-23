import { useState } from 'react'
import { Platform, Pressable } from 'react-native'
import DateTimePicker, { DateTimePickerAndroid } from '@react-native-community/datetimepicker'
import { Txt } from '../../ui/components'
import { useTheme } from '../../ui/theme'
import { useLocale } from '../../core/i18n'

/** "HH:mm" -> a Date today at that time. 00:xx is midnight (it used to fall back to 9 am). */
export function timeToDate(value: string): Date {
  const [h, m] = value.split(':').map((x) => parseInt(x, 10))
  const d = new Date()
  d.setHours(Number.isFinite(h) ? h : 9, Number.isFinite(m) ? m : 0, 0, 0)
  return d
}

/**
 * "HH:mm" (24h) value edited with the native time picker; renders a 12h label.
 *
 * 11 Dec (owner: Time rules crash): on Android the picker is now opened with DateTimePickerAndroid.open()
 * instead of being rendered as a component. The rendered form mounts a native dialog that React then
 * unmounts while Android is still dismissing it - a tap on Start/End right after closing it (or a
 * re-render while it's open) crashed the app. The imperative API is the library's recommended way on Android.
 */
export function TimeField({ value, onChange, label: a11y }: { value: string; onChange: (v: string) => void; label?: string }) {
  const t = useTheme()
  const locale = useLocale()
  const [show, setShow] = useState(false)
  const date = timeToDate(value)
  const label = date.toLocaleTimeString(locale, { hour: 'numeric', minute: '2-digit' })
  const pick = (d: Date | undefined) => {
    if (d) onChange(`${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`)
  }
  function open() {
    if (Platform.OS === 'android') {
      DateTimePickerAndroid.open({ value: date, mode: 'time', is24Hour: false, onChange: (e, d) => { if (e.type === 'set') pick(d) } })
      return
    }
    setShow(true)
  }
  return (
    <>
      <Pressable onPress={open} accessibilityRole="button" accessibilityLabel={a11y ? `${a11y}: ${label}` : label}
        style={{ paddingHorizontal: 14, height: 38, borderRadius: 10, backgroundColor: t.colors.surfaceAlt, alignItems: 'center', justifyContent: 'center' }}>
        <Txt weight="600">{label}</Txt>
      </Pressable>
      {show && Platform.OS !== 'android' && (
        <DateTimePicker value={date} mode="time" is24Hour={false} display="spinner" onChange={(_, d) => pick(d)} />
      )}
    </>
  )
}
