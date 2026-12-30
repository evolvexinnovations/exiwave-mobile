import { useCallback } from 'react'
import { useAppPrefs } from '../../prefs/appPrefs'

/** 15 Dec (tester TC10, owner mockup): the per-contact / per-group Notifications page and its Contact info row. */
const en = {
  'nt15.row': 'Notifications',
  'nt15.rowHint': 'Customize notification & call tone for this contact',
  'nt15.rowHintGroup': 'Customize the notification tone for this group',
  'nt15.msgTitle': 'Notification tone',
  'nt15.msgHint': 'Choose a ringtone for new messages from this contact',
  'nt15.msgHintGroup': 'Choose a ringtone for new messages in this group',
  'nt15.callTitle': 'Caller tone',
  'nt15.callHint': 'Choose a ringtone when this contact calls you',
  'nt15.play': 'Play tone',
  'nt15.stop': 'Stop',
  'nt15.noPreview': 'Plays your phone’s own ringtone',
  'nt15.vibrate': 'Vibrate',
  'nt15.vibrateHint': 'Vibrate for this contact',
  'nt15.vibrateHintGroup': 'Vibrate for this group',
  'nt15.only': 'Apply to this contact only',
  'nt15.onlyGroup': 'Apply to this group only',
  'nt15.onlyHint': 'These settings will only be applied for {name}',
  'nt15.choose': 'Choose a tone'
}
export type Notif1215Key = keyof typeof en
const te: Record<Notif1215Key, string> = {
  'nt15.row': 'నోటిఫికేషన్‌లు', 'nt15.rowHint': 'ఈ కాంటాక్ట్ కోసం నోటిఫికేషన్ & కాల్ టోన్ మార్చండి', 'nt15.rowHintGroup': 'ఈ గ్రూప్ కోసం నోటిఫికేషన్ టోన్ మార్చండి',
  'nt15.msgTitle': 'నోటిఫికేషన్ టోన్', 'nt15.msgHint': 'ఈ కాంటాక్ట్ నుండి వచ్చే కొత్త సందేశాలకు టోన్ ఎంచుకోండి', 'nt15.msgHintGroup': 'ఈ గ్రూప్‌లో కొత్త సందేశాలకు టోన్ ఎంచుకోండి',
  'nt15.callTitle': 'కాలర్ టోన్', 'nt15.callHint': 'ఈ కాంటాక్ట్ మీకు కాల్ చేసినప్పుడు వచ్చే టోన్ ఎంచుకోండి',
  'nt15.play': 'టోన్ ప్లే చేయండి', 'nt15.stop': 'ఆపండి', 'nt15.noPreview': 'మీ ఫోన్ సొంత రింగ్‌టోన్ వస్తుంది',
  'nt15.vibrate': 'వైబ్రేట్', 'nt15.vibrateHint': 'ఈ కాంటాక్ట్ కోసం వైబ్రేట్', 'nt15.vibrateHintGroup': 'ఈ గ్రూప్ కోసం వైబ్రేట్',
  'nt15.only': 'ఈ కాంటాక్ట్‌కి మాత్రమే వర్తించు', 'nt15.onlyGroup': 'ఈ గ్రూప్‌కి మాత్రమే వర్తించు', 'nt15.onlyHint': 'ఈ సెట్టింగ్‌లు {name}కి మాత్రమే వర్తిస్తాయి', 'nt15.choose': 'టోన్ ఎంచుకోండి'
}
const ta: Record<Notif1215Key, string> = {
  'nt15.row': 'அறிவிப்புகள்', 'nt15.rowHint': 'இந்தத் தொடர்புக்கான அறிவிப்பு & அழைப்பு ஒலியை மாற்றவும்', 'nt15.rowHintGroup': 'இந்தக் குழுவுக்கான அறிவிப்பு ஒலியை மாற்றவும்',
  'nt15.msgTitle': 'அறிவிப்பு ஒலி', 'nt15.msgHint': 'இந்தத் தொடர்பிடமிருந்து வரும் புதிய செய்திகளுக்கான ஒலியைத் தேர்ந்தெடுக்கவும்', 'nt15.msgHintGroup': 'இந்தக் குழுவின் புதிய செய்திகளுக்கான ஒலியைத் தேர்ந்தெடுக்கவும்',
  'nt15.callTitle': 'அழைப்பு ஒலி', 'nt15.callHint': 'இந்தத் தொடர்பு உங்களை அழைக்கும்போது ஒலிக்கும் ஒலியைத் தேர்ந்தெடுக்கவும்',
  'nt15.play': 'ஒலியை இயக்கு', 'nt15.stop': 'நிறுத்து', 'nt15.noPreview': 'உங்கள் ஃபோனின் சொந்த ரிங்டோன் ஒலிக்கும்',
  'nt15.vibrate': 'அதிர்வு', 'nt15.vibrateHint': 'இந்தத் தொடர்புக்கு அதிர்வு', 'nt15.vibrateHintGroup': 'இந்தக் குழுவுக்கு அதிர்வு',
  'nt15.only': 'இந்தத் தொடர்புக்கு மட்டும் பொருந்தும்', 'nt15.onlyGroup': 'இந்தக் குழுவுக்கு மட்டும் பொருந்தும்', 'nt15.onlyHint': 'இந்த அமைப்புகள் {name}க்கு மட்டுமே பொருந்தும்', 'nt15.choose': 'ஒலியைத் தேர்ந்தெடு'
}
const hi: Record<Notif1215Key, string> = {
  'nt15.row': 'नोटिफ़िकेशन', 'nt15.rowHint': 'इस कॉन्टैक्ट के लिए नोटिफ़िकेशन और कॉल टोन बदलें', 'nt15.rowHintGroup': 'इस ग्रुप के लिए नोटिफ़िकेशन टोन बदलें',
  'nt15.msgTitle': 'नोटिफ़िकेशन टोन', 'nt15.msgHint': 'इस कॉन्टैक्ट के नए मैसेज के लिए टोन चुनें', 'nt15.msgHintGroup': 'इस ग्रुप के नए मैसेज के लिए टोन चुनें',
  'nt15.callTitle': 'कॉलर टोन', 'nt15.callHint': 'जब यह कॉन्टैक्ट आपको कॉल करे, तब की रिंगटोन चुनें',
  'nt15.play': 'टोन चलाएँ', 'nt15.stop': 'रोकें', 'nt15.noPreview': 'आपके फ़ोन की अपनी रिंगटोन बजेगी',
  'nt15.vibrate': 'वाइब्रेट', 'nt15.vibrateHint': 'इस कॉन्टैक्ट के लिए वाइब्रेट', 'nt15.vibrateHintGroup': 'इस ग्रुप के लिए वाइब्रेट',
  'nt15.only': 'सिर्फ़ इस कॉन्टैक्ट पर लागू', 'nt15.onlyGroup': 'सिर्फ़ इस ग्रुप पर लागू', 'nt15.onlyHint': 'ये सेटिंग्स सिर्फ़ {name} पर लागू होंगी', 'nt15.choose': 'टोन चुनें'
}
export const notif1215Strings: Record<'en' | 'te' | 'ta' | 'hi', Record<Notif1215Key, string>> = { en, te, ta, hi }
export function useNotif1215T(): (k: Notif1215Key, vars?: Record<string, string | number>) => string {
  const lang = useAppPrefs((s) => s.language)
  return useCallback((k: Notif1215Key, vars?: Record<string, string | number>) => {
    let s = (notif1215Strings as Record<string, Record<Notif1215Key, string>>)[lang]?.[k] ?? en[k]
    for (const [n, v] of Object.entries(vars ?? {})) s = s.replace(`{${n}}`, String(v))
    return s
  }, [lang])
}
