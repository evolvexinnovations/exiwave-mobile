import { useCallback } from 'react'
import { useAppPrefs } from '../../prefs/appPrefs'

/** 30 Dec 2026 (owner mockup "ExiWave New Call Contacts Screen"): Calls → New call. */
const en = {
  'nc.title': 'New Call',
  'nc.search': 'Search name or number',
  'nc.newCall': 'Start a New Call',
  'nc.newCallSub': 'Call a new number on ExiWave',
  'nc.newVideo': 'Start a New Video Call',
  'nc.newVideoSub': 'Make a video call with a new number',
  'nc.group': 'Create a Group Call',
  'nc.groupSub': 'Call multiple people at once',
  'nc.contacts': 'Your Contacts on ExiWave ({n})',
  'nc.online': 'Online',
  'nc.you': '{name} (You)',
  'nc.messageYourself': 'Message yourself',
  'nc.number': 'Phone number',
  'nc.callNumber': 'Call',
  'nc.videoNumber': 'Video call',
  'nc.notOn': 'This number isn’t on ExiWave yet.',
  'nc.invite': 'Invite',
  'nc.cancel': 'Cancel',
  'nc.pickGroup': 'Choose a group to call',
  'nc.noGroups': 'You’re not in any groups yet.',
  'nc.members': '{n} members',
  'nc.none': 'No contacts match',
  'nc.searchCalls': 'Search calls',
  'nc.noCalls': 'No calls match'
}
export type NcKey = keyof typeof en
const te: Partial<Record<NcKey, string>> = {
  'nc.title': 'కొత్త కాల్', 'nc.search': 'పేరు లేదా నంబర్ వెతకండి', 'nc.newCall': 'కొత్త కాల్ ప్రారంభించండి', 'nc.newCallSub': 'ExiWaveలో కొత్త నంబర్‌కు కాల్ చేయండి',
  'nc.newVideo': 'కొత్త వీడియో కాల్ ప్రారంభించండి', 'nc.newVideoSub': 'కొత్త నంబర్‌తో వీడియో కాల్', 'nc.group': 'గ్రూప్ కాల్ సృష్టించండి', 'nc.groupSub': 'ఒకేసారి చాలా మందికి కాల్ చేయండి',
  'nc.contacts': 'ExiWaveలో మీ కాంటాక్ట్‌లు ({n})', 'nc.online': 'ఆన్‌లైన్', 'nc.messageYourself': 'మీకే మెసేజ్ చేయండి', 'nc.searchCalls': 'కాల్స్ వెతకండి', 'nc.noCalls': 'సరిపోలే కాల్స్ లేవు'
}
const ta: Partial<Record<NcKey, string>> = {
  'nc.title': 'புதிய அழைப்பு', 'nc.search': 'பெயர் அல்லது எண்ணைத் தேடுங்கள்', 'nc.newCall': 'புதிய அழைப்பைத் தொடங்கு', 'nc.newCallSub': 'ExiWave-இல் புதிய எண்ணை அழைக்கவும்',
  'nc.newVideo': 'புதிய வீடியோ அழைப்பு', 'nc.newVideoSub': 'புதிய எண்ணுடன் வீடியோ அழைப்பு', 'nc.group': 'குழு அழைப்பை உருவாக்கு', 'nc.groupSub': 'ஒரே நேரத்தில் பலரை அழைக்கவும்',
  'nc.contacts': 'ExiWave-இல் உங்கள் தொடர்புகள் ({n})', 'nc.online': 'ஆன்லைன்', 'nc.messageYourself': 'உங்களுக்கே செய்தி', 'nc.searchCalls': 'அழைப்புகளைத் தேடுங்கள்', 'nc.noCalls': 'பொருந்தும் அழைப்புகள் இல்லை'
}
const hi: Partial<Record<NcKey, string>> = {
  'nc.title': 'नई कॉल', 'nc.search': 'नाम या नंबर खोजें', 'nc.newCall': 'नई कॉल शुरू करें', 'nc.newCallSub': 'ExiWave पर नए नंबर पर कॉल करें',
  'nc.newVideo': 'नई वीडियो कॉल शुरू करें', 'nc.newVideoSub': 'नए नंबर से वीडियो कॉल', 'nc.group': 'ग्रुप कॉल बनाएं', 'nc.groupSub': 'एक साथ कई लोगों को कॉल करें',
  'nc.contacts': 'ExiWave पर आपके संपर्क ({n})', 'nc.online': 'ऑनलाइन', 'nc.messageYourself': 'खुद को मैसेज करें', 'nc.searchCalls': 'कॉल खोजें', 'nc.noCalls': 'कोई मिलती कॉल नहीं'
}
export const ncStrings: Record<'en' | 'te' | 'ta' | 'hi', Partial<Record<NcKey, string>>> = { en, te, ta, hi }

export function useNcT(): (k: NcKey, vars?: Record<string, string | number>) => string {
  const lang = useAppPrefs((s) => s.language)
  return useCallback((k: NcKey, vars?: Record<string, string | number>) => {
    const table = ncStrings[(lang as 'en' | 'te' | 'ta' | 'hi')] ?? en
    let s = table[k] ?? en[k]
    if (vars) for (const [n, v] of Object.entries(vars)) s = s.split(`{${n}}`).join(String(v))
    return s
  }, [lang])
}
