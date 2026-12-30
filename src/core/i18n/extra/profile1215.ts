import { useCallback } from 'react'
import { useAppPrefs } from '../../prefs/appPrefs'

/** 15 Dec (owner): "Languages I speak" as a search box with suggestions. */
const en = {
  'pf15.search': 'Search a language, e.g. Telugu',
  'pf15.none': 'No language matches “{q}”',
  'pf15.full': 'You picked {n}. Remove one to add another.',
  'pf15.remove': 'Remove {name}',
  'pf15.add': 'Add {name}',
  'pf15.viewPhoto': 'View photo',
  'pf15.changePhoto': 'Change photo',
  'pf15.viewProfile': 'View my profile',
  'pf15.viewProfileHint': 'See your profile the way others see it'
}
export type Profile1215Key = keyof typeof en
const te: Record<Profile1215Key, string> = {
  'pf15.search': 'భాషను వెతకండి, ఉదా. Telugu',
  'pf15.none': '“{q}”కి సరిపోయే భాష లేదు',
  'pf15.full': 'మీరు {n} ఎంచుకున్నారు. మరొకటి జోడించడానికి ఒకదాన్ని తీసివేయండి.',
  'pf15.remove': '{name} తీసివేయి',
  'pf15.add': '{name} జోడించు',
  'pf15.viewPhoto': 'ఫోటో చూడండి',
  'pf15.changePhoto': 'ఫోటో మార్చండి',
  'pf15.viewProfile': 'నా ప్రొఫైల్ చూడండి',
  'pf15.viewProfileHint': 'ఇతరులకు మీ ప్రొఫైల్ ఎలా కనిపిస్తుందో చూడండి'
}
const ta: Record<Profile1215Key, string> = {
  'pf15.search': 'மொழியைத் தேடுங்கள், எ.கா. Tamil',
  'pf15.none': '“{q}” உடன் பொருந்தும் மொழி இல்லை',
  'pf15.full': 'நீங்கள் {n} தேர்ந்தெடுத்துள்ளீர்கள். இன்னொன்றைச் சேர்க்க ஒன்றை நீக்கவும்.',
  'pf15.remove': '{name} நீக்கு',
  'pf15.add': '{name} சேர்',
  'pf15.viewPhoto': 'புகைப்படத்தைப் பார்',
  'pf15.changePhoto': 'புகைப்படத்தை மாற்று',
  'pf15.viewProfile': 'என் சுயவிவரத்தைப் பார்',
  'pf15.viewProfileHint': 'மற்றவர்களுக்கு உங்கள் சுயவிவரம் எப்படித் தெரியும் என்று பாருங்கள்'
}
const hi: Record<Profile1215Key, string> = {
  'pf15.search': 'भाषा खोजें, जैसे Hindi',
  'pf15.none': '“{q}” से मिलती कोई भाषा नहीं',
  'pf15.full': 'आपने {n} चुनी हैं। दूसरी जोड़ने के लिए एक हटाएँ।',
  'pf15.remove': '{name} हटाएँ',
  'pf15.add': '{name} जोड़ें',
  'pf15.viewPhoto': 'फ़ोटो देखें',
  'pf15.changePhoto': 'फ़ोटो बदलें',
  'pf15.viewProfile': 'मेरी प्रोफ़ाइल देखें',
  'pf15.viewProfileHint': 'देखें कि दूसरों को आपकी प्रोफ़ाइल कैसी दिखती है'
}
export const profile1215Strings: Record<'en' | 'te' | 'ta' | 'hi', Record<Profile1215Key, string>> = { en, te, ta, hi }
export function useProfile1215T(): (k: Profile1215Key, vars?: Record<string, string | number>) => string {
  const lang = useAppPrefs((s) => s.language)
  return useCallback((k: Profile1215Key, vars?: Record<string, string | number>) => {
    let s = (profile1215Strings as Record<string, Record<Profile1215Key, string>>)[lang]?.[k] ?? en[k]
    for (const [n, v] of Object.entries(vars ?? {})) s = s.replace(`{${n}}`, String(v))
    return s
  }, [lang])
}
