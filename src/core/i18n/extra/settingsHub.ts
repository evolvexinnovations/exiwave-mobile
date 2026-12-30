import { useCallback } from 'react'
import { useAppPrefs } from '../../prefs/appPrefs'

/** Settings → Settings categories (2 Dec). */
const en = {
  'sh.general': 'General',
  'sh.general.sub': 'Games, appearance, language',
  'sh.chats': 'Chats & media',
  'sh.chats.sub': 'Timer, media, screenshots',
  'sh.account': 'Account',
  'sh.account.sub': 'Profile, number, passkeys',
  'sh.storage': 'Backup & storage',
  'sh.storage.sub': 'Backup, transfer, storage',
  'sh.help': 'Help & legal',
  'sh.help.sub': 'Privacy, terms, contact'
}
export type SettingsHubKey = keyof typeof en

const te: Record<SettingsHubKey, string> = {
  'sh.general': 'సాధారణం',
  'sh.general.sub': 'గేమ్స్, రూపం, భాష',
  'sh.chats': 'చాట్‌లు & మీడియా',
  'sh.chats.sub': 'టైమర్, మీడియా, స్క్రీన్‌షాట్‌లు',
  'sh.account': 'ఖాతా',
  'sh.account.sub': 'ప్రొఫైల్, నంబర్, పాస్‌కీలు',
  'sh.storage': 'బ్యాకప్ & స్టోరేజ్',
  'sh.storage.sub': 'బ్యాకప్, బదిలీ, స్టోరేజ్',
  'sh.help': 'సహాయం & చట్టపరమైనవి',
  'sh.help.sub': 'గోప్యత, నిబంధనలు, సంప్రదింపు'
}
const ta: Record<SettingsHubKey, string> = {
  'sh.general': 'பொது',
  'sh.general.sub': 'விளையாட்டுகள், தோற்றம், மொழி',
  'sh.chats': 'அரட்டைகள் & மீடியா',
  'sh.chats.sub': 'டைமர், மீடியா, ஸ்கிரீன்ஷாட்',
  'sh.account': 'கணக்கு',
  'sh.account.sub': 'சுயவிவரம், எண், பாஸ்கீ',
  'sh.storage': 'காப்புப்பிரதி & சேமிப்பு',
  'sh.storage.sub': 'காப்புப்பிரதி, மாற்றம், சேமிப்பு',
  'sh.help': 'உதவி & சட்டம்',
  'sh.help.sub': 'தனியுரிமை, விதிமுறைகள், தொடர்பு'
}
const hi: Record<SettingsHubKey, string> = {
  'sh.general': 'सामान्य',
  'sh.general.sub': 'गेम्स, रूप, भाषा',
  'sh.chats': 'चैट और मीडिया',
  'sh.chats.sub': 'टाइमर, मीडिया, स्क्रीनशॉट',
  'sh.account': 'खाता',
  'sh.account.sub': 'प्रोफ़ाइल, नंबर, पासकी',
  'sh.storage': 'बैकअप और स्टोरेज',
  'sh.storage.sub': 'बैकअप, ट्रांसफ़र, स्टोरेज',
  'sh.help': 'मदद और कानूनी',
  'sh.help.sub': 'गोपनीयता, शर्तें, संपर्क'
}
export const settingsHubStrings: Record<'en' | 'te' | 'ta' | 'hi', Record<SettingsHubKey, string>> = { en, te, ta, hi }

export function useSettingsHubT(): (k: SettingsHubKey) => string {
  const lang = useAppPrefs((s) => s.language)
  return useCallback((k: SettingsHubKey) => (settingsHubStrings as Record<string, Record<SettingsHubKey, string>>)[lang]?.[k] ?? en[k], [lang])
}
