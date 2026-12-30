/**
 * Strings for the restyled home / chat chrome (segmented tabs, status rings, date chips). Kept
 * separate from strings.ts like extra/wallpaper.ts; screens resolve keys with `useUiT()`.
 */
import { useCallback } from 'react'
import { useAppPrefs } from '../../prefs/appPrefs'

const en = {
  'ui.cropTitle': 'Move and scale',
  'ui.cropHint': 'Drag to move · pinch to zoom',
  'ui.zoomIn': 'Zoom in',
  'ui.zoomOut': 'Zoom out',
  'ui.cancel': 'Cancel',
  'ui.done': 'Done',
  'ui.searchNameNumber': 'Search name or number',
  'ui.noMatches': 'No contacts match your search',
  'ui.deleteMessageQ': 'Delete message?',
  'ui.deleteForMe': 'Delete for me',
  'ui.deleteForEveryone': 'Delete for everyone',
  'ui.viewedBy': 'Viewed by',
  'ui.noViewsYet': 'No views yet',
  'ui.profileSaveFailed': 'Couldn’t save your profile. Check your connection and try again.',
  'ui.seg.chats': 'Chats',
  'ui.seg.groups': 'Groups',
  'ui.seg.communities': 'Circles',
  'ui.myStatus': 'My status',
  'ui.today': 'Today',
  'ui.yesterday': 'Yesterday',
  'ui.members': 'members',
  'ui.recording': 'Recording…',
  'ui.noGroups': 'No group chats yet',
  'ui.noGroupsHint': 'Start a group from the ⋮ menu to see it here.',
  'ui.allCaughtUp': 'All caught up',
  'ui.allCaughtUpHint': 'No unread messages. Nice.',
  'ui.noFavorites': 'No favourites yet',
  'ui.noFavoritesHint': 'Long-press a chat and tap the star to pin it here.',
  'ui.callsPromoTitle': "Make secure audio calls",
  'ui.callsPromoSub': "Clear, private and fast with ExiWave.",
  'ui.filterOutgoing': "Outgoing",
  'ui.exiTagline': "Your Personal AI Assistant",
  'ui.gamesSub': "Play, compete and have fun with friends!",
  'ui.gameZone': "Game Zone",
  'ui.viewAll': "View all",
  'ui.showLess': "Show less",
  'ui.yourProgress': "Your Progress",
  'ui.rating': "Rating",
  'ui.streak': "Streak",
  'ui.gamer': "Gamer",
  'ui.tapToRoll': "Tap to roll",
  'ui.waitingRoll': "Waiting…",
  'ui.quickCall': "Call",
  'ui.markRead': "Mark as read",
  'ui.deleteChat': "Delete chat",
  'ui.deleteChatHint': "All messages in this chat will be deleted.",
  'ui.deleteGroupHint': "You will leave the group and its messages will be removed from this phone.",
  'ui.exitAndDelete': "Exit and delete",
  'ui.pinLimit': "You can pin up to 3 chats"
} as const

export type UiKey = keyof typeof en

