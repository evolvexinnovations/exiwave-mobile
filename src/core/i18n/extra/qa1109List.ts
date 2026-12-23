import { useCallback } from 'react'
import { useAppPrefs } from '../../prefs/appPrefs'

/** Strings for the 9 Nov chat-list fixes (back-online notice, "typing…" in the chat list). */
const en = {
  'qlist.backOnline': 'Back online',
  'qlist.typing': 'typing',
  'qlist.mentioned': '{n} unread mentions of you',
  'qlist.recording': 'recording audio',
  'qlist.nameTyping': '{name} is typing',
  'qlist.nameRecording': '{name} is recording audio',
  'qlist.peopleTyping': '{n} people are typing',
}
export type QListKey = keyof typeof en
const te: Record<QListKey, string> = {
  'qlist.backOnline': 'మళ్లీ ఆన్‌లైన్‌లోకి వచ్చారు',
  'qlist.typing': 'టైప్ చేస్తున్నారు',
  'qlist.mentioned': 'మీ గురించి {n} చదవని ప్రస్తావనలు',
  'qlist.recording': 'ఆడియో రికార్డ్ చేస్తున్నారు',
  'qlist.nameTyping': '{name} టైప్ చేస్తున్నారు',
  'qlist.nameRecording': '{name} ఆడియో రికార్డ్ చేస్తున్నారు',
  'qlist.peopleTyping': '{n} మంది టైప్ చేస్తున్నారు',
}
const ta: Record<QListKey, string> = {
  'qlist.backOnline': 'மீண்டும் ஆன்லைனில்',
  'qlist.typing': 'தட்டச்சு செய்கிறார்',
  'qlist.mentioned': 'உங்களைக் குறிப்பிட்ட {n} படிக்காத செய்திகள்',
  'qlist.recording': 'ஆடியோ பதிவு செய்கிறார்',
  'qlist.nameTyping': '{name} தட்டச்சு செய்கிறார்',
  'qlist.nameRecording': '{name} ஆடியோ பதிவு செய்கிறார்',
  'qlist.peopleTyping': '{n} பேர் தட்டச்சு செய்கிறார்கள்',
}
const hi: Record<QListKey, string> = {
  'qlist.backOnline': 'वापस ऑनलाइन',
  'qlist.typing': 'टाइप कर रहे हैं',
  'qlist.mentioned': 'आपके {n} अनपढ़े मेंशन',
  'qlist.recording': 'ऑडियो रिकॉर्ड कर रहे हैं',
  'qlist.nameTyping': '{name} टाइप कर रहे हैं',
  'qlist.nameRecording': '{name} ऑडियो रिकॉर्ड कर रहे हैं',
  'qlist.peopleTyping': '{n} लोग टाइप कर रहे हैं',
}
export const qListStrings: Record<'en' | 'te' | 'ta' | 'hi', Record<QListKey, string>> = { en, te, ta, hi }
export function useQListT(): (k: QListKey) => string {
  const lang = useAppPrefs((s) => s.language)
  return useCallback((k: QListKey) => (qListStrings as Record<string, Record<QListKey, string>>)[lang]?.[k] ?? en[k], [lang])
}
export function qListNow(k: QListKey): string {
  const lang = useAppPrefs.getState().language
  return (qListStrings as Record<string, Record<QListKey, string>>)[lang]?.[k] ?? en[k]
}
