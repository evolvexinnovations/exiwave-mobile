import { useCallback } from 'react'
import { useAppPrefs } from '../../prefs/appPrefs'

/** Strings for the offline experience (TC-09, 30 Nov): the notice, friendly network errors, calls offline. */
const en = {
  'net.title': 'No Internet Connection',
  'net.body': 'Please check your internet connection and try again.',
  'net.noInternetBody': 'Connected to a network, but it has no internet access. Please check your connection and try again.',
  'net.strip': 'No internet connection',
  'net.retry': 'Retry',
  'net.checking': 'Checking…',
  'net.dismiss': 'Dismiss',
  'net.back': 'Back online',
  'net.err.offline': 'No internet connection. Please check your connection and try again.',
  'net.err.timeout': 'The connection is slow and the request took too long. Please try again.',
  'net.err.unreachable': 'Couldn’t connect to ExiWave. Please check your connection and try again.',
  'net.err.server': 'ExiWave is temporarily unavailable. Please try again in a moment.',
  'net.call.offline': 'You’re offline. Connect to the internet to make calls.',
  'net.msg.offline': 'You’re offline. Your message will be sent when you’re back online.',
}
export type NetKey = keyof typeof en
const te: Record<NetKey, string> = {
  'net.title': 'ఇంటర్నెట్ కనెక్షన్ లేదు',
  'net.body': 'దయచేసి మీ ఇంటర్నెట్ కనెక్షన్‌ని చూసుకుని మళ్లీ ప్రయత్నించండి.',
  'net.noInternetBody': 'నెట్‌వర్క్‌కి కనెక్ట్ అయ్యారు, కానీ దానిలో ఇంటర్నెట్ లేదు. దయచేసి కనెక్షన్ చూసుకుని మళ్లీ ప్రయత్నించండి.',
  'net.strip': 'ఇంటర్నెట్ కనెక్షన్ లేదు',
  'net.retry': 'మళ్లీ ప్రయత్నించండి',
  'net.checking': 'చూస్తున్నాం…',
  'net.dismiss': 'మూసివేయండి',
  'net.back': 'మళ్లీ ఆన్‌లైన్‌లోకి వచ్చారు',
  'net.err.offline': 'ఇంటర్నెట్ కనెక్షన్ లేదు. దయచేసి కనెక్షన్ చూసుకుని మళ్లీ ప్రయత్నించండి.',
  'net.err.timeout': 'కనెక్షన్ నెమ్మదిగా ఉంది, అభ్యర్థనకు చాలా సమయం పట్టింది. మళ్లీ ప్రయత్నించండి.',
  'net.err.unreachable': 'ExiWaveకి కనెక్ట్ కాలేకపోయాం. దయచేసి కనెక్షన్ చూసుకుని మళ్లీ ప్రయత్నించండి.',
  'net.err.server': 'ExiWave తాత్కాలికంగా అందుబాటులో లేదు. కొద్దిసేపటి తర్వాత మళ్లీ ప్రయత్నించండి.',
  'net.call.offline': 'మీరు ఆఫ్‌లైన్‌లో ఉన్నారు. కాల్స్ చేయడానికి ఇంటర్నెట్‌కి కనెక్ట్ అవ్వండి.',
  'net.msg.offline': 'మీరు ఆఫ్‌లైన్‌లో ఉన్నారు. మళ్లీ ఆన్‌లైన్‌కి వచ్చినప్పుడు మీ మెసేజ్ పంపబడుతుంది.',
}
const ta: Record<NetKey, string> = {
  'net.title': 'இணைய இணைப்பு இல்லை',
  'net.body': 'உங்கள் இணைய இணைப்பைச் சரிபார்த்து மீண்டும் முயற்சிக்கவும்.',
  'net.noInternetBody': 'நெட்வொர்க்குடன் இணைந்துள்ளீர்கள், ஆனால் அதில் இணையம் இல்லை. இணைப்பைச் சரிபார்த்து மீண்டும் முயற்சிக்கவும்.',
  'net.strip': 'இணைய இணைப்பு இல்லை',
  'net.retry': 'மீண்டும் முயற்சி',
  'net.checking': 'சரிபார்க்கிறது…',
  'net.dismiss': 'மூடு',
  'net.back': 'மீண்டும் ஆன்லைனில்',
  'net.err.offline': 'இணைய இணைப்பு இல்லை. இணைப்பைச் சரிபார்த்து மீண்டும் முயற்சிக்கவும்.',
  'net.err.timeout': 'இணைப்பு மெதுவாக உள்ளது, கோரிக்கைக்கு அதிக நேரம் ஆனது. மீண்டும் முயற்சிக்கவும்.',
  'net.err.unreachable': 'ExiWave உடன் இணைக்க முடியவில்லை. இணைப்பைச் சரிபார்த்து மீண்டும் முயற்சிக்கவும்.',
  'net.err.server': 'ExiWave தற்காலிகமாகக் கிடைக்கவில்லை. சிறிது நேரம் கழித்து மீண்டும் முயற்சிக்கவும்.',
  'net.call.offline': 'நீங்கள் ஆஃப்லைனில் உள்ளீர்கள். அழைப்புகளைச் செய்ய இணையத்துடன் இணையுங்கள்.',
  'net.msg.offline': 'நீங்கள் ஆஃப்லைனில் உள்ளீர்கள். மீண்டும் ஆன்லைனுக்கு வந்ததும் உங்கள் செய்தி அனுப்பப்படும்.',
}
const hi: Record<NetKey, string> = {
  'net.title': 'इंटरनेट कनेक्शन नहीं है',
  'net.body': 'कृपया अपना इंटरनेट कनेक्शन जांचें और फिर से कोशिश करें।',
  'net.noInternetBody': 'नेटवर्क से जुड़े हैं, लेकिन उस पर इंटरनेट नहीं है। कृपया कनेक्शन जांचें और फिर से कोशिश करें।',
  'net.strip': 'इंटरनेट कनेक्शन नहीं है',
  'net.retry': 'फिर से कोशिश करें',
  'net.checking': 'जांच रहे हैं…',
  'net.dismiss': 'बंद करें',
  'net.back': 'वापस ऑनलाइन',
  'net.err.offline': 'इंटरनेट कनेक्शन नहीं है। कृपया कनेक्शन जांचें और फिर से कोशिश करें।',
  'net.err.timeout': 'कनेक्शन धीमा है और अनुरोध में बहुत समय लगा। फिर से कोशिश करें।',
  'net.err.unreachable': 'ExiWave से कनेक्ट नहीं हो सका। कृपया कनेक्शन जांचें और फिर से कोशिश करें।',
  'net.err.server': 'ExiWave अभी अस्थायी रूप से उपलब्ध नहीं है। थोड़ी देर में फिर से कोशिश करें।',
  'net.call.offline': 'आप ऑफ़लाइन हैं। कॉल करने के लिए इंटरनेट से कनेक्ट करें।',
  'net.msg.offline': 'आप ऑफ़लाइन हैं। वापस ऑनलाइन आने पर आपका मैसेज भेज दिया जाएगा।',
}
export const netStrings: Record<'en' | 'te' | 'ta' | 'hi', Record<NetKey, string>> = { en, te, ta, hi }
export function useNetT(): (k: NetKey) => string {
  const lang = useAppPrefs((s) => s.language)
  return useCallback((k: NetKey) => (netStrings as Record<string, Record<NetKey, string>>)[lang]?.[k] ?? en[k], [lang])
}
export function netNow(k: NetKey): string {
  let lang = 'en'
  try { lang = useAppPrefs.getState().language } catch { /* prefs not loaded yet */ }
  return (netStrings as Record<string, Record<NetKey, string>>)[lang]?.[k] ?? en[k]
}
