/**
 * Strings for the home / communities / calls / contact / devices fixes: load-failure states, action
 * errors, call outcome labels and the invite message. Resolved with `fx(key)`, falling back to English.
 */
import { useCallback } from 'react'
import { useAppPrefs } from '../../prefs/appPrefs'

const en = {
  'fxh.loadFailed': 'Couldn’t load this',
  'fxh.loadFailedHint': 'Check your connection and try again.',
  'fxh.retry': 'Try again',
  'fxh.actionFailed': 'That didn’t work',
  'fxh.circleFailed': 'Couldn’t open this community',
  'fxh.callsFailed': 'Couldn’t load your calls',
  'fxh.callFailed': 'Call failed',
  'fxh.callOngoing': 'Ongoing call',
  'fxh.clear': 'Clear',
  'fxh.close': 'Close',
  'fxh.back': 'Back',
  'fxh.invite': 'Hey {name}, join me on ExiWave — private messaging & calls. {url}'
}
export type FxhKey = keyof typeof en

const te: Record<FxhKey, string> = {
  'fxh.loadFailed': 'లోడ్ చేయలేకపోయాం',
  'fxh.loadFailedHint': 'మీ కనెక్షన్ చూసి మళ్లీ ప్రయత్నించండి.',
  'fxh.retry': 'మళ్లీ ప్రయత్నించండి',
  'fxh.actionFailed': 'అది పని చేయలేదు',
  'fxh.circleFailed': 'ఈ కమ్యూనిటీని తెరవలేకపోయాం',
  'fxh.callsFailed': 'మీ కాల్స్ లోడ్ కాలేదు',
  'fxh.callFailed': 'కాల్ విఫలమైంది',
  'fxh.callOngoing': 'కొనసాగుతున్న కాల్',
  'fxh.clear': 'తుడిచివేయి',
  'fxh.close': 'మూసివేయి',
  'fxh.back': 'వెనక్కి',
  'fxh.invite': 'హాయ్ {name}, ExiWaveలో నాతో చేరండి — ప్రైవేట్ మెసేజింగ్ & కాల్స్. {url}'
}

const ta: Record<FxhKey, string> = {
  'fxh.loadFailed': 'ஏற்ற முடியவில்லை',
  'fxh.loadFailedHint': 'இணைப்பைச் சரிபார்த்து மீண்டும் முயலவும்.',
  'fxh.retry': 'மீண்டும் முயல்க',
  'fxh.actionFailed': 'அது வேலை செய்யவில்லை',
  'fxh.circleFailed': 'இந்த சமூகத்தைத் திறக்க முடியவில்லை',
  'fxh.callsFailed': 'உங்கள் அழைப்புகளை ஏற்ற முடியவில்லை',
  'fxh.callFailed': 'அழைப்பு தோல்வியடைந்தது',
  'fxh.callOngoing': 'நடப்பு அழைப்பு',
  'fxh.clear': 'அழி',
  'fxh.close': 'மூடு',
  'fxh.back': 'பின்செல்',
  'fxh.invite': 'வணக்கம் {name}, ExiWave-இல் என்னுடன் சேருங்கள் — தனிப்பட்ட செய்திகள் & அழைப்புகள். {url}'
}

const hi: Record<FxhKey, string> = {
  'fxh.loadFailed': 'लोड नहीं हो सका',
  'fxh.loadFailedHint': 'अपना कनेक्शन देखें और फिर कोशिश करें।',
  'fxh.retry': 'फिर कोशिश करें',
  'fxh.actionFailed': 'यह नहीं हो पाया',
  'fxh.circleFailed': 'यह कम्युनिटी नहीं खुल सकी',
  'fxh.callsFailed': 'आपकी कॉल लोड नहीं हो सकीं',
  'fxh.callFailed': 'कॉल विफल रही',
  'fxh.callOngoing': 'चल रही कॉल',
  'fxh.clear': 'साफ़ करें',
  'fxh.close': 'बंद करें',
  'fxh.back': 'वापस',
  'fxh.invite': 'हाय {name}, ExiWave पर मुझसे जुड़ें — निजी मैसेजिंग और कॉल। {url}'
}

export const fixesHomeStrings: Record<'en' | 'te' | 'ta' | 'hi', Record<FxhKey, string>> = { en, te, ta, hi }

export function useFxhT(): (k: FxhKey) => string {
  const lang = useAppPrefs((s) => s.language)
  return useCallback((k: FxhKey) => (fixesHomeStrings as Record<string, Record<FxhKey, string>>)[lang]?.[k] ?? en[k], [lang])
}
