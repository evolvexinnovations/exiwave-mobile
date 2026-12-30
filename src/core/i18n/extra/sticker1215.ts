import { useCallback } from 'react'
import { useAppPrefs } from '../../prefs/appPrefs'

/** 15 Dec (owner): WhatsApp-style sticker sheet on long press; stickers aren't saved to the gallery. */
const en = {
  'stk15.favourite': 'Add to favourites',
  'stk15.isFavourite': 'In your favourites',
  'stk15.edit': 'Edit',
  'stk15.create': 'Create your own',
  'stk15.select': 'Select message',
  'stk15.from': 'ExiWave sticker'
}
export type Sticker1215Key = keyof typeof en
const te: Record<Sticker1215Key, string> = { 'stk15.favourite': 'ఇష్టమైనవాటికి జోడించండి', 'stk15.isFavourite': 'మీ ఇష్టమైనవాటిలో ఉంది', 'stk15.edit': 'ఎడిట్', 'stk15.create': 'మీ సొంతది సృష్టించండి', 'stk15.select': 'సందేశాన్ని ఎంచుకోండి', 'stk15.from': 'ExiWave స్టిక్కర్' }
const ta: Record<Sticker1215Key, string> = { 'stk15.favourite': 'பிடித்தவையில் சேர்', 'stk15.isFavourite': 'உங்கள் பிடித்தவையில் உள்ளது', 'stk15.edit': 'திருத்து', 'stk15.create': 'உங்களுடையதை உருவாக்குங்கள்', 'stk15.select': 'செய்தியைத் தேர்ந்தெடு', 'stk15.from': 'ExiWave ஸ்டிக்கர்' }
const hi: Record<Sticker1215Key, string> = { 'stk15.favourite': 'पसंदीदा में जोड़ें', 'stk15.isFavourite': 'आपके पसंदीदा में है', 'stk15.edit': 'एडिट करें', 'stk15.create': 'अपना बनाएँ', 'stk15.select': 'मैसेज चुनें', 'stk15.from': 'ExiWave स्टिकर' }
export const sticker1215Strings: Record<'en' | 'te' | 'ta' | 'hi', Record<Sticker1215Key, string>> = { en, te, ta, hi }
export function useSticker1215T(): (k: Sticker1215Key) => string {
  const lang = useAppPrefs((s) => s.language)
  return useCallback((k: Sticker1215Key) => (sticker1215Strings as Record<string, Record<Sticker1215Key, string>>)[lang]?.[k] ?? en[k], [lang])
}
