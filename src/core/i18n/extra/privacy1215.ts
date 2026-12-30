import { useCallback } from 'react'
import { useAppPrefs } from '../../prefs/appPrefs'

/** 15 Dec (owner): Privacy & Contact Control in 6 categories instead of one long list. */
const en = {
  'pv15.chats': 'Chats',
  'pv15.chatsHint': 'Calls, messages, profile photo, time rules, quiet hours, last seen',
  'pv15.groups': 'Groups',
  'pv15.groupsHint': 'Who can add you, last seen & online in groups, quiet hours',
  'pv15.appLock': 'App lock',
  'pv15.twoStep': 'Two-step verification',
  'pv15.blocked': 'Blocked contacts',
  'pv15.linkPreview': 'Link preview',
  'pv15.more': 'MORE',
  'pv15.whoCanAdd': 'Who can add me to groups',
  'pv15.groupsNote': 'Last seen & online and Quiet hours are the same settings as in Chats: they apply to your groups too.'
}
export type Privacy1215Key = keyof typeof en
const te: Record<Privacy1215Key, string> = {
  'pv15.chats': 'చాట్‌లు', 'pv15.chatsHint': 'కాల్స్, మెసేజ్‌లు, ప్రొఫైల్ ఫోటో, టైమ్ రూల్స్, క్వైట్ అవర్స్, లాస్ట్ సీన్',
  'pv15.groups': 'గ్రూప్‌లు', 'pv15.groupsHint': 'మిమ్మల్ని ఎవరు జోడించవచ్చు, గ్రూప్‌లలో లాస్ట్ సీన్ & ఆన్‌లైన్, క్వైట్ అవర్స్',
  'pv15.appLock': 'యాప్ లాక్', 'pv15.twoStep': 'టూ-స్టెప్ వెరిఫికేషన్', 'pv15.blocked': 'బ్లాక్ చేసిన కాంటాక్ట్‌లు', 'pv15.linkPreview': 'లింక్ ప్రివ్యూ', 'pv15.more': 'మరిన్ని',
  'pv15.groupsNote': 'లాస్ట్ సీన్ & ఆన్‌లైన్, క్వైట్ అవర్స్ చాట్‌లలోని సెట్టింగ్‌లే: మీ గ్రూప్‌లకూ వర్తిస్తాయి.',
  'pv15.whoCanAdd': 'నన్ను గ్రూప్‌లలో ఎవరు జోడించవచ్చు'
}
const ta: Record<Privacy1215Key, string> = {
  'pv15.chats': 'அரட்டைகள்', 'pv15.chatsHint': 'அழைப்புகள், செய்திகள், சுயவிவரப் படம், நேர விதிகள், அமைதி நேரம், கடைசியாகப் பார்த்தது',
  'pv15.groups': 'குழுக்கள்', 'pv15.groupsHint': 'உங்களை யார் சேர்க்கலாம், குழுக்களில் கடைசியாகப் பார்த்தது & ஆன்லைன், அமைதி நேரம்',
  'pv15.appLock': 'ஆப் பூட்டு', 'pv15.twoStep': 'இரண்டு-படி சரிபார்ப்பு', 'pv15.blocked': 'தடுக்கப்பட்ட தொடர்புகள்', 'pv15.linkPreview': 'இணைப்பு முன்னோட்டம்', 'pv15.more': 'மேலும்',
  'pv15.groupsNote': 'கடைசியாகப் பார்த்தது & ஆன்லைன், அமைதி நேரம் ஆகியவை அரட்டைகளில் உள்ள அதே அமைப்புகள்: உங்கள் குழுக்களுக்கும் பொருந்தும்.',
  'pv15.whoCanAdd': 'என்னை குழுக்களில் யார் சேர்க்கலாம்'
}
const hi: Record<Privacy1215Key, string> = {
  'pv15.chats': 'चैट', 'pv15.chatsHint': 'कॉल, मैसेज, प्रोफ़ाइल फ़ोटो, टाइम रूल्स, क्वाइट आवर्स, लास्ट सीन',
  'pv15.groups': 'ग्रुप', 'pv15.groupsHint': 'कौन आपको जोड़ सकता है, ग्रुप में लास्ट सीन और ऑनलाइन, क्वाइट आवर्स',
  'pv15.appLock': 'ऐप लॉक', 'pv15.twoStep': 'टू-स्टेप वेरिफ़िकेशन', 'pv15.blocked': 'ब्लॉक किए गए कॉन्टैक्ट', 'pv15.linkPreview': 'लिंक प्रीव्यू', 'pv15.more': 'और',
  'pv15.groupsNote': 'लास्ट सीन और ऑनलाइन और क्वाइट आवर्स वही सेटिंग हैं जो चैट में हैं: ये आपके ग्रुप पर भी लागू होती हैं।',
  'pv15.whoCanAdd': 'मुझे ग्रुप में कौन जोड़ सकता है'
}
export const privacy1215Strings: Record<'en' | 'te' | 'ta' | 'hi', Record<Privacy1215Key, string>> = { en, te, ta, hi }
export function usePrivacy1215T(): (k: Privacy1215Key) => string {
  const lang = useAppPrefs((s) => s.language)
  return useCallback((k: Privacy1215Key) => (privacy1215Strings as Record<string, Record<Privacy1215Key, string>>)[lang]?.[k] ?? en[k], [lang])
}
