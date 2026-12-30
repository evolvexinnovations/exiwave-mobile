import { useCallback } from 'react'
import { useAppPrefs } from '../../prefs/appPrefs'

/** 3 Dec (owner): scheduled messages in chats. */
const en = {
  'sm.title': 'Schedule message',
  'sm.hint': 'Hold the send button to schedule. ExiWave sends it at that time, end-to-end encrypted, even if your phone is off.',
  'sm.1h': 'In 1 hour',
  'sm.tonight': 'Tonight, 8 PM',
  'sm.tomorrow': 'Tomorrow, 9 AM',
  'sm.monday': 'Monday, 9 AM',
  'sm.custom': 'Pick date & time',
  'sm.when': 'Send on',
  'sm.action': 'Schedule',
  'sm.invalid': 'Pick a time at least 2 minutes from now and within 30 days.',
  'sm.done': 'Scheduled for {when}',
  'sm.failed': 'Couldn’t schedule this message',
  'sm.banner': '{n} scheduled',
  'sm.bannerOne': '1 scheduled message',
  'sm.list': 'Scheduled messages',
  'sm.none': 'Nothing scheduled in this chat',
  'sm.sendNow': 'Send now',
  'sm.change': 'Change time',
  'sm.delete': 'Delete',
  'sm.deleteQ': 'Delete this scheduled message? It won’t be sent.',
  'sm.st.SCHEDULED': 'Waiting',
  'sm.st.SENDING': 'Sending…',
  'sm.st.NEEDS_PHONE': 'Will be sent from this phone',
  'sm.st.FAILED': 'Not sent',
  'sm.noText': 'Scheduling works for text messages.',
  'sm.editing': 'Finish editing first.'
}
export type SmKey = keyof typeof en

const te: Record<SmKey, string> = {
  'sm.title': 'సందేశాన్ని షెడ్యూల్ చేయండి',
  'sm.hint': 'షెడ్యూల్ చేయడానికి పంపు బటన్‌ను నొక్కి పట్టుకోండి. మీ ఫోన్ ఆఫ్‌లో ఉన్నా ExiWave ఆ సమయానికి ఎండ్-టు-ఎండ్ ఎన్‌క్రిప్ట్ చేసి పంపుతుంది.',
  'sm.1h': '1 గంటలో',
  'sm.tonight': 'ఈ రాత్రి 8 గంటలకు',
  'sm.tomorrow': 'రేపు ఉదయం 9 గంటలకు',
  'sm.monday': 'సోమవారం ఉదయం 9 గంటలకు',
  'sm.custom': 'తేదీ & సమయం ఎంచుకోండి',
  'sm.when': 'పంపే సమయం',
  'sm.action': 'షెడ్యూల్ చేయండి',
  'sm.invalid': 'ఇప్పటి నుండి కనీసం 2 నిమిషాల తర్వాత, 30 రోజుల్లోపు సమయాన్ని ఎంచుకోండి.',
  'sm.done': '{when}కి షెడ్యూల్ అయింది',
  'sm.failed': 'ఈ సందేశాన్ని షెడ్యూల్ చేయలేకపోయాం',
  'sm.banner': '{n} షెడ్యూల్ అయ్యాయి',
  'sm.bannerOne': '1 షెడ్యూల్ అయిన సందేశం',
  'sm.list': 'షెడ్యూల్ అయిన సందేశాలు',
  'sm.none': 'ఈ చాట్‌లో ఏదీ షెడ్యూల్ కాలేదు',
  'sm.sendNow': 'ఇప్పుడే పంపండి',
  'sm.change': 'సమయం మార్చండి',
  'sm.delete': 'తొలగించండి',
  'sm.deleteQ': 'ఈ షెడ్యూల్ సందేశాన్ని తొలగించాలా? ఇది పంపబడదు.',
  'sm.st.SCHEDULED': 'వేచి ఉంది',
  'sm.st.SENDING': 'పంపుతోంది…',
  'sm.st.NEEDS_PHONE': 'ఈ ఫోన్ నుండి పంపబడుతుంది',
  'sm.st.FAILED': 'పంపబడలేదు',
  'sm.noText': 'షెడ్యూలింగ్ టెక్స్ట్ సందేశాలకు పనిచేస్తుంది.',
  'sm.editing': 'ముందు సవరణ పూర్తి చేయండి.'
}

