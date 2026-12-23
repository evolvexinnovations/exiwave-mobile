/**
 * Strings for chat error messages added with the chat fixes (forward, edit, react, delete, timer, retry).
 * Resolved with `fx(key) = fixesChatStrings[lang][key] ?? fixesChatStrings.en[key]`.
 */
import { useCallback } from 'react'
import { useAppPrefs } from '../../prefs/appPrefs'

const en = {
  'fxc.forwardFailed': 'Couldn’t forward this message. Check your connection and try again.',
  'fxc.editFailed': 'Edit not sent',
  'fxc.reactFailed': 'Reaction not sent',
  'fxc.deleteFailed': 'Couldn’t delete for everyone',
  'fxc.timerFailed': 'Disappearing messages not changed',
  'fxc.timerFailedHint': 'The other side couldn’t be updated, so the timer was left as it was. Try again when you’re online.',
  'fxc.retryGone': 'This file is no longer on your phone. Send it again from your gallery or files.'
}
export type FxcKey = keyof typeof en

const te: Record<FxcKey, string> = {
  'fxc.forwardFailed': 'ఈ మెసేజ్‌ను ఫార్వర్డ్ చేయలేకపోయాం. కనెక్షన్ చూసి మళ్లీ ప్రయత్నించండి.',
  'fxc.editFailed': 'ఎడిట్ పంపబడలేదు',
  'fxc.reactFailed': 'రియాక్షన్ పంపబడలేదు',
  'fxc.deleteFailed': 'అందరికీ డిలీట్ చేయలేకపోయాం',
  'fxc.timerFailed': 'మాయమయ్యే మెసేజ్‌లు మారలేదు',
  'fxc.timerFailedHint': 'అవతలి వైపు అప్‌డేట్ కాలేదు, కాబట్టి టైమర్ మునుపటిలాగే ఉంది. ఆన్‌లైన్‌లో ఉన్నప్పుడు మళ్లీ ప్రయత్నించండి.',
  'fxc.retryGone': 'ఈ ఫైల్ ఇప్పుడు మీ ఫోన్‌లో లేదు. గ్యాలరీ లేదా ఫైల్స్ నుండి మళ్లీ పంపండి.'
}
const ta: Record<FxcKey, string> = {
  'fxc.forwardFailed': 'இந்த செய்தியை அனுப்ப முடியவில்லை. இணைப்பைச் சரிபார்த்து மீண்டும் முயலவும்.',
  'fxc.editFailed': 'திருத்தம் அனுப்பப்படவில்லை',
  'fxc.reactFailed': 'எதிர்வினை அனுப்பப்படவில்லை',
  'fxc.deleteFailed': 'அனைவருக்கும் நீக்க முடியவில்லை',
  'fxc.timerFailed': 'மறையும் செய்திகள் மாற்றப்படவில்லை',
  'fxc.timerFailedHint': 'மறுபக்கத்தைப் புதுப்பிக்க முடியவில்லை, அதனால் டைமர் முன்பு போலவே உள்ளது. இணையத்தில் இருக்கும்போது மீண்டும் முயலவும்.',
  'fxc.retryGone': 'இந்தக் கோப்பு இப்போது உங்கள் போனில் இல்லை. கேலரி அல்லது கோப்புகளிலிருந்து மீண்டும் அனுப்பவும்.'
}
const hi: Record<FxcKey, string> = {
  'fxc.forwardFailed': 'यह मैसेज फ़ॉरवर्ड नहीं हो सका। कनेक्शन जाँचकर फिर कोशिश करें।',
  'fxc.editFailed': 'बदलाव नहीं भेजा गया',
  'fxc.reactFailed': 'रिएक्शन नहीं भेजा गया',
  'fxc.deleteFailed': 'सबके लिए डिलीट नहीं हो सका',
  'fxc.timerFailed': 'गायब होने वाले मैसेज नहीं बदले',
  'fxc.timerFailedHint': 'दूसरी ओर अपडेट नहीं हो सका, इसलिए टाइमर पहले जैसा रखा गया है। ऑनलाइन होने पर फिर कोशिश करें।',
  'fxc.retryGone': 'यह फ़ाइल अब आपके फ़ोन पर नहीं है। गैलरी या फ़ाइलों से फिर भेजें।'
}

export const fixesChatStrings: Record<'en' | 'te' | 'ta' | 'hi', Record<FxcKey, string>> = { en, te, ta, hi }

export function useFxcT(): (k: FxcKey) => string {
  const lang = useAppPrefs((s) => s.language)
  return useCallback((k: FxcKey) => (fixesChatStrings as Record<string, Record<FxcKey, string>>)[lang]?.[k] ?? en[k], [lang])
}

/** Outside React (stores): resolve with the current app language. */
export function fxcNow(k: FxcKey): string {
  const lang = useAppPrefs.getState().language
  return (fixesChatStrings as Record<string, Record<FxcKey, string>>)[lang]?.[k] ?? en[k]
}
