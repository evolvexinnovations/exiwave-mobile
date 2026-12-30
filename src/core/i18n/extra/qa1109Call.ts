import { useCallback } from 'react'
import { useAppPrefs } from '../../prefs/appPrefs'

/** Strings for the 9 Nov call fixes (video calls that can't start the camera keep going with voice). */
const en = {
  'qcall.cameraFailed': 'Your camera couldn’t start. The call continues with voice — tap the video button to try again.',
  'qcall.videoUnavailable': 'Video isn’t available on this call right now. You’re connected with voice.',
}
export type QCallKey = keyof typeof en
const te: Record<QCallKey, string> = {
  'qcall.cameraFailed': 'మీ కెమెరా ప్రారంభం కాలేదు. కాల్ వాయిస్‌తో కొనసాగుతుంది — మళ్లీ ప్రయత్నించడానికి వీడియో బటన్‌ను నొక్కండి.',
  'qcall.videoUnavailable': 'ఈ కాల్‌లో ప్రస్తుతం వీడియో అందుబాటులో లేదు. మీరు వాయిస్‌తో కనెక్ట్ అయ్యారు.',
}
const ta: Record<QCallKey, string> = {
  'qcall.cameraFailed': 'உங்கள் கேமரா தொடங்கவில்லை. அழைப்பு குரலுடன் தொடர்கிறது — மீண்டும் முயல வீடியோ பொத்தானைத் தட்டவும்.',
  'qcall.videoUnavailable': 'இந்த அழைப்பில் இப்போது வீடியோ கிடைக்கவில்லை. நீங்கள் குரலுடன் இணைக்கப்பட்டுள்ளீர்கள்.',
}
const hi: Record<QCallKey, string> = {
  'qcall.cameraFailed': 'आपका कैमरा शुरू नहीं हो सका। कॉल आवाज़ के साथ जारी है — फिर से कोशिश करने के लिए वीडियो बटन दबाएँ।',
  'qcall.videoUnavailable': 'इस कॉल में अभी वीडियो उपलब्ध नहीं है। आप आवाज़ के साथ जुड़े हुए हैं।',
}
export const qCallStrings: Record<'en' | 'te' | 'ta' | 'hi', Record<QCallKey, string>> = { en, te, ta, hi }
export function useQCallT(): (k: QCallKey) => string {
  const lang = useAppPrefs((s) => s.language)
  return useCallback((k: QCallKey) => (qCallStrings as Record<string, Record<QCallKey, string>>)[lang]?.[k] ?? en[k], [lang])
}
export function qCallNow(k: QCallKey): string {
  const lang = useAppPrefs.getState().language
  return (qCallStrings as Record<string, Record<QCallKey, string>>)[lang]?.[k] ?? en[k]
}
