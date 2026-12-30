import { useCallback } from 'react'
import { useAppPrefs } from '../../prefs/appPrefs'

/** 12 Dec (owner reference): home top bar - tabs with icons, filter chips, date / view / search / ⋯ row. */
const en = {
  'hm12.anyDate': 'Any date',
  'hm12.pickMonth': 'Show chats from',
  'hm12.anyDateHint': 'Every chat, whenever it was last active',
  'hm12.count1': '1 chat',
  'hm12.countN': '{n} chats',
  'hm12.noMonths': 'No chats yet',
  'hm12.moreFilters': 'More filters',
  'hm12.yourLists': 'Your lists',
  'hm12.edit': 'Edit',
  'hm12.listOptions': 'Chat list options',
  'hm12.markAllRead': 'Mark all as read',
  'hm12.markedRead': 'All chats marked as read',
  'hm12.search': 'Search chats',
  'hm12.view': 'How chats are listed',
  'hm12.noneInMonth': 'No chats in {m}',
  'hm12.showAllDates': 'Show all dates',
  'sel12.more': 'More options',
  'sel12.deleteOne': 'Delete message?',
  'sel12.someFailed': '{n} could not be deleted for everyone. Check your connection and try again.'
}
export type Home1212Key = keyof typeof en

const te: Record<Home1212Key, string> = {
  'hm12.anyDate': 'ఏ తేదీ అయినా',
  'hm12.pickMonth': 'ఈ నెల చాట్‌లు చూపించు',
  'hm12.anyDateHint': 'అన్ని చాట్‌లు, ఎప్పుడు యాక్టివ్ అయినా',
  'hm12.count1': '1 చాట్',
  'hm12.countN': '{n} చాట్‌లు',
  'hm12.noMonths': 'ఇంకా చాట్‌లు లేవు',
  'hm12.moreFilters': 'మరిన్ని ఫిల్టర్‌లు',
  'hm12.yourLists': 'మీ లిస్ట్‌లు',
  'hm12.edit': 'మార్చు',
  'hm12.listOptions': 'చాట్ లిస్ట్ ఎంపికలు',
  'hm12.markAllRead': 'అన్నీ చదివినట్లు గుర్తించు',
  'hm12.markedRead': 'అన్ని చాట్‌లు చదివినట్లు గుర్తించబడ్డాయి',
  'hm12.search': 'చాట్‌లు వెతకండి',
  'hm12.view': 'చాట్‌లు ఎలా చూపాలి',
  'hm12.noneInMonth': '{m}లో చాట్‌లు లేవు',
  'hm12.showAllDates': 'అన్ని తేదీలు చూపించు',
  'sel12.more': 'మరిన్ని ఎంపికలు',
  'sel12.deleteOne': 'మెసేజ్ తొలగించాలా?',
  'sel12.someFailed': '{n} అందరికీ తొలగించలేకపోయాం. కనెక్షన్ చూసి మళ్లీ ప్రయత్నించండి.'
}
const ta: Record<Home1212Key, string> = {
  'hm12.anyDate': 'எந்தத் தேதியும்',
  'hm12.pickMonth': 'இந்த மாத சாட்களைக் காட்டு',
  'hm12.anyDateHint': 'எல்லா சாட்களும், எப்போது செயலில் இருந்தாலும்',
  'hm12.count1': '1 சாட்',
  'hm12.countN': '{n} சாட்கள்',
  'hm12.noMonths': 'இன்னும் சாட்கள் இல்லை',
  'hm12.moreFilters': 'மேலும் வடிகட்டிகள்',
  'hm12.yourLists': 'உங்கள் பட்டியல்கள்',
  'hm12.edit': 'திருத்து',
  'hm12.listOptions': 'சாட் பட்டியல் விருப்பங்கள்',
  'hm12.markAllRead': 'அனைத்தையும் படித்ததாகக் குறி',
  'hm12.markedRead': 'அனைத்து சாட்களும் படித்ததாகக் குறிக்கப்பட்டன',
  'hm12.search': 'சாட்களைத் தேடு',
  'hm12.view': 'சாட்கள் எப்படிக் காட்டப்படும்',
  'hm12.noneInMonth': '{m} இல் சாட்கள் இல்லை',
  'hm12.showAllDates': 'எல்லாத் தேதிகளையும் காட்டு',
  'sel12.more': 'மேலும் விருப்பங்கள்',
  'sel12.deleteOne': 'செய்தியை நீக்கவா?',
  'sel12.someFailed': '{n} அனைவருக்கும் நீக்க முடியவில்லை. இணைப்பைச் சரிபார்த்து மீண்டும் முயலவும்.'
}
const hi: Record<Home1212Key, string> = {
  'hm12.anyDate': 'कोई भी तारीख़',
  'hm12.pickMonth': 'इस महीने की चैट दिखाएँ',
  'hm12.anyDateHint': 'सभी चैट, चाहे कभी भी सक्रिय रही हों',
  'hm12.count1': '1 चैट',
  'hm12.countN': '{n} चैट',
  'hm12.noMonths': 'अभी कोई चैट नहीं',
  'hm12.moreFilters': 'और फ़िल्टर',
  'hm12.yourLists': 'आपकी लिस्ट',
  'hm12.edit': 'बदलें',
  'hm12.listOptions': 'चैट लिस्ट विकल्प',
  'hm12.markAllRead': 'सभी को पढ़ा हुआ मार्क करें',
  'hm12.markedRead': 'सभी चैट पढ़ी हुई मार्क हो गईं',
  'hm12.search': 'चैट खोजें',
  'hm12.view': 'चैट कैसे दिखें',
  'hm12.noneInMonth': '{m} में कोई चैट नहीं',
  'hm12.showAllDates': 'सभी तारीख़ें दिखाएँ',
  'sel12.more': 'और विकल्प',
  'sel12.deleteOne': 'मैसेज हटाएँ?',
  'sel12.someFailed': '{n} सभी के लिए नहीं हटाए जा सके। कनेक्शन जाँचें और फिर कोशिश करें।'
}

export const home1212Strings: Record<'en' | 'te' | 'ta' | 'hi', Record<Home1212Key, string>> = { en, te, ta, hi }
export function useHome1212T(): (k: Home1212Key) => string {
  const lang = useAppPrefs((s) => s.language)
  return useCallback((k: Home1212Key) => (home1212Strings as Record<string, Record<Home1212Key, string>>)[lang]?.[k] ?? en[k], [lang])
}
