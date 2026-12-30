import { useCallback } from 'react'
import { useAppPrefs } from '../../prefs/appPrefs'

/** Home screen (2 Dec, phone test round 2). */
const en = {
  'h12.unknown': 'Unknown',
  'h12.noUnknown': 'No unknown numbers',
  'h12.noUnknownHint': 'Chats with numbers that aren’t in your contacts show up here.',
  'h12.home': 'Home',
  'h12.messages': 'Messages',
  'h12.noResults': 'No results'
}
export type Home1202Key = keyof typeof en
const te: Record<Home1202Key, string> = { 'h12.unknown': 'తెలియనివి', 'h12.noUnknown': 'తెలియని నంబర్లు లేవు', 'h12.noUnknownHint': 'మీ కాంటాక్ట్‌లలో లేని నంబర్లతో చాట్‌లు ఇక్కడ కనిపిస్తాయి.', 'h12.home': 'హోమ్', 'h12.messages': 'సందేశాలు', 'h12.noResults': 'ఫలితాలు లేవు' }
const ta: Record<Home1202Key, string> = { 'h12.unknown': 'தெரியாதவை', 'h12.noUnknown': 'தெரியாத எண்கள் இல்லை', 'h12.noUnknownHint': 'உங்கள் தொடர்புகளில் இல்லாத எண்களுடனான அரட்டைகள் இங்கே தோன்றும்.', 'h12.home': 'முகப்பு', 'h12.messages': 'செய்திகள்', 'h12.noResults': 'முடிவுகள் இல்லை' }
const hi: Record<Home1202Key, string> = { 'h12.unknown': 'अनजान', 'h12.noUnknown': 'कोई अनजान नंबर नहीं', 'h12.noUnknownHint': 'जो नंबर आपके संपर्कों में नहीं हैं, उनसे चैट यहाँ दिखेंगी।', 'h12.home': 'होम', 'h12.messages': 'संदेश', 'h12.noResults': 'कोई नतीजा नहीं' }
export const home1202Strings: Record<'en' | 'te' | 'ta' | 'hi', Record<Home1202Key, string>> = { en, te, ta, hi }
export function useHome1202T(): (k: Home1202Key) => string {
  const lang = useAppPrefs((s) => s.language)
  return useCallback((k: Home1202Key) => (home1202Strings as Record<string, Record<Home1202Key, string>>)[lang]?.[k] ?? en[k], [lang])
}
/** For places without hooks (tab bar label is rendered in a hook-using component, but keep a plain getter too). */
export function home1202Now(k: Home1202Key): string {
  const lang = useAppPrefs.getState().language
  return (home1202Strings as Record<string, Record<Home1202Key, string>>)[lang]?.[k] ?? en[k]
}
