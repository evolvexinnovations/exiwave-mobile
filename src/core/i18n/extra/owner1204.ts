import { useCallback } from 'react'
import { useAppPrefs } from '../../prefs/appPrefs'

/** Owner requests (4 Dec): invite with QR, open at unread, sign-up by country. */
const en = {
  'o4.inv.title': 'Invite a friend',
  'o4.inv.menu': 'Invite a friend',
  'o4.inv.lead': 'Let your friend scan this code with their phone camera, or send them the link.',
  'o4.inv.text': 'Join me on ExiWave — private messaging & calls. Download: {url}',
  'o4.inv.shareLink': 'Share link',
  'o4.inv.shareQr': 'Send QR code',
  'o4.inv.copy': 'Copy link',
  'o4.inv.copied': 'Link copied',
  'o4.inv.qrFailed': 'Couldn’t make the picture. The link was shared instead.',
  'o4.inv.scanHint': 'Scan to get ExiWave',
  'o4.unread.one': '1 unread message',
  'o4.unread.many': '{n} unread messages',
  'o4.country.blocked': 'ExiWave isn’t available for numbers from {country} yet.',
  'o4.country.blockedGeneric': 'ExiWave isn’t available for numbers from this country yet.'
}
export type O4Key = keyof typeof en
const te: Record<O4Key, string> = {
  'o4.inv.title': 'స్నేహితుడిని ఆహ్వానించండి',
  'o4.inv.menu': 'స్నేహితుడిని ఆహ్వానించండి',
  'o4.inv.lead': 'మీ స్నేహితుడు తన ఫోన్ కెమెరాతో ఈ కోడ్‌ను స్కాన్ చేయనివ్వండి, లేదా లింక్ పంపండి.',
  'o4.inv.text': 'ExiWaveలో నాతో చేరండి — ప్రైవేట్ మెసేజింగ్ & కాల్స్. డౌన్‌లోడ్: {url}',
  'o4.inv.shareLink': 'లింక్ షేర్ చేయండి',
  'o4.inv.shareQr': 'QR కోడ్ పంపండి',
  'o4.inv.copy': 'లింక్ కాపీ చేయండి',
  'o4.inv.copied': 'లింక్ కాపీ అయింది',
  'o4.inv.qrFailed': 'చిత్రం తయారు చేయలేకపోయాం. బదులుగా లింక్ షేర్ చేశాం.',
  'o4.inv.scanHint': 'ExiWave కోసం స్కాన్ చేయండి',
  'o4.unread.one': '1 చదవని సందేశం',
  'o4.unread.many': '{n} చదవని సందేశాలు',
  'o4.country.blocked': '{country} నంబర్లకు ExiWave ఇంకా అందుబాటులో లేదు.',
  'o4.country.blockedGeneric': 'ఈ దేశపు నంబర్లకు ExiWave ఇంకా అందుబాటులో లేదు.'
}
const ta: Record<O4Key, string> = {
  'o4.inv.title': 'நண்பரை அழைக்கவும்',
  'o4.inv.menu': 'நண்பரை அழைக்கவும்',
  'o4.inv.lead': 'உங்கள் நண்பர் தன் ஃபோன் கேமராவால் இந்தக் குறியீட்டை ஸ்கேன் செய்யட்டும், அல்லது இணைப்பை அனுப்புங்கள்.',
  'o4.inv.text': 'ExiWave-ல் என்னுடன் சேருங்கள் — தனிப்பட்ட செய்திகள் & அழைப்புகள். பதிவிறக்க: {url}',
  'o4.inv.shareLink': 'இணைப்பைப் பகிர்',
  'o4.inv.shareQr': 'QR குறியீட்டை அனுப்பு',
  'o4.inv.copy': 'இணைப்பை நகலெடு',
  'o4.inv.copied': 'இணைப்பு நகலெடுக்கப்பட்டது',
  'o4.inv.qrFailed': 'படத்தை உருவாக்க முடியவில்லை. பதிலாக இணைப்பு பகிரப்பட்டது.',
  'o4.inv.scanHint': 'ExiWave பெற ஸ்கேன் செய்யவும்',
  'o4.unread.one': '1 படிக்காத செய்தி',
  'o4.unread.many': '{n} படிக்காத செய்திகள்',
  'o4.country.blocked': '{country} எண்களுக்கு ExiWave இன்னும் கிடைக்கவில்லை.',
  'o4.country.blockedGeneric': 'இந்த நாட்டு எண்களுக்கு ExiWave இன்னும் கிடைக்கவில்லை.'
}
const hi: Record<O4Key, string> = {
  'o4.inv.title': 'किसी दोस्त को बुलाएँ',
  'o4.inv.menu': 'किसी दोस्त को बुलाएँ',
  'o4.inv.lead': 'आपका दोस्त अपने फ़ोन के कैमरे से यह कोड स्कैन करे, या उसे लिंक भेजें।',
  'o4.inv.text': 'ExiWave पर मेरे साथ जुड़ें — निजी मैसेजिंग और कॉल। डाउनलोड: {url}',
  'o4.inv.shareLink': 'लिंक शेयर करें',
  'o4.inv.shareQr': 'QR कोड भेजें',
  'o4.inv.copy': 'लिंक कॉपी करें',
  'o4.inv.copied': 'लिंक कॉपी हो गया',
  'o4.inv.qrFailed': 'तस्वीर नहीं बन सकी। उसकी जगह लिंक शेयर किया गया।',
  'o4.inv.scanHint': 'ExiWave पाने के लिए स्कैन करें',
  'o4.unread.one': '1 बिना पढ़ा संदेश',
  'o4.unread.many': '{n} बिना पढ़े संदेश',
  'o4.country.blocked': '{country} के नंबरों के लिए ExiWave अभी उपलब्ध नहीं है।',
  'o4.country.blockedGeneric': 'इस देश के नंबरों के लिए ExiWave अभी उपलब्ध नहीं है।'
}
export const o4Strings: Record<'en' | 'te' | 'ta' | 'hi', Record<O4Key, string>> = { en, te, ta, hi }
function pick(lang: string, k: O4Key, vars?: Record<string, string | number>): string {
  let s = (o4Strings as Record<string, Record<O4Key, string>>)[lang]?.[k] ?? en[k]
  for (const [n, v] of Object.entries(vars ?? {})) s = s.split(`{${n}}`).join(String(v))
  return s
}
export function useO4T(): (k: O4Key, vars?: Record<string, string | number>) => string {
  const lang = useAppPrefs((s) => s.language)
  return useCallback((k: O4Key, vars?: Record<string, string | number>) => pick(lang, k, vars), [lang])
}
export function o4Now(k: O4Key, vars?: Record<string, string | number>): string { return pick(useAppPrefs.getState().language, k, vars) }
