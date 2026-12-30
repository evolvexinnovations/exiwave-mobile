import { useCallback } from 'react'
import { useAppPrefs } from '../../prefs/appPrefs'

/** 15 Dec (tester TC7 / TC8): listen to a voice status before posting; the in-app song library. */
const en = {
  'sv15.play': 'Play recording',
  'sv15.pause': 'Pause',
  'sv15.speed': 'Playback speed {x}',
  'sv15.seek': 'Position in the recording',
  'sv15.again': 'Record again',
  'sv15.use': 'Use this recording',
  'sv15.ready': 'Ready — add a caption if you like, then tap send.',
  'sl15.title': 'Choose a song',
  'sl15.search': 'Search songs or artists',
  'sl15.all': 'All',
  'sl15.empty': 'No songs here yet.',
  'sl15.noMatch': 'No songs match “{q}”.',
  'sl15.failed': 'Couldn’t load the songs. Check your connection and try again.',
  'sl15.retry': 'Try again',
  'sl15.preview': 'Preview {name}',
  'sl15.stop': 'Stop preview',
  'sl15.use': 'Use',
  'sl15.downloading': 'Getting the song…',
  'sl15.fromPhone': 'Use a song from your phone',
  'sl15.free': 'Royalty-free music, free to use in your status.'
}
export type StatusVoice1215Key = keyof typeof en
const te: Record<StatusVoice1215Key, string> = {
  'sv15.play': 'రికార్డింగ్ ప్లే చేయండి', 'sv15.pause': 'పాజ్', 'sv15.speed': 'ప్లేబ్యాక్ వేగం {x}', 'sv15.seek': 'రికార్డింగ్‌లో స్థానం',
  'sv15.again': 'మళ్లీ రికార్డ్ చేయండి', 'sv15.use': 'ఈ రికార్డింగ్ వాడండి', 'sv15.ready': 'సిద్ధం — కావాలంటే క్యాప్షన్ జోడించి, పంపు నొక్కండి.',
  'sl15.title': 'పాట ఎంచుకోండి', 'sl15.search': 'పాటలు లేదా కళాకారులను వెతకండి', 'sl15.all': 'అన్నీ', 'sl15.empty': 'ఇక్కడ ఇంకా పాటలు లేవు.',
  'sl15.noMatch': '“{q}”కి సరిపోయే పాటలు లేవు.', 'sl15.failed': 'పాటలు లోడ్ కాలేదు. కనెక్షన్ చూసి మళ్లీ ప్రయత్నించండి.', 'sl15.retry': 'మళ్లీ ప్రయత్నించండి',
  'sl15.preview': '{name} ప్రివ్యూ', 'sl15.stop': 'ప్రివ్యూ ఆపండి', 'sl15.use': 'వాడండి', 'sl15.downloading': 'పాట తెస్తోంది…',
  'sl15.fromPhone': 'మీ ఫోన్‌లోని పాట వాడండి', 'sl15.free': 'రాయల్టీ-ఫ్రీ సంగీతం, మీ స్టేటస్‌లో ఉచితంగా వాడవచ్చు.'
}
const ta: Record<StatusVoice1215Key, string> = {
  'sv15.play': 'பதிவை இயக்கு', 'sv15.pause': 'இடைநிறுத்து', 'sv15.speed': 'இயக்க வேகம் {x}', 'sv15.seek': 'பதிவில் நிலை',
  'sv15.again': 'மீண்டும் பதிவு செய்', 'sv15.use': 'இந்தப் பதிவைப் பயன்படுத்து', 'sv15.ready': 'தயார் — விரும்பினால் தலைப்பைச் சேர்த்து, அனுப்பு என்பதைத் தட்டவும்.',
  'sl15.title': 'பாடலைத் தேர்ந்தெடு', 'sl15.search': 'பாடல்கள் அல்லது கலைஞர்களைத் தேடு', 'sl15.all': 'அனைத்தும்', 'sl15.empty': 'இங்கே இன்னும் பாடல்கள் இல்லை.',
  'sl15.noMatch': '“{q}” உடன் பொருந்தும் பாடல்கள் இல்லை.', 'sl15.failed': 'பாடல்களை ஏற்ற முடியவில்லை. இணைப்பைச் சரிபார்த்து மீண்டும் முயற்சிக்கவும்.', 'sl15.retry': 'மீண்டும் முயற்சி',
  'sl15.preview': '{name} முன்னோட்டம்', 'sl15.stop': 'முன்னோட்டத்தை நிறுத்து', 'sl15.use': 'பயன்படுத்து', 'sl15.downloading': 'பாடலைப் பெறுகிறது…',
  'sl15.fromPhone': 'உங்கள் ஃபோனில் உள்ள பாடலைப் பயன்படுத்து', 'sl15.free': 'ராயல்டி இல்லாத இசை, உங்கள் நிலையில் இலவசமாகப் பயன்படுத்தலாம்.'
}
const hi: Record<StatusVoice1215Key, string> = {
  'sv15.play': 'रिकॉर्डिंग चलाएँ', 'sv15.pause': 'रोकें', 'sv15.speed': 'प्लेबैक स्पीड {x}', 'sv15.seek': 'रिकॉर्डिंग में स्थिति',
  'sv15.again': 'फिर से रिकॉर्ड करें', 'sv15.use': 'यह रिकॉर्डिंग इस्तेमाल करें', 'sv15.ready': 'तैयार — चाहें तो कैप्शन जोड़ें, फिर भेजें दबाएँ।',
  'sl15.title': 'गाना चुनें', 'sl15.search': 'गाने या कलाकार खोजें', 'sl15.all': 'सभी', 'sl15.empty': 'यहाँ अभी कोई गाना नहीं है।',
  'sl15.noMatch': '“{q}” से मिलता कोई गाना नहीं।', 'sl15.failed': 'गाने लोड नहीं हो सके। कनेक्शन जाँचें और फिर कोशिश करें।', 'sl15.retry': 'फिर कोशिश करें',
  'sl15.preview': '{name} प्रीव्यू', 'sl15.stop': 'प्रीव्यू रोकें', 'sl15.use': 'इस्तेमाल करें', 'sl15.downloading': 'गाना ला रहे हैं…',
  'sl15.fromPhone': 'अपने फ़ोन का गाना इस्तेमाल करें', 'sl15.free': 'रॉयल्टी-फ्री संगीत, आपके स्टेटस में मुफ़्त इस्तेमाल के लिए।'
}
export const statusVoice1215Strings: Record<'en' | 'te' | 'ta' | 'hi', Record<StatusVoice1215Key, string>> = { en, te, ta, hi }
export function useStatusVoice1215T(): (k: StatusVoice1215Key, vars?: Record<string, string | number>) => string {
  const lang = useAppPrefs((s) => s.language)
  return useCallback((k: StatusVoice1215Key, vars?: Record<string, string | number>) => {
    let s = (statusVoice1215Strings as Record<string, Record<StatusVoice1215Key, string>>)[lang]?.[k] ?? en[k]
    for (const [n, v] of Object.entries(vars ?? {})) s = s.replace(`{${n}}`, String(v))
    return s
  }, [lang])
}
