import { useCallback } from 'react'
import { useAppPrefs } from '../../prefs/appPrefs'

/** Strings for the 16 Nov tester round, chat: edit window, jump-to-latest, who reacted, call cards, admin-only groups. */
const en = {
  'rchat.edit.expiredTitle': 'Can’t edit this message',
  'rchat.edit.expired': 'Messages can be edited for 15 minutes after they are sent.',
  'rchat.jump': 'Scroll to the latest message',
  'rchat.jumpNew': '{n} new messages',
  'rchat.react.title': 'Reactions',
  'rchat.react.all': 'All {n}',
  'rchat.react.you': 'You',
  'rchat.react.tapRemove': 'Tap to remove',
  'rchat.call.voice': 'Voice call',
  'rchat.call.video': 'Video call',
  'rchat.call.missedVoice': 'Missed voice call',
  'rchat.call.missedVideo': 'Missed video call',
  'rchat.call.incoming': 'Incoming',
  'rchat.call.outgoing': 'Outgoing',
  'rchat.call.noAnswer': 'No answer',
  'rchat.call.callBack': 'Tap to call back',
  'rchat.admins.title': 'Only admins can send messages',
  'rchat.admins.sub': 'Messaging is restricted by the group admin.',
  'rchat.blocked.title': "You can't message this contact",
}
export type RChatKey = keyof typeof en
const te: Record<RChatKey, string> = {
  'rchat.edit.expiredTitle': 'ఈ మెసేజ్‌ను ఎడిట్ చేయలేరు',
  'rchat.edit.expired': 'మెసేజ్ పంపిన 15 నిమిషాల లోపు మాత్రమే ఎడిట్ చేయవచ్చు.',
  'rchat.jump': 'తాజా మెసేజ్‌కు వెళ్ళండి',
  'rchat.jumpNew': '{n} కొత్త మెసేజ్‌లు',
  'rchat.react.title': 'రియాక్షన్‌లు',
  'rchat.react.all': 'అన్నీ {n}',
  'rchat.react.you': 'మీరు',
  'rchat.react.tapRemove': 'తీసివేయడానికి నొక్కండి',
  'rchat.call.voice': 'వాయిస్ కాల్',
  'rchat.call.video': 'వీడియో కాల్',
  'rchat.call.missedVoice': 'మిస్డ్ వాయిస్ కాల్',
  'rchat.call.missedVideo': 'మిస్డ్ వీడియో కాల్',
  'rchat.call.incoming': 'ఇన్‌కమింగ్',
  'rchat.call.outgoing': 'అవుట్‌గోయింగ్',
  'rchat.call.noAnswer': 'సమాధానం లేదు',
  'rchat.call.callBack': 'తిరిగి కాల్ చేయడానికి నొక్కండి',
  'rchat.admins.title': 'అడ్మిన్‌లు మాత్రమే మెసేజ్‌లు పంపగలరు',
  'rchat.admins.sub': 'గ్రూప్ అడ్మిన్ మెసేజింగ్‌ను పరిమితం చేశారు.',
  'rchat.blocked.title': 'మీరు ఈ కాంటాక్ట్‌కు మెసేజ్ పంపలేరు',
}
const ta: Record<RChatKey, string> = {
  'rchat.edit.expiredTitle': 'இந்த செய்தியைத் திருத்த முடியாது',
  'rchat.edit.expired': 'அனுப்பிய 15 நிமிடங்களுக்குள் மட்டுமே செய்திகளைத் திருத்தலாம்.',
  'rchat.jump': 'சமீபத்திய செய்திக்குச் செல்',
  'rchat.jumpNew': '{n} புதிய செய்திகள்',
  'rchat.react.title': 'எதிர்வினைகள்',
  'rchat.react.all': 'அனைத்தும் {n}',
  'rchat.react.you': 'நீங்கள்',
  'rchat.react.tapRemove': 'நீக்க தட்டவும்',
  'rchat.call.voice': 'குரல் அழைப்பு',
  'rchat.call.video': 'வீடியோ அழைப்பு',
  'rchat.call.missedVoice': 'தவறிய குரல் அழைப்பு',
  'rchat.call.missedVideo': 'தவறிய வீடியோ அழைப்பு',
  'rchat.call.incoming': 'உள்வரும்',
  'rchat.call.outgoing': 'வெளிச்செல்லும்',
  'rchat.call.noAnswer': 'பதில் இல்லை',
  'rchat.call.callBack': 'திரும்ப அழைக்க தட்டவும்',
  'rchat.admins.title': 'நிர்வாகிகள் மட்டுமே செய்திகளை அனுப்ப முடியும்',
  'rchat.admins.sub': 'குழு நிர்வாகி செய்தி அனுப்புவதைக் கட்டுப்படுத்தியுள்ளார்.',
  'rchat.blocked.title': 'இந்தத் தொடர்புக்கு உங்களால் செய்தி அனுப்ப முடியாது',
}
const hi: Record<RChatKey, string> = {
  'rchat.edit.expiredTitle': 'यह मैसेज एडिट नहीं हो सकता',
  'rchat.edit.expired': 'मैसेज भेजने के 15 मिनट तक ही एडिट किए जा सकते हैं।',
  'rchat.jump': 'सबसे नए मैसेज पर जाएँ',
  'rchat.jumpNew': '{n} नए मैसेज',
  'rchat.react.title': 'रिएक्शन',
  'rchat.react.all': 'सभी {n}',
  'rchat.react.you': 'आप',
  'rchat.react.tapRemove': 'हटाने के लिए टैप करें',
  'rchat.call.voice': 'वॉइस कॉल',
  'rchat.call.video': 'वीडियो कॉल',
  'rchat.call.missedVoice': 'मिस्ड वॉइस कॉल',
  'rchat.call.missedVideo': 'मिस्ड वीडियो कॉल',
  'rchat.call.incoming': 'इनकमिंग',
  'rchat.call.outgoing': 'आउटगोइंग',
  'rchat.call.noAnswer': 'कोई जवाब नहीं',
  'rchat.call.callBack': 'वापस कॉल करने के लिए टैप करें',
  'rchat.admins.title': 'सिर्फ़ एडमिन मैसेज भेज सकते हैं',
  'rchat.admins.sub': 'ग्रुप एडमिन ने मैसेज भेजना सीमित किया है।',
  'rchat.blocked.title': 'आप इस संपर्क को मैसेज नहीं भेज सकते',
}
export const rChatStrings: Record<'en' | 'te' | 'ta' | 'hi', Record<RChatKey, string>> = { en, te, ta, hi }
export function useRChatT(): (k: RChatKey) => string {
  const lang = useAppPrefs((s) => s.language)
  return useCallback((k: RChatKey) => (rChatStrings as Record<string, Record<RChatKey, string>>)[lang]?.[k] ?? en[k], [lang])
}
export function rChatNow(k: RChatKey): string {
  const lang = useAppPrefs.getState().language
  return (rChatStrings as Record<string, Record<RChatKey, string>>)[lang]?.[k] ?? en[k]
}