const ta: Record<SmKey, string> = {
  'sm.title': 'செய்தியைத் திட்டமிடு',
  'sm.hint': 'திட்டமிட அனுப்பு பொத்தானை அழுத்திப் பிடிக்கவும். உங்கள் தொலைபேசி அணைந்திருந்தாலும் ExiWave அந்த நேரத்தில் முழு மறைகுறியாக்கத்துடன் அனுப்பும்.',
  'sm.1h': '1 மணி நேரத்தில்',
  'sm.tonight': 'இன்று இரவு 8 மணி',
  'sm.tomorrow': 'நாளை காலை 9 மணி',
  'sm.monday': 'திங்கள் காலை 9 மணி',
  'sm.custom': 'தேதி & நேரம் தேர்ந்தெடு',
  'sm.when': 'அனுப்பும் நேரம்',
  'sm.action': 'திட்டமிடு',
  'sm.invalid': 'இப்போதிலிருந்து குறைந்தது 2 நிமிடங்களுக்குப் பிறகு, 30 நாட்களுக்குள் ஒரு நேரத்தைத் தேர்ந்தெடுக்கவும்.',
  'sm.done': '{when}க்குத் திட்டமிடப்பட்டது',
  'sm.failed': 'இந்தச் செய்தியைத் திட்டமிட முடியவில்லை',
  'sm.banner': '{n} திட்டமிடப்பட்டவை',
  'sm.bannerOne': '1 திட்டமிடப்பட்ட செய்தி',
  'sm.list': 'திட்டமிடப்பட்ட செய்திகள்',
  'sm.none': 'இந்த அரட்டையில் எதுவும் திட்டமிடப்படவில்லை',
  'sm.sendNow': 'இப்போதே அனுப்பு',
  'sm.change': 'நேரத்தை மாற்று',
  'sm.delete': 'நீக்கு',
  'sm.deleteQ': 'இந்தத் திட்டமிட்ட செய்தியை நீக்கவா? இது அனுப்பப்படாது.',
  'sm.st.SCHEDULED': 'காத்திருக்கிறது',
  'sm.st.SENDING': 'அனுப்புகிறது…',
  'sm.st.NEEDS_PHONE': 'இந்தத் தொலைபேசியிலிருந்து அனுப்பப்படும்',
  'sm.st.FAILED': 'அனுப்பப்படவில்லை',
  'sm.noText': 'உரைச் செய்திகளுக்கு மட்டுமே திட்டமிடல் வேலை செய்யும்.',
  'sm.editing': 'முதலில் திருத்தத்தை முடிக்கவும்.'
}

const hi: Record<SmKey, string> = {
  'sm.title': 'मैसेज शेड्यूल करें',
  'sm.hint': 'शेड्यूल करने के लिए भेजें बटन दबाकर रखें। आपका फ़ोन बंद हो तब भी ExiWave उसी समय एंड-टू-एंड एन्क्रिप्टेड भेजेगा।',
  'sm.1h': '1 घंटे में',
  'sm.tonight': 'आज रात 8 बजे',
  'sm.tomorrow': 'कल सुबह 9 बजे',
  'sm.monday': 'सोमवार सुबह 9 बजे',
  'sm.custom': 'तारीख़ और समय चुनें',
  'sm.when': 'भेजने का समय',
  'sm.action': 'शेड्यूल करें',
  'sm.invalid': 'अभी से कम से कम 2 मिनट बाद और 30 दिनों के अंदर का समय चुनें।',
  'sm.done': '{when} के लिए शेड्यूल हुआ',
  'sm.failed': 'यह मैसेज शेड्यूल नहीं हो सका',
  'sm.banner': '{n} शेड्यूल किए गए',
  'sm.bannerOne': '1 शेड्यूल किया गया मैसेज',
  'sm.list': 'शेड्यूल किए गए मैसेज',
  'sm.none': 'इस चैट में कुछ शेड्यूल नहीं है',
  'sm.sendNow': 'अभी भेजें',
  'sm.change': 'समय बदलें',
  'sm.delete': 'हटाएँ',
  'sm.deleteQ': 'यह शेड्यूल किया गया मैसेज हटाएँ? यह नहीं भेजा जाएगा।',
  'sm.st.SCHEDULED': 'इंतज़ार में',
  'sm.st.SENDING': 'भेजा जा रहा है…',
  'sm.st.NEEDS_PHONE': 'इस फ़ोन से भेजा जाएगा',
  'sm.st.FAILED': 'नहीं भेजा गया',
  'sm.noText': 'शेड्यूल सिर्फ़ टेक्स्ट मैसेज के लिए है।',
  'sm.editing': 'पहले एडिट पूरा करें।'
}

export const scheduledStrings: Record<'en' | 'te' | 'ta' | 'hi', Record<SmKey, string>> = { en, te, ta, hi }

function fill(s: string, v?: Record<string, string | number>): string {
  return v ? s.replace(/\{(\w+)\}/g, (_, k: string) => (v[k] !== undefined ? String(v[k]) : `{${k}}`)) : s
}
export function useSmT(): (k: SmKey, v?: Record<string, string | number>) => string {
  const lang = useAppPrefs((s) => s.language)
  return useCallback((k: SmKey, v?: Record<string, string | number>) => fill((scheduledStrings as Record<string, Record<SmKey, string>>)[lang]?.[k] ?? en[k], v), [lang])
}
