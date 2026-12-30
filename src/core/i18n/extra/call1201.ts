import { useCallback } from 'react'
import { useAppPrefs } from '../../prefs/appPrefs'

/** Calls QA 1 Dec: receiver screen-share layout and states (TC-341), single-app sharing (TC-342). */
const en = {
  'ss.sharing': '{name} is sharing their screen',
  'ss.connecting': 'Connecting to {name}’s screen…',
  'ss.live': 'Live',
  'ss.paused': 'Paused',
  'ss.pausedBody': '{name} left the app they’re sharing. Their screen will appear again when they go back to it.',
  'ss.reconnecting': 'Reconnecting…',
  'ss.reconnectingBody': 'The connection was interrupted. The shared screen will continue when it’s back.',
  'ss.stopped': 'Screen sharing ended.',
  'ss.meHidden': 'The other person sees nothing right now: the app you chose to share isn’t on your screen. Open that app to continue sharing.',
  'ss.meSharing': 'You’re sharing your screen',
  'ss.stop': 'Stop sharing',
}
export type Call1201Key = keyof typeof en
const te: Record<Call1201Key, string> = {
  'ss.sharing': '{name} తమ స్క్రీన్‌ను షేర్ చేస్తున్నారు',
  'ss.connecting': '{name} స్క్రీన్‌కి కనెక్ట్ అవుతోంది…',
  'ss.live': 'లైవ్',
  'ss.paused': 'ఆగింది',
  'ss.pausedBody': '{name} షేర్ చేస్తున్న యాప్ నుండి బయటకు వెళ్లారు. వారు ఆ యాప్‌కి తిరిగి వెళ్లినప్పుడు స్క్రీన్ మళ్లీ కనిపిస్తుంది.',
  'ss.reconnecting': 'మళ్లీ కనెక్ట్ అవుతోంది…',
  'ss.reconnectingBody': 'కనెక్షన్‌కు అంతరాయం కలిగింది. కనెక్షన్ తిరిగి వచ్చాక షేర్ చేసిన స్క్రీన్ కొనసాగుతుంది.',
  'ss.stopped': 'స్క్రీన్ షేరింగ్ ముగిసింది.',
  'ss.meHidden': 'ఇప్పుడు అవతలి వారికి ఏమీ కనిపించడం లేదు: మీరు షేర్ చేయడానికి ఎంచుకున్న యాప్ మీ స్క్రీన్‌పై లేదు. షేరింగ్ కొనసాగించడానికి ఆ యాప్‌ను తెరవండి.',
  'ss.meSharing': 'మీరు మీ స్క్రీన్‌ను షేర్ చేస్తున్నారు',
  'ss.stop': 'షేరింగ్ ఆపు',
}
const ta: Record<Call1201Key, string> = {
  'ss.sharing': '{name} தங்கள் திரையைப் பகிர்கிறார்',
  'ss.connecting': '{name} திரையுடன் இணைக்கிறது…',
  'ss.live': 'நேரலை',
  'ss.paused': 'இடைநிறுத்தம்',
  'ss.pausedBody': '{name} பகிரும் ஆப்பிலிருந்து வெளியேறினார். அவர் அதற்குத் திரும்பியதும் திரை மீண்டும் தெரியும்.',
  'ss.reconnecting': 'மீண்டும் இணைக்கிறது…',
  'ss.reconnectingBody': 'இணைப்பு தடைபட்டது. இணைப்பு திரும்பியதும் பகிர்ந்த திரை தொடரும்.',
  'ss.stopped': 'திரைப் பகிர்வு முடிந்தது.',
  'ss.meHidden': 'மற்றவருக்கு இப்போது எதுவும் தெரியவில்லை: நீங்கள் பகிரத் தேர்ந்தெடுத்த ஆப் உங்கள் திரையில் இல்லை. பகிர்வைத் தொடர அந்த ஆப்பைத் திறக்கவும்.',
  'ss.meSharing': 'உங்கள் திரையைப் பகிர்கிறீர்கள்',
  'ss.stop': 'பகிர்வை நிறுத்து',
}
const hi: Record<Call1201Key, string> = {
  'ss.sharing': '{name} अपनी स्क्रीन शेयर कर रहे हैं',
  'ss.connecting': '{name} की स्क्रीन से जुड़ रहा है…',
  'ss.live': 'लाइव',
  'ss.paused': 'रुका हुआ',
  'ss.pausedBody': '{name} शेयर किए जा रहे ऐप से बाहर गए हैं। उस ऐप पर लौटते ही उनकी स्क्रीन फिर दिखेगी।',
  'ss.reconnecting': 'फिर से जुड़ रहा है…',
  'ss.reconnectingBody': 'कनेक्शन टूट गया। कनेक्शन लौटते ही शेयर की गई स्क्रीन जारी रहेगी।',
  'ss.stopped': 'स्क्रीन शेयरिंग खत्म हुई।',
  'ss.meHidden': 'दूसरे व्यक्ति को अभी कुछ नहीं दिख रहा: जो ऐप आपने शेयर करने के लिए चुना था वह आपकी स्क्रीन पर नहीं है। शेयरिंग जारी रखने के लिए वह ऐप खोलें।',
  'ss.meSharing': 'आप अपनी स्क्रीन शेयर कर रहे हैं',
  'ss.stop': 'शेयरिंग बंद करें',
}
export const call1201Strings: Record<'en' | 'te' | 'ta' | 'hi', Record<Call1201Key, string>> = { en, te, ta, hi }

function fill(s: string, v?: Record<string, string>): string {
  return v ? s.replace(/\{(\w+)\}/g, (m, k) => v[k] ?? m) : s
}
function pick(lang: string, k: Call1201Key): string {
  return (call1201Strings as Record<string, Record<Call1201Key, string>>)[lang]?.[k] ?? en[k]
}
export function call1201Now(k: Call1201Key, v?: Record<string, string>): string {
  let lang = 'en'
  try { lang = useAppPrefs.getState().language } catch { /* not loaded */ }
  return fill(pick(lang, k), v)
}
export function useCall1201T(): (k: Call1201Key, v?: Record<string, string>) => string {
  const lang = useAppPrefs((s) => s.language)
  return useCallback((k: Call1201Key, v?: Record<string, string>) => fill(pick(lang, k), v), [lang])
}
