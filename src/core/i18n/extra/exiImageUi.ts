import { useCallback } from 'react'
import { useAppPrefs } from '../../prefs/appPrefs'

/** Exi image cards (2 Dec). */
const en = {
  'xi.save': 'Save to gallery',
  'xi.share': 'Share',
  'xi.saved': 'Saved to your gallery',
  'xi.saveFailed': 'Couldn’t save the image',
  'xi.left': '{left} of {limit} images left',
  'xi.none': 'No images left',
  'xi.lost': 'This image is no longer on this phone.',
  'xi.sugg': 'Create an image'
}
export type ExiImageKey = keyof typeof en
const te: Record<ExiImageKey, string> = {
  'xi.save': 'గ్యాలరీలో సేవ్ చేయండి', 'xi.share': 'షేర్ చేయండి', 'xi.saved': 'గ్యాలరీలో సేవ్ అయింది', 'xi.saveFailed': 'చిత్రాన్ని సేవ్ చేయలేకపోయాం',
  'xi.left': '{limit}లో {left} చిత్రాలు మిగిలాయి', 'xi.none': 'చిత్రాలు మిగలలేదు', 'xi.lost': 'ఈ చిత్రం ఇప్పుడు ఈ ఫోన్‌లో లేదు.', 'xi.sugg': 'చిత్రం సృష్టించండి'
}
const ta: Record<ExiImageKey, string> = {
  'xi.save': 'கேலரியில் சேமி', 'xi.share': 'பகிர்', 'xi.saved': 'கேலரியில் சேமிக்கப்பட்டது', 'xi.saveFailed': 'படத்தைச் சேமிக்க முடியவில்லை',
  'xi.left': '{limit}-இல் {left} படங்கள் மீதம்', 'xi.none': 'படங்கள் மீதமில்லை', 'xi.lost': 'இந்தப் படம் இப்போது இந்த போனில் இல்லை.', 'xi.sugg': 'படம் உருவாக்கு'
}
const hi: Record<ExiImageKey, string> = {
  'xi.save': 'गैलरी में सेव करें', 'xi.share': 'शेयर करें', 'xi.saved': 'गैलरी में सेव हो गई', 'xi.saveFailed': 'तस्वीर सेव नहीं हो सकी',
  'xi.left': '{limit} में से {left} तस्वीरें बाकी', 'xi.none': 'कोई तस्वीर बाकी नहीं', 'xi.lost': 'यह तस्वीर अब इस फ़ोन पर नहीं है।', 'xi.sugg': 'तस्वीर बनाएँ'
}
export const exiImageStrings: Record<'en' | 'te' | 'ta' | 'hi', Record<ExiImageKey, string>> = { en, te, ta, hi }
export function useExiImageT(): (k: ExiImageKey, v?: Record<string, string | number>) => string {
  const lang = useAppPrefs((s) => s.language)
  return useCallback((k: ExiImageKey, v?: Record<string, string | number>) => {
    const s = (exiImageStrings as Record<string, Record<ExiImageKey, string>>)[lang]?.[k] ?? en[k]
    return v ? s.replace(/\{(\w+)\}/g, (m, key) => (v[key] !== undefined ? String(v[key]) : m)) : s
  }, [lang])
}