const te: Record<UiKey, string> = {
  'ui.cropTitle': 'జరపండి, పెద్దది చేయండి',
  'ui.cropHint': 'జరపడానికి లాగండి · జూమ్ చేయడానికి రెండు వేళ్లతో',
  'ui.zoomIn': 'జూమ్ ఇన్',
  'ui.zoomOut': 'జూమ్ అవుట్',
  'ui.cancel': 'రద్దు',
  'ui.done': 'పూర్తయింది',
  'ui.searchNameNumber': 'పేరు లేదా నంబర్ వెతకండి',
  'ui.noMatches': 'మీ వెతుకులాటకు సరిపోయే కాంటాక్ట్స్ లేవు',
  'ui.deleteMessageQ': 'సందేశం తొలగించాలా?',
  'ui.deleteForMe': 'నా కోసం తొలగించు',
  'ui.deleteForEveryone': 'అందరికీ తొలగించు',
  'ui.viewedBy': 'చూసినవారు',
  'ui.noViewsYet': 'ఇంకా ఎవరూ చూడలేదు',
  'ui.profileSaveFailed': 'ప్రొఫైల్ సేవ్ కాలేదు. కనెక్షన్ చూసి మళ్లీ ప్రయత్నించండి.',
  'ui.seg.chats': 'చాట్‌లు',
  'ui.seg.groups': 'గ్రూప్‌లు',
  'ui.seg.communities': 'సర్కిల్‌లు',
  'ui.myStatus': 'నా స్టేటస్',
  'ui.today': 'ఈరోజు',
  'ui.yesterday': 'నిన్న',
  'ui.members': 'సభ్యులు',
  'ui.recording': 'రికార్డ్ అవుతోంది…',
  'ui.noGroups': 'ఇంకా గ్రూప్ చాట్‌లు లేవు',
  'ui.noGroupsHint': '⋮ మెనూ నుండి గ్రూప్ ప్రారంభిస్తే ఇక్కడ కనిపిస్తుంది.',
  'ui.allCaughtUp': 'అన్నీ చూసేశారు',
  'ui.allCaughtUpHint': 'చదవని సందేశాలు లేవు. సూపర్.',
  'ui.noFavorites': 'ఇంకా ఇష్టమైనవి లేవు',
  'ui.noFavoritesHint': 'చాట్‌ను నొక్కి పట్టి స్టార్ నొక్కితే ఇక్కడ కనిపిస్తుంది.',
  'ui.callsPromoTitle': "సురక్షిత ఆడియో కాల్స్ చేయండి",
  'ui.callsPromoSub': "ExiWave తో స్పష్టంగా, ప్రైవేట్‌గా, వేగంగా.",
  'ui.filterOutgoing': "అవుట్‌గోయింగ్",
  'ui.exiTagline': "మీ వ్యక్తిగత AI అసిస్టెంట్",
  'ui.gamesSub': "స్నేహితులతో ఆడండి, పోటీపడండి, ఆనందించండి!",
  'ui.gameZone': "గేమ్ జోన్",
  'ui.viewAll': "అన్నీ చూడండి",
  'ui.showLess': "తక్కువ చూపండి",
  'ui.yourProgress': "మీ పురోగతి",
  'ui.rating': "రేటింగ్",
  'ui.streak': "స్ట్రీక్",
  'ui.gamer': "గేమర్",
  'ui.tapToRoll': "రోల్ చేయడానికి నొక్కండి",
  'ui.waitingRoll': "వేచి ఉంది…",
  'ui.quickCall': "కాల్",
  'ui.markRead': "చదివినట్లు గుర్తించు",
  'ui.deleteChat': "చాట్ తొలగించు",
  'ui.deleteChatHint': "ఈ చాట్‌లోని అన్ని మెసేజ్‌లు తొలగించబడతాయి.",
  'ui.deleteGroupHint': "మీరు గ్రూప్ నుండి నిష్క్రమిస్తారు, దాని సందేశాలు ఈ ఫోన్ నుండి తీసివేయబడతాయి.",
  'ui.exitAndDelete': "నిష్క్రమించి తొలగించు",
  'ui.pinLimit': "మీరు గరిష్టంగా 3 చాట్‌లను పిన్ చేయవచ్చు"
}

