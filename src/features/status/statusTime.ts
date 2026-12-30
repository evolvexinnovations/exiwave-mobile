import { useCallback } from 'react'
import { useLocale } from '../../core/i18n'
import { useRStatusT } from '../../core/i18n/extra/r1116Status'
import { statusTimeLabel } from './r1116Model'

// Impure read kept outside the components (React Compiler: no Date.now() during render).
const nowMs = () => Date.now()

function fmt(locale: string, d: Date, opts: Intl.DateTimeFormatOptions): string {
  try { return d.toLocaleString(locale, opts) } catch { return d.toLocaleString(undefined, opts) }
}

/** `when(iso)` → "Today, 10:30 AM" / "Yesterday, 6:45 PM" / "14 Nov, 9:05 PM" in the app language. */
export function useStatusTime(): (iso: string | null | undefined) => string {
  const locale = useLocale()
  const rs = useRStatusT()
  return useCallback((iso: string | null | undefined) => statusTimeLabel(iso, nowMs(), {
    time: (d) => fmt(locale, d, { hour: 'numeric', minute: '2-digit' }),
    date: (d) => fmt(locale, d, { day: 'numeric', month: 'short' })
  }, { today: rs('rstatus.time.today'), yesterday: rs('rstatus.time.yesterday'), date: rs('rstatus.time.date') }), [locale, rs])
}
