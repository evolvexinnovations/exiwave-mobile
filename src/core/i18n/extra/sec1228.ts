import { useCallback } from 'react'
import { useAppPrefs } from '../../prefs/appPrefs'

/** 28 Dec (owner): the security-code notice is opt-in, like WhatsApp's "Show security notifications". */
const en = {
  'sec.show': 'Show security notifications',
  'sec.show.sub': 'Tell me in the chat when a contact’s security code changes (for example after they reinstall ExiWave or change phone). Your messages stay end-to-end encrypted either way.',
  'lk.found1': '1 chat found · Tap to unlock',
  'lk.foundN': '{n} chats found · Tap to unlock',
  'tsv.current': 'Enter your current PIN',
  'tsv.currentHint': 'To change your two-step verification PIN, first enter the PIN you use now.',
  'rs.backupRunning': 'A backup is being made on this phone. You can type your password now; Restore becomes available when it finishes.'
}
export type Sec1228Key = keyof typeof en
const te: Record<Sec1228Key, string> = {
  'sec.show': 'భద్రతా నోటిఫికేషన్‌లు చూపించు',
  'sec.show.sub': 'కాంటాక్ట్ భద్రతా కోడ్ మారినప్పుడు (ఉదా: ExiWave మళ్లీ ఇన్‌స్టాల్ చేసినప్పుడు లేదా ఫోన్ మార్చినప్పుడు) చాట్‌లో చెప్పు. ఎలాగైనా మీ మెసేజ్‌లు ఎండ్-టు-ఎండ్ ఎన్‌క్రిప్ట్ అయ్యే ఉంటాయి.',
  'lk.found1': '1 చాట్ దొరికింది · అన్‌లాక్ చేయడానికి నొక్కండి',
  'lk.foundN': '{n} చాట్‌లు దొరికాయి · అన్‌లాక్ చేయడానికి నొక్కండి',
  'tsv.current': 'మీ ప్రస్తుత PIN ఎంటర్ చేయండి',
  'tsv.currentHint': 'టూ-స్టెప్ వెరిఫికేషన్ PIN మార్చడానికి, ముందుగా ఇప్పుడు వాడుతున్న PIN ఎంటర్ చేయండి.',
  'rs.backupRunning': 'ఈ ఫోన్‌లో బ్యాకప్ జరుగుతోంది. మీ పాస్‌వర్డ్ ఇప్పుడే టైప్ చేయవచ్చు; అది పూర్తయ్యాక రీస్టోర్ అందుబాటులోకి వస్తుంది.'
}
const ta: Record<Sec1228Key, string> = {
  'sec.show': 'பாதுகாப்பு அறிவிப்புகளைக் காட்டு',
  'sec.show.sub': 'ஒரு தொடர்பின் பாதுகாப்புக் குறியீடு மாறும்போது (எ.கா. ExiWave-ஐ மீண்டும் நிறுவும்போது அல்லது போன் மாற்றும்போது) அரட்டையில் சொல். எப்படியிருந்தாலும் உங்கள் செய்திகள் எண்ட்-டு-எண்ட் மறைகுறியாக்கப்பட்டே இருக்கும்.',
  'lk.found1': '1 அரட்டை கிடைத்தது · திறக்கத் தட்டவும்',
  'lk.foundN': '{n} அரட்டைகள் கிடைத்தன · திறக்கத் தட்டவும்',
  'tsv.current': 'உங்கள் தற்போதைய PIN-ஐ உள்ளிடவும்',
  'tsv.currentHint': 'இரண்டு-படி சரிபார்ப்பு PIN-ஐ மாற்ற, முதலில் இப்போது பயன்படுத்தும் PIN-ஐ உள்ளிடவும்.',
  'rs.backupRunning': 'இந்த போனில் காப்புப்பிரதி எடுக்கப்படுகிறது. கடவுச்சொல்லை இப்போதே தட்டச்சு செய்யலாம்; அது முடிந்ததும் மீட்டமைக்கலாம்.'
}
const hi: Record<Sec1228Key, string> = {
  'sec.show': 'सुरक्षा सूचनाएँ दिखाएँ',
  'sec.show.sub': 'जब किसी संपर्क का सुरक्षा कोड बदले (जैसे ExiWave दोबारा इंस्टॉल करने या फ़ोन बदलने पर) तो चैट में बताएँ। आपके संदेश हर हाल में एंड-टू-एंड एन्क्रिप्टेड रहते हैं।',
  'lk.found1': '1 चैट मिली · खोलने के लिए टैप करें',
  'lk.foundN': '{n} चैट मिलीं · खोलने के लिए टैप करें',
  'tsv.current': 'अपना मौजूदा PIN डालें',
  'tsv.currentHint': 'टू-स्टेप वेरिफ़िकेशन PIN बदलने के लिए, पहले अभी वाला PIN डालें।',
  'rs.backupRunning': 'इस फ़ोन पर बैकअप बन रहा है। आप अभी पासवर्ड टाइप कर सकते हैं; पूरा होने पर रीस्टोर उपलब्ध होगा।'
}
export const sec1228Strings: Record<'en' | 'te' | 'ta' | 'hi', Record<Sec1228Key, string>> = { en, te, ta, hi }
export function useSec1228T(): (k: Sec1228Key) => string {
  const lang = useAppPrefs((s) => s.language)
  return useCallback((k: Sec1228Key) => (sec1228Strings as Record<string, Record<Sec1228Key, string>>)[lang]?.[k] ?? en[k], [lang])
}