const ta: Record<UiKey, string> = {
  'ui.cropTitle': 'நகர்த்தி அளவிடுங்கள்',
  'ui.cropHint': 'நகர்த்த இழுக்கவும் · பெரிதாக்க இரு விரல்களால்',
  'ui.zoomIn': 'பெரிதாக்கு',
  'ui.zoomOut': 'சிறிதாக்கு',
  'ui.cancel': 'ரத்து',
  'ui.done': 'முடிந்தது',
  'ui.searchNameNumber': 'பெயர் அல்லது எண்ணைத் தேடு',
  'ui.noMatches': 'தேடலுக்குப் பொருந்தும் தொடர்புகள் இல்லை',
  'ui.deleteMessageQ': 'செய்தியை நீக்கவா?',
  'ui.deleteForMe': 'எனக்கு மட்டும் நீக்கு',
  'ui.deleteForEveryone': 'அனைவருக்கும் நீக்கு',
  'ui.viewedBy': 'பார்த்தவர்கள்',
  'ui.noViewsYet': 'இன்னும் யாரும் பார்க்கவில்லை',
  'ui.profileSaveFailed': 'சுயவிவரத்தைச் சேமிக்க முடியவில்லை. இணைப்பைச் சரிபார்த்து மீண்டும் முயலவும்.',
  'ui.seg.chats': 'அரட்டைகள்',
  'ui.seg.groups': 'குழுக்கள்',
  'ui.seg.communities': 'வட்டங்கள்',
  'ui.myStatus': 'என் ஸ்டேட்டஸ்',
  'ui.today': 'இன்று',
  'ui.yesterday': 'நேற்று',
  'ui.members': 'உறுப்பினர்கள்',
  'ui.recording': 'பதிவாகிறது…',
  'ui.noGroups': 'இன்னும் குழு அரட்டைகள் இல்லை',
  'ui.noGroupsHint': '⋮ மெனுவில் ஒரு குழுவைத் தொடங்கினால் இங்கே தோன்றும்.',
  'ui.allCaughtUp': 'எல்லாம் பார்த்தாச்சு',
  'ui.allCaughtUpHint': 'படிக்காத செய்திகள் இல்லை. சூப்பர்.',
  'ui.noFavorites': 'இன்னும் பிடித்தவை இல்லை',
  'ui.noFavoritesHint': 'அரட்டையை அழுத்திப் பிடித்து நட்சத்திரத்தைத் தட்டினால் இங்கே வரும்.',
  'ui.callsPromoTitle': "பாதுகாப்பான ஆடியோ அழைப்புகள் செய்யுங்கள்",
  'ui.callsPromoSub': "ExiWave மூலம் தெளிவாக, தனிப்பட்டதாக, வேகமாக.",
  'ui.filterOutgoing': "வெளிச்செல்லும்",
  'ui.exiTagline': "உங்கள் தனிப்பட்ட AI உதவியாளர்",
  'ui.gamesSub': "நண்பர்களுடன் விளையாடுங்கள், போட்டியிடுங்கள், மகிழுங்கள்!",
  'ui.gameZone': "கேம் ஜோன்",
  'ui.viewAll': "அனைத்தையும் காண்க",
  'ui.showLess': "குறைவாகக் காட்டு",
  'ui.yourProgress': "உங்கள் முன்னேற்றம்",
  'ui.rating': "மதிப்பீடு",
  'ui.streak': "தொடர்",
  'ui.gamer': "கேமர்",
  'ui.tapToRoll': "உருட்ட தட்டவும்",
  'ui.waitingRoll': "காத்திருக்கிறது…",
  'ui.quickCall': "அழை",
  'ui.markRead': "படித்ததாகக் குறி",
  'ui.deleteChat': "அரட்டையை நீக்கு",
  'ui.deleteChatHint': "இந்த அரட்டையில் உள்ள அனைத்துச் செய்திகளும் நீக்கப்படும்.",
  'ui.deleteGroupHint': "நீங்கள் குழுவிலிருந்து வெளியேறுவீர்கள், அதன் செய்திகள் இந்த போனிலிருந்து நீக்கப்படும்.",
  'ui.exitAndDelete': "வெளியேறி நீக்கு",
  'ui.pinLimit': "அதிகபட்சம் 3 அரட்டைகளை பின் செய்யலாம்"
}

