import { useCallback } from 'react'
import { useAppPrefs } from '../../prefs/appPrefs'

/** Leave group wording (TC-97, 30 Nov). */
const en = {
  'leave.title': 'Leave Group?',
  'leave.body': 'Are you sure you want to leave this group?',
  'leave.cancel': 'Cancel',
  'leave.confirm': 'Leave Group',
  'leave.done': 'You left the group successfully.',
}
export type LeaveKey = keyof typeof en
const te: Record<LeaveKey, string> = {
  'leave.title': 'గ్రూప్ నుండి వెళ్లిపోవాలా?',
  'leave.body': 'మీరు నిజంగా ఈ గ్రూప్ నుండి వెళ్లిపోవాలనుకుంటున్నారా?',
  'leave.cancel': 'రద్దు చేయండి',
  'leave.confirm': 'గ్రూప్ నుండి వెళ్లిపోండి',
  'leave.done': 'మీరు గ్రూప్ నుండి విజయవంతంగా వెళ్లిపోయారు.',
}
const ta: Record<LeaveKey, string> = {
  'leave.title': 'குழுவிலிருந்து வெளியேறவா?',
  'leave.body': 'இந்தக் குழுவிலிருந்து நிச்சயமாக வெளியேற வேண்டுமா?',
  'leave.cancel': 'ரத்துசெய்',
  'leave.confirm': 'குழுவிலிருந்து வெளியேறு',
  'leave.done': 'நீங்கள் குழுவிலிருந்து வெற்றிகரமாக வெளியேறினீர்கள்.',
}
const hi: Record<LeaveKey, string> = {
  'leave.title': 'ग्रुप छोड़ें?',
  'leave.body': 'क्या आप वाकई यह ग्रुप छोड़ना चाहते हैं?',
  'leave.cancel': 'रद्द करें',
  'leave.confirm': 'ग्रुप छोड़ें',
  'leave.done': 'आपने ग्रुप सफलतापूर्वक छोड़ दिया।',
}
export const leaveStrings: Record<'en' | 'te' | 'ta' | 'hi', Record<LeaveKey, string>> = { en, te, ta, hi }
export function leaveNow(k: LeaveKey): string {
  let lang = 'en'
  try { lang = useAppPrefs.getState().language } catch { /* not loaded */ }
  return (leaveStrings as Record<string, Record<LeaveKey, string>>)[lang]?.[k] ?? en[k]
}
export function useLeaveT(): (k: LeaveKey) => string {
  const lang = useAppPrefs((s) => s.language)
  return useCallback((k: LeaveKey) => (leaveStrings as Record<string, Record<LeaveKey, string>>)[lang]?.[k] ?? en[k], [lang])
}
