import { useCallback } from 'react'
import { useAppPrefs } from '../../prefs/appPrefs'
import type { VoiceProblem } from '../../../features/exi/voiceErrors'

/** Voice recognition problems in plain words (TC-87, 30 Nov). */
const en: Record<VoiceProblem, string> = {
  permission: 'Microphone permission is required.',
  micUnavailable: 'Microphone is currently unavailable.',
  init: 'Unable to initialize voice recognition. Please try again.',
  interrupted: 'Voice recognition was interrupted. Please try again.',
  network: 'Voice recognition needs an internet connection. Please check your connection and try again.',
  language: 'Voice recognition isn’t available in this language on your phone yet.',
}
const te: Record<VoiceProblem, string> = {
  permission: 'మైక్రోఫోన్ అనుమతి అవసరం.',
  micUnavailable: 'మైక్రోఫోన్ ప్రస్తుతం అందుబాటులో లేదు.',
  init: 'వాయిస్ గుర్తింపును ప్రారంభించలేకపోయాం. దయచేసి మళ్లీ ప్రయత్నించండి.',
  interrupted: 'వాయిస్ గుర్తింపుకు అంతరాయం కలిగింది. దయచేసి మళ్లీ ప్రయత్నించండి.',
  network: 'వాయిస్ గుర్తింపుకు ఇంటర్నెట్ కనెక్షన్ కావాలి. దయచేసి కనెక్షన్ చూసుకుని మళ్లీ ప్రయత్నించండి.',
  language: 'మీ ఫోన్‌లో ఈ భాషలో వాయిస్ గుర్తింపు ఇంకా అందుబాటులో లేదు.',
}
const ta: Record<VoiceProblem, string> = {
  permission: 'மைக்ரோஃபோன் அனுமதி தேவை.',
  micUnavailable: 'மைக்ரோஃபோன் தற்போது கிடைக்கவில்லை.',
  init: 'குரல் அறிதலைத் தொடங்க முடியவில்லை. மீண்டும் முயற்சிக்கவும்.',
  interrupted: 'குரல் அறிதல் இடையில் நின்றுவிட்டது. மீண்டும் முயற்சிக்கவும்.',
  network: 'குரல் அறிதலுக்கு இணைய இணைப்பு தேவை. இணைப்பைச் சரிபார்த்து மீண்டும் முயற்சிக்கவும்.',
  language: 'உங்கள் ஃபோனில் இந்த மொழியில் குரல் அறிதல் இன்னும் கிடைக்கவில்லை.',
}
const hi: Record<VoiceProblem, string> = {
  permission: 'माइक्रोफ़ोन की अनुमति ज़रूरी है।',
  micUnavailable: 'माइक्रोफ़ोन अभी उपलब्ध नहीं है।',
  init: 'वॉइस पहचान शुरू नहीं हो सकी। कृपया फिर से कोशिश करें।',
  interrupted: 'वॉइस पहचान बीच में रुक गई। कृपया फिर से कोशिश करें।',
  network: 'वॉइस पहचान के लिए इंटरनेट कनेक्शन चाहिए। कृपया कनेक्शन जांचें और फिर से कोशिश करें।',
  language: 'आपके फ़ोन पर इस भाषा में वॉइस पहचान अभी उपलब्ध नहीं है।',
}
export const voiceProblemStrings: Record<'en' | 'te' | 'ta' | 'hi', Record<VoiceProblem, string>> = { en, te, ta, hi }
export function voiceProblemNow(p: VoiceProblem): string {
  let lang = 'en'
  try { lang = useAppPrefs.getState().language } catch { /* not loaded */ }
  return (voiceProblemStrings as Record<string, Record<VoiceProblem, string>>)[lang]?.[p] ?? en[p]
}
export function useVoiceProblemT(): (p: VoiceProblem) => string {
  const lang = useAppPrefs((s) => s.language)
  return useCallback((p: VoiceProblem) => (voiceProblemStrings as Record<string, Record<VoiceProblem, string>>)[lang]?.[p] ?? en[p], [lang])
}
