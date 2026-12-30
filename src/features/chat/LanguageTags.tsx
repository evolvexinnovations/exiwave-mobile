import { View } from 'react-native'
import { useQuery } from '@tanstack/react-query'
import { Txt } from '../../ui/components'
import { useTheme, BRAND } from '../../ui/theme'
import { usersApi } from '../../modules/users'
import { languageLabel, normalizeLanguages } from './languages'

/** "EN English · ES Spanish" tags under a contact's name (from their profile's Languages). */
export function LanguageTags({ codes, max = 2 }: { codes: string[]; max?: number }) {
  const t = useTheme()
  if (!codes.length) return null
  return (
    <View style={{ flexDirection: 'row', gap: 6, marginTop: 5, flexWrap: 'wrap' }}>
      {codes.slice(0, max).map((c) => {
        const l = languageLabel(c)
        return (
          <View key={c} style={{ flexDirection: 'row', alignItems: 'center', gap: 5, paddingLeft: 3, paddingRight: 8, height: 22, borderRadius: 7, backgroundColor: t.colors.surfaceAlt }} accessibilityLabel={l.name}>
            <View style={{ paddingHorizontal: 4, height: 16, borderRadius: 4, backgroundColor: `rgba(${BRAND.accentRgb},0.28)`, justifyContent: 'center' }}>
              <Txt style={{ fontSize: 10, lineHeight: 13 }} weight="800" color={t.colors.text}>{l.badge}</Txt>
            </View>
            <Txt size="xs" color={t.colors.textMuted}>{l.name}</Txt>
          </View>
        )
      })}
    </View>
  )
}

/** Tags for a person, read from the (already cached) public profile. */
export function PeerLanguageTags({ userId, max }: { userId: string; max?: number }) {
  const q = useQuery({ queryKey: ['profile', userId], queryFn: () => usersApi.profile(userId), staleTime: 10 * 60_000 })
  return <LanguageTags codes={normalizeLanguages(q.data?.languages)} max={max} />
}
