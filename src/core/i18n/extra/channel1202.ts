import { useCallback } from 'react'
import { useAppPrefs } from '../../prefs/appPrefs'

/** Closed (deleted) channels that owners/admins can reopen (2 Dec). */
const en = {
  'c12.closed': 'Closed',
  'c12.closedBanner': 'This channel is closed. Followers can’t see it. Only you and the other admins can, and you can reopen it.',
  'c12.reopen': 'Reopen channel',
  'c12.reopened': 'Channel reopened — it’s public again',
  'c12.deleteHint': 'It will be removed for everyone - followers, admins and you. This can’t be undone.',
  'c12.deleted': 'Channel deleted'
}
export type Channel1202Key = keyof typeof en
const te: Record<Channel1202Key, string> = {
  'c12.closed': 'మూసివేయబడింది',
  'c12.closedBanner': 'ఈ ఛానల్ మూసివేయబడింది. ఫాలోవర్లకు కనిపించదు. మీకు, ఇతర అడ్మిన్‌లకు మాత్రమే కనిపిస్తుంది; మీరు దీన్ని మళ్లీ తెరవవచ్చు.',
  'c12.reopen': 'ఛానల్‌ను మళ్లీ తెరవండి',
  'c12.reopened': 'ఛానల్ మళ్లీ తెరవబడింది — మళ్లీ పబ్లిక్',
  'c12.deleteHint': 'ఇది అందరికీ తొలగించబడుతుంది - ఫాలోవర్లు, అడ్మిన్‌లు, మీకు కూడా. దీన్ని తిరిగి తీసుకురాలేరు.',
  'c12.deleted': 'ఛానల్ తొలగించబడింది'
}
const ta: Record<Channel1202Key, string> = {
  'c12.closed': 'மூடப்பட்டது',
  'c12.closedBanner': 'இந்தச் சேனல் மூடப்பட்டுள்ளது. பின்தொடர்பவர்களுக்குத் தெரியாது. நீங்களும் மற்ற நிர்வாகிகளும் மட்டுமே பார்க்கலாம்; மீண்டும் திறக்கலாம்.',
  'c12.reopen': 'சேனலை மீண்டும் திற',
  'c12.reopened': 'சேனல் மீண்டும் திறக்கப்பட்டது — மீண்டும் பொதுவானது',
  'c12.deleteHint': 'இது அனைவருக்கும் நீக்கப்படும் - பின்தொடர்பவர்கள், நிர்வாகிகள், நீங்களும். இதைத் திரும்பப் பெற முடியாது.',
  'c12.deleted': 'சேனல் நீக்கப்பட்டது'
}
const hi: Record<Channel1202Key, string> = {
  'c12.closed': 'बंद',
  'c12.closedBanner': 'यह चैनल बंद है। फ़ॉलोअर इसे नहीं देख सकते। सिर्फ़ आप और दूसरे एडमिन देख सकते हैं, और आप इसे फिर से खोल सकते हैं।',
  'c12.reopen': 'चैनल फिर से खोलें',
  'c12.reopened': 'चैनल फिर से खुल गया — अब फिर से सार्वजनिक है',
  'c12.deleteHint': 'यह सबके लिए हटा दिया जाएगा - फ़ॉलोअर, एडमिन और आप भी। इसे वापस नहीं लाया जा सकता।',
  'c12.deleted': 'चैनल हटा दिया गया'
}
export const channel1202Strings: Record<'en' | 'te' | 'ta' | 'hi', Record<Channel1202Key, string>> = { en, te, ta, hi }
export function useChannel1202T(): (k: Channel1202Key) => string {
  const lang = useAppPrefs((s) => s.language)
  return useCallback((k: Channel1202Key) => (channel1202Strings as Record<string, Record<Channel1202Key, string>>)[lang]?.[k] ?? en[k], [lang])
}
