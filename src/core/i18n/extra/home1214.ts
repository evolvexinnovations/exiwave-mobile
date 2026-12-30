import { useCallback } from 'react'
import { useAppPrefs } from '../../prefs/appPrefs'

/** 14 Dec (owner): Mentions / Unknown in the bottom bar; Games + Exi as floating buttons on Home. */
const en = {
  'h14.mentions': 'Mentions',
  'h14.unknown': 'Unknown',
  'h14.noMentions': 'No mentions',
  'h14.noMentionsHint': 'Messages where someone @mentions you show up here.',
  'h14.mentionsHint': 'Messages where you were @mentioned (last 30 days). Tap one to jump to it.',
  'h14.unknownHint': 'Chats with numbers that aren’t in your contacts',
  'h14.games': 'Games',
  'h14.exi': 'Exi Assistant'
}
export type Home1214Key = keyof typeof en
const te: Record<Home1214Key, string> = {
  'h14.mentions': 'ప్రస్తావనలు', 'h14.unknown': 'తెలియనివి', 'h14.noMentions': 'ప్రస్తావనలు లేవు',
  'h14.noMentionsHint': 'ఎవరైనా మిమ్మల్ని @ప్రస్తావించిన సందేశాలు ఇక్కడ కనిపిస్తాయి.',
  'h14.mentionsHint': 'మిమ్మల్ని @ప్రస్తావించిన సందేశాలు (గత 30 రోజులు). దాని దగ్గరకు వెళ్లడానికి నొక్కండి.', 'h14.unknownHint': 'మీ కాంటాక్ట్‌లలో లేని నంబర్లతో చాట్‌లు',
  'h14.games': 'గేమ్స్', 'h14.exi': 'Exi అసిస్టెంట్'
}
const ta: Record<Home1214Key, string> = {
  'h14.mentions': 'குறிப்பிடல்கள்', 'h14.unknown': 'தெரியாதவை', 'h14.noMentions': 'குறிப்பிடல்கள் இல்லை',
  'h14.noMentionsHint': 'யாராவது உங்களை @குறிப்பிட்ட செய்திகள் இங்கே தோன்றும்.',
  'h14.mentionsHint': 'உங்களை @குறிப்பிட்ட செய்திகள் (கடந்த 30 நாட்கள்). அதற்குச் செல்ல தட்டவும்.', 'h14.unknownHint': 'உங்கள் தொடர்புகளில் இல்லாத எண்களுடன் அரட்டைகள்',
  'h14.games': 'விளையாட்டுகள்', 'h14.exi': 'Exi உதவியாளர்'
}
const hi: Record<Home1214Key, string> = {
  'h14.mentions': 'मेंशन', 'h14.unknown': 'अनजान', 'h14.noMentions': 'कोई मेंशन नहीं',
  'h14.noMentionsHint': 'जिन मैसेज में कोई आपको @मेंशन करे, वे यहाँ दिखेंगे।',
  'h14.mentionsHint': 'वे मैसेज जिनमें आपको @मेंशन किया गया (पिछले 30 दिन)। उस पर जाने के लिए टैप करें।', 'h14.unknownHint': 'उन नंबरों की चैट जो आपके कॉन्टैक्ट में नहीं हैं',
  'h14.games': 'गेम्स', 'h14.exi': 'Exi असिस्टेंट'
}
export const home1214Strings: Record<'en' | 'te' | 'ta' | 'hi', Record<Home1214Key, string>> = { en, te, ta, hi }
export function useHome1214T(): (k: Home1214Key) => string {
  const lang = useAppPrefs((s) => s.language)
  return useCallback((k: Home1214Key) => (home1214Strings as Record<string, Record<Home1214Key, string>>)[lang]?.[k] ?? en[k], [lang])
}