const hi: Record<UiKey, string> = {
  'ui.cropTitle': 'खिसकाएँ और आकार बदलें',
  'ui.cropHint': 'खिसकाने के लिए खींचें · ज़ूम के लिए दो उँगलियाँ',
  'ui.zoomIn': 'ज़ूम इन',
  'ui.zoomOut': 'ज़ूम आउट',
  'ui.cancel': 'रद्द करें',
  'ui.done': 'हो गया',
  'ui.searchNameNumber': 'नाम या नंबर खोजें',
  'ui.noMatches': 'खोज से मेल खाता कोई संपर्क नहीं',
  'ui.deleteMessageQ': 'संदेश हटाएँ?',
  'ui.deleteForMe': 'मेरे लिए हटाएँ',
  'ui.deleteForEveryone': 'सभी के लिए हटाएँ',
  'ui.viewedBy': 'किसने देखा',
  'ui.noViewsYet': 'अभी किसी ने नहीं देखा',
  'ui.profileSaveFailed': 'प्रोफ़ाइल सेव नहीं हुई। कनेक्शन जाँचकर फिर कोशिश करें।',
  'ui.seg.chats': 'चैट',
  'ui.seg.groups': 'समूह',
  'ui.seg.communities': 'सर्कल',
  'ui.myStatus': 'मेरा स्टेटस',
  'ui.today': 'आज',
  'ui.yesterday': 'कल',
  'ui.members': 'सदस्य',
  'ui.recording': 'रिकॉर्ड हो रहा है…',
  'ui.noGroups': 'अभी कोई समूह चैट नहीं',
  'ui.noGroupsHint': '⋮ मेनू से समूह बनाएँ, वह यहाँ दिखेगा।',
  'ui.allCaughtUp': 'सब पढ़ लिया',
  'ui.allCaughtUpHint': 'कोई अपठित संदेश नहीं। बढ़िया।',
  'ui.noFavorites': 'अभी कोई पसंदीदा नहीं',
  'ui.noFavoritesHint': 'चैट को दबाकर रखें और स्टार दबाएँ, वह यहाँ दिखेगी।',
  'ui.callsPromoTitle': "सुरक्षित ऑडियो कॉल करें",
  'ui.callsPromoSub': "ExiWave के साथ साफ़, निजी और तेज़।",
  'ui.filterOutgoing': "आउटगोइंग",
  'ui.exiTagline': "आपका निजी AI असिस्टेंट",
  'ui.gamesSub': "दोस्तों के साथ खेलें, मुकाबला करें, मज़े करें!",
  'ui.gameZone': "गेम ज़ोन",
  'ui.viewAll': "सब देखें",
  'ui.showLess': "कम दिखाएँ",
  'ui.yourProgress': "आपकी प्रगति",
  'ui.rating': "रेटिंग",
  'ui.streak': "स्ट्रीक",
  'ui.gamer': "गेमर",
  'ui.tapToRoll': "रोल करने के लिए टैप करें",
  'ui.waitingRoll': "इंतज़ार…",
  'ui.quickCall': "कॉल",
  'ui.markRead': "पढ़ा हुआ चिह्नित करें",
  'ui.deleteChat': "चैट हटाएँ",
  'ui.deleteChatHint': "इस चैट के सभी संदेश हटा दिए जाएँगे।",
  'ui.deleteGroupHint': "आप समूह छोड़ देंगे और उसके संदेश इस फ़ोन से हटा दिए जाएँगे।",
  'ui.exitAndDelete': "छोड़ें और हटाएँ",
  'ui.pinLimit': "आप अधिकतम 3 चैट पिन कर सकते हैं"
}

export const uiStrings: { en: Record<UiKey, string>; te: Record<UiKey, string>; ta: Record<UiKey, string>; hi: Record<UiKey, string> } = { en, te, ta, hi }

/** Hook: `u(key)` bound to the app language; re-renders on language change. */
export function useUiT(): (k: UiKey) => string {
  const lang = useAppPrefs((s) => s.language)
  return useCallback((k: UiKey) => uiStrings[lang]?.[k] ?? uiStrings.en[k], [lang])
}

/** Day label for a date chip: Today / Yesterday / "24 Oct" (with the year when it is not this year). */
export function dayChipLabel(iso: string | undefined, u: (k: UiKey) => string, locale: string): string {
  if (!iso) return ''
  const d = new Date(iso)
  if (isNaN(d.getTime())) return ''
  const now = new Date()
  const startOf = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime()
  const diffDays = Math.round((startOf(now) - startOf(d)) / 86_400_000)
  if (diffDays === 0) return u('ui.today')
  if (diffDays === 1) return u('ui.yesterday')
  try {
    return d.toLocaleDateString(locale, d.getFullYear() === now.getFullYear() ? { day: 'numeric', month: 'short' } : { day: 'numeric', month: 'short', year: 'numeric' })
  } catch { return d.toDateString() }
}

/** Calendar-day key used to decide where date chips go between messages. */
export function dayKey(iso: string | undefined): string {
  if (!iso) return ''
  const d = new Date(iso)
  return isNaN(d.getTime()) ? '' : `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`
}
