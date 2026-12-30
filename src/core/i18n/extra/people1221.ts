import { useCallback } from 'react'
import { useAppPrefs } from '../../prefs/appPrefs'

/** 21 Dec (tester row 1): choosing several people at once — groups, circles and channel invites. */
const en = {
  'pp.title': 'Choose people',
  'pp.search': 'Search contacts',
  'pp.selectAll': 'Select all ({n})',
  'pp.clearAll': 'Clear all',
  'pp.selected': '{n} selected',
  'pp.add': 'Add',
  'pp.addN': 'Add {n}',
  'pp.none': 'No contacts to add',
  'pp.noMatch': 'No contacts match',
  'pp.invite': 'Invite people',
  'pp.inviteN': 'Send invite to {n}',
  'pp.invited': 'Invite sent to {n}',
  'pp.someFailed': 'Sent to {ok}. {fail} could not be sent — try them again.'
}
export type PpKey = keyof typeof en
const te: Record<PpKey, string> = {
  'pp.title': 'వ్యక్తులను ఎంచుకోండి',
  'pp.search': 'కాంటాక్ట్‌లను వెతకండి',
  'pp.selectAll': 'అన్నీ ఎంచుకోండి ({n})',
  'pp.clearAll': 'అన్నీ తీసివేయండి',
  'pp.selected': '{n} ఎంచుకున్నారు',
  'pp.add': 'జోడించండి',
  'pp.addN': '{n} జోడించండి',
  'pp.none': 'జోడించడానికి కాంటాక్ట్‌లు లేవు',
  'pp.noMatch': 'సరిపోలే కాంటాక్ట్‌లు లేవు',
  'pp.invite': 'వ్యక్తులను ఆహ్వానించండి',
  'pp.inviteN': '{n} మందికి ఆహ్వానం పంపండి',
  'pp.invited': '{n} మందికి ఆహ్వానం పంపారు',
  'pp.someFailed': '{ok} మందికి పంపారు. {fail} పంపలేకపోయాం — మళ్లీ ప్రయత్నించండి.'
}
const ta: Record<PpKey, string> = {
  'pp.title': 'நபர்களைத் தேர்ந்தெடுங்கள்',
  'pp.search': 'தொடர்புகளைத் தேடுங்கள்',
  'pp.selectAll': 'அனைத்தையும் தேர்ந்தெடு ({n})',
  'pp.clearAll': 'அனைத்தையும் நீக்கு',
  'pp.selected': '{n} தேர்ந்தெடுக்கப்பட்டது',
  'pp.add': 'சேர்',
  'pp.addN': '{n} சேர்',
  'pp.none': 'சேர்க்க தொடர்புகள் இல்லை',
  'pp.noMatch': 'பொருந்தும் தொடர்புகள் இல்லை',
  'pp.invite': 'நபர்களை அழையுங்கள்',
  'pp.inviteN': '{n} பேருக்கு அழைப்பு அனுப்பு',
  'pp.invited': '{n} பேருக்கு அழைப்பு அனுப்பப்பட்டது',
  'pp.someFailed': '{ok} பேருக்கு அனுப்பப்பட்டது. {fail} அனுப்ப முடியவில்லை — மீண்டும் முயலுங்கள்.'
}
const hi: Record<PpKey, string> = {
  'pp.title': 'लोग चुनें',
  'pp.search': 'संपर्क खोजें',
  'pp.selectAll': 'सभी चुनें ({n})',
  'pp.clearAll': 'सभी हटाएँ',
  'pp.selected': '{n} चुने गए',
  'pp.add': 'जोड़ें',
  'pp.addN': '{n} जोड़ें',
  'pp.none': 'जोड़ने के लिए कोई संपर्क नहीं',
  'pp.noMatch': 'कोई संपर्क मेल नहीं खाता',
  'pp.invite': 'लोगों को आमंत्रित करें',
  'pp.inviteN': '{n} को आमंत्रण भेजें',
  'pp.invited': '{n} को आमंत्रण भेजा गया',
  'pp.someFailed': '{ok} को भेजा गया। {fail} को नहीं भेजा जा सका — फिर से कोशिश करें।'
}
export const ppStrings: Record<'en' | 'te' | 'ta' | 'hi', Record<PpKey, string>> = { en, te, ta, hi }
export function usePpT(): (k: PpKey, vars?: Record<string, string | number>) => string {
  const lang = useAppPrefs((s) => s.language)
  return useCallback((k: PpKey, vars?: Record<string, string | number>) => fill((ppStrings[lang as 'en'] ?? en)[k] ?? en[k], vars), [lang])
}
function fill(s: string, vars?: Record<string, string | number>): string {
  return vars ? s.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m)) : s
}
