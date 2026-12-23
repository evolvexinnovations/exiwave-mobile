import { View } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { Txt } from '../../ui/components'
import { useTheme } from '../../ui/theme'
import { useAppPrefs } from '../../core/prefs/appPrefs'

/** 15 Dec (tester TC4): text for the official ExiWave chat, which nobody can write to. */
const TEXT: Record<string, string> = {
  en: 'Only ExiWave can send messages.',
  te: 'ExiWave మాత్రమే సందేశాలు పంపగలదు.',
  ta: 'ExiWave மட்டுமே செய்திகளை அனுப்ப முடியும்.',
  hi: 'केवल ExiWave ही मैसेज भेज सकता है।'
}

/**
 * Replaces the message box in the official ExiWave updates chat (like WhatsApp's official account): no text field,
 * camera, attach, emoji or mic — just this fixed line.
 */
export function OfficialOnlyNotice() {
  const t = useTheme()
  const lang = useAppPrefs((s) => s.language)
  const text = TEXT[lang] ?? TEXT.en!
  return (
    <View style={{ paddingHorizontal: t.spacing.md, paddingTop: 10, paddingBottom: 12, borderTopWidth: 1, borderTopColor: t.colors.border, backgroundColor: t.colors.glass }}>
      <View accessibilityRole="text" accessibilityLabel={text}
        style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, minHeight: 52, borderRadius: 26, borderWidth: 1.5, borderColor: t.colors.primary, backgroundColor: t.dark ? 'rgba(139,92,246,0.12)' : 'rgba(139,92,246,0.08)', paddingHorizontal: 18 }}>
        <Ionicons name="information-circle-outline" size={22} color={t.colors.primary} />
        <Txt weight="700" style={{ flexShrink: 1, textAlign: 'center' }}>{text}</Txt>
      </View>
    </View>
  )
}
