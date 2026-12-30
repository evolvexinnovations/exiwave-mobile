import { useCallback } from 'react'
import { View } from 'react-native'
import { Txt, LinearGradient } from '../../ui/components'
import { useTheme, BRAND } from '../../ui/theme'
import { useAppPrefs } from '../../core/prefs/appPrefs'
import { statusStrings, type StatusXKey } from '../../core/i18n/extra/status'

/** `st(key)` for the status feature's own strings (extra/status.ts), falling back to English. */
export function useStatusT(): (k: StatusXKey) => string {
  const lang = useAppPrefs((s) => s.language)
  return useCallback((k: StatusXKey) => statusStrings[lang]?.[k] ?? statusStrings.en[k], [lang])
}

/** Avatar ring: segmented like WhatsApp (one arc per story); grey when everything is seen. */
export function StoryRing({ children, active, segments, own, size = 54 }: { children: React.ReactNode; active: boolean; segments: number; own?: boolean; size?: number }) {
  const t = useTheme()
  // No status at all → no ring (a grey ring means "has updates, all seen").
  if (segments <= 0) return <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>{children}</View>
  if (!active) {
    return <View style={{ width: size, height: size, borderRadius: size / 2, borderWidth: 2, borderColor: t.colors.textFaint, opacity: 0.9, alignItems: 'center', justifyContent: 'center' }}>{children}</View>
  }
  return (
    <LinearGradient colors={own ? BRAND.orb : t.colors.accentGradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ width: size, height: size, borderRadius: size / 2, padding: 2.5, shadowColor: BRAND.violet, shadowOpacity: 0.6, shadowRadius: 10, elevation: 5 }}>
      <View style={{ flex: 1, borderRadius: size / 2, backgroundColor: t.colors.bg, alignItems: 'center', justifyContent: 'center' }}>{children}</View>
      {segments > 1 && (
        <View style={{ position: 'absolute', right: -4, top: -4, minWidth: 16, height: 16, borderRadius: 8, backgroundColor: t.colors.card, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 3 }}>
          <Txt size="xs" weight="700" color={t.colors.primary} style={{ fontSize: 9, lineHeight: 11 }}>{segments}</Txt>
        </View>
      )}
    </LinearGradient>
  )
}

