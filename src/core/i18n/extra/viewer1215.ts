import { useCallback } from 'react'
import { useAppPrefs } from '../../prefs/appPrefs'

/** 15 Dec (owner): WhatsApp-style photo / video viewer menu. */
const en = {
  'vw15.save': 'Save to phone', 'vw15.saved': 'Saved to your gallery', 'vw15.saveFailed': 'Couldn’t save. Allow photo access in system Settings.',
  'vw15.forward': 'Forward', 'vw15.edit': 'Edit', 'vw15.share': 'Share', 'vw15.star': 'Star', 'vw15.unstar': 'Unstar',
  'vw15.show': 'Show in chat', 'vw15.sticker': 'Create sticker', 'vw15.exi': 'Ask Exi', 'vw15.delete': 'Delete', 'vw15.report': 'Report', 'vw15.you': 'You', 'vw15.more': 'More options'
}
export type Viewer1215Key = keyof typeof en
const te: Record<Viewer1215Key, string> = {
  'vw15.save': 'ఫోన్‌లో సేవ్ చేయండి', 'vw15.saved': 'మీ గ్యాలరీలో సేవ్ అయింది', 'vw15.saveFailed': 'సేవ్ కాలేదు. సిస్టమ్ సెట్టింగ్స్‌లో ఫోటో యాక్సెస్ అనుమతించండి.',
  'vw15.forward': 'ఫార్వర్డ్', 'vw15.edit': 'ఎడిట్', 'vw15.share': 'షేర్', 'vw15.star': 'స్టార్', 'vw15.unstar': 'స్టార్ తీసివేయండి',
  'vw15.show': 'చాట్‌లో చూపించు', 'vw15.sticker': 'స్టిక్కర్ సృష్టించండి', 'vw15.exi': 'Exiని అడగండి', 'vw15.delete': 'తొలగించు', 'vw15.report': 'రిపోర్ట్', 'vw15.you': 'మీరు', 'vw15.more': 'మరిన్ని ఎంపికలు'
}
const ta: Record<Viewer1215Key, string> = {
  'vw15.save': 'ஃபோனில் சேமி', 'vw15.saved': 'உங்கள் கேலரியில் சேமிக்கப்பட்டது', 'vw15.saveFailed': 'சேமிக்க முடியவில்லை. சிஸ்டம் அமைப்புகளில் புகைப்பட அணுகலை அனுமதிக்கவும்.',
  'vw15.forward': 'முன்னனுப்பு', 'vw15.edit': 'திருத்து', 'vw15.share': 'பகிர்', 'vw15.star': 'நட்சத்திரமிடு', 'vw15.unstar': 'நட்சத்திரத்தை நீக்கு',
  'vw15.show': 'அரட்டையில் காட்டு', 'vw15.sticker': 'ஸ்டிக்கர் உருவாக்கு', 'vw15.exi': 'Exi-யிடம் கேள்', 'vw15.delete': 'நீக்கு', 'vw15.report': 'புகாரளி', 'vw15.you': 'நீங்கள்', 'vw15.more': 'மேலும் விருப்பங்கள்'
}
const hi: Record<Viewer1215Key, string> = {
  'vw15.save': 'फ़ोन में सेव करें', 'vw15.saved': 'आपकी गैलरी में सेव हो गया', 'vw15.saveFailed': 'सेव नहीं हुआ। सिस्टम सेटिंग्स में फ़ोटो एक्सेस की अनुमति दें।',
  'vw15.forward': 'फ़ॉरवर्ड', 'vw15.edit': 'एडिट', 'vw15.share': 'शेयर', 'vw15.star': 'स्टार करें', 'vw15.unstar': 'स्टार हटाएँ',
  'vw15.show': 'चैट में दिखाएँ', 'vw15.sticker': 'स्टिकर बनाएँ', 'vw15.exi': 'Exi से पूछें', 'vw15.delete': 'हटाएँ', 'vw15.report': 'रिपोर्ट करें', 'vw15.you': 'आप', 'vw15.more': 'और विकल्प'
}
export const viewer1215Strings: Record<'en' | 'te' | 'ta' | 'hi', Record<Viewer1215Key, string>> = { en, te, ta, hi }
export function useViewer1215T(): (k: Viewer1215Key) => string {
  const lang = useAppPrefs((s) => s.language)
  return useCallback((k: Viewer1215Key) => (viewer1215Strings as Record<string, Record<Viewer1215Key, string>>)[lang]?.[k] ?? en[k], [lang])
}
