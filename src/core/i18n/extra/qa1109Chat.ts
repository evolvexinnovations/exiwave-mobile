import { useCallback } from 'react'
import { useAppPrefs } from '../../prefs/appPrefs'

/** Strings for the 9 Nov chat fixes (typing bubble, mic after the permission prompt). */
const en = {
  'qchat.typing.a11y': '{name} is typing',
  'qchat.typing.someone': 'Typing',
  'qchat.typing.recordingA11y': '{name} is recording a voice message',
  'qchat.typing.recordingSomeone': 'Recording a voice message',
  'qchat.mic.handsFree': 'Recording. Tap send when you’re done.',
  'qchat.mic.denied': 'Allow the microphone for ExiWave in your phone’s Settings to record voice messages.',
  'qchat.mic.openSettings': 'Open Settings',
  'qchat.cancel': 'Cancel',
}
export type QChatKey = keyof typeof en
const te: Record<QChatKey, string> = {
  'qchat.typing.a11y': '{name} టైప్ చేస్తున్నారు',
  'qchat.typing.someone': 'టైప్ చేస్తున్నారు',
  'qchat.typing.recordingA11y': '{name} వాయిస్ మెసేజ్ రికార్డ్ చేస్తున్నారు',
  'qchat.typing.recordingSomeone': 'వాయిస్ మెసేజ్ రికార్డ్ చేస్తున్నారు',
  'qchat.mic.handsFree': 'రికార్డ్ అవుతోంది. పూర్తయ్యాక పంపు నొక్కండి.',
  'qchat.mic.denied': 'వాయిస్ మెసేజ్‌లు రికార్డ్ చేయడానికి మీ ఫోన్ సెట్టింగ్స్‌లో ExiWaveకి మైక్రోఫోన్ అనుమతి ఇవ్వండి.',
  'qchat.mic.openSettings': 'సెట్టింగ్స్ తెరవండి',
  'qchat.cancel': 'రద్దు చేయండి',
}
const ta: Record<QChatKey, string> = {
  'qchat.typing.a11y': '{name} தட்டச்சு செய்கிறார்',
  'qchat.typing.someone': 'தட்டச்சு செய்கிறார்',
  'qchat.typing.recordingA11y': '{name} குரல் செய்தியைப் பதிவு செய்கிறார்',
  'qchat.typing.recordingSomeone': 'குரல் செய்தியைப் பதிவு செய்கிறார்',
  'qchat.mic.handsFree': 'பதிவாகிறது. முடிந்ததும் அனுப்பு என்பதைத் தட்டவும்.',
  'qchat.mic.denied': 'குரல் செய்திகளைப் பதிவு செய்ய, உங்கள் ஃபோன் அமைப்புகளில் ExiWave-க்கு மைக்ரோஃபோன் அனுமதி கொடுக்கவும்.',
  'qchat.mic.openSettings': 'அமைப்புகளைத் திற',
  'qchat.cancel': 'ரத்துசெய்',
}
const hi: Record<QChatKey, string> = {
  'qchat.typing.a11y': '{name} टाइप कर रहे हैं',
  'qchat.typing.someone': 'टाइप कर रहे हैं',
  'qchat.typing.recordingA11y': '{name} वॉइस मैसेज रिकॉर्ड कर रहे हैं',
  'qchat.typing.recordingSomeone': 'वॉइस मैसेज रिकॉर्ड कर रहे हैं',
  'qchat.mic.handsFree': 'रिकॉर्डिंग हो रही है। हो जाने पर भेजें दबाएँ।',
  'qchat.mic.denied': 'वॉइस मैसेज रिकॉर्ड करने के लिए अपने फ़ोन की सेटिंग्स में ExiWave को माइक्रोफ़ोन की अनुमति दें।',
  'qchat.mic.openSettings': 'सेटिंग्स खोलें',
  'qchat.cancel': 'रद्द करें',
}
export const qchatStrings: Record<'en' | 'te' | 'ta' | 'hi', Record<QChatKey, string>> = { en, te, ta, hi }
export function useQChatT(): (k: QChatKey) => string {
  const lang = useAppPrefs((s) => s.language)
  return useCallback((k: QChatKey) => (qchatStrings as Record<string, Record<QChatKey, string>>)[lang]?.[k] ?? en[k], [lang])
}
export function qchatNow(k: QChatKey): string {
  const lang = useAppPrefs.getState().language
  return (qchatStrings as Record<string, Record<QChatKey, string>>)[lang]?.[k] ?? en[k]
}
