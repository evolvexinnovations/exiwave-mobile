/**
 * Strings for chat wallpapers (Settings → Appearance and the per-chat picker). Kept separate from
 * strings.ts like extra/games.ts; screens resolve keys with `useWallpaperT()`.
 */
import { useCallback } from 'react'
import { useAppPrefs } from '../../prefs/appPrefs'

const en = {
  'wallpaper.title': 'Chat wallpaper',
  'wallpaper.menu': 'Wallpaper',
  'wallpaper.settingsHint': 'A colour, pattern or your own photo behind every chat. Any chat can also have its own from its ⋮ menu.',
  'wallpaper.change': 'Change',
  'wallpaper.allChats': 'Applies to all chats',
  'wallpaper.thisChat': 'This chat only',
  'wallpaper.customSet': 'This chat has its own wallpaper',
  'wallpaper.usingDefault': 'Using the default wallpaper',
  'wallpaper.tab.colors': 'Colours',
  'wallpaper.tab.gradients': 'Gradients',
  'wallpaper.tab.patterns': 'Patterns',
  'wallpaper.tab.photo': 'Photo',
  'wallpaper.tab.library': 'Wallpapers',
  'wallpaper.libCredit': 'Photos from Unsplash, via Picsum',
  'wallpaper.libFail': "Couldn't load wallpapers. Check your internet.",
  'wallpaper.libMore': 'Load more',
  'wallpaper.none': 'None',
  'wallpaper.noneHint': 'Plain theme background',
  'wallpaper.tint': 'Background tint',
  'wallpaper.yourPhoto': 'Your photo',
  'wallpaper.gallery': 'Choose from gallery',
  'wallpaper.camera': 'Take a photo',
  'wallpaper.photoHint': 'The photo is copied into ExiWave, so it stays even if you delete it from your gallery.',
  'wallpaper.dim': 'Dim',
  'wallpaper.dim.off': 'Off',
  'wallpaper.dim.light': 'Light',
  'wallpaper.dim.medium': 'Medium',
  'wallpaper.dim.strong': 'Strong',
  'wallpaper.apply': 'Apply',
  'wallpaper.useDefault': 'Use default',
  'wallpaper.remove': 'Remove wallpaper',
  'wallpaper.permPhoto': 'Allow photo access to pick a wallpaper.',
  'wallpaper.permCamera': 'Allow camera access to take a wallpaper photo.',
  'wallpaper.photoFailed': 'That photo could not be used. Try another one.'
} as const

export type WallpaperKey = keyof typeof en

const te: Record<WallpaperKey, string> = {
  'wallpaper.title': 'చాట్ వాల్‌పేపర్',
  'wallpaper.menu': 'వాల్‌పేపర్',
  'wallpaper.settingsHint': 'ప్రతి చాట్ వెనుక ఒక రంగు, నమూనా లేదా మీ సొంత ఫోటో. ఏ చాట్‌కైనా ⋮ మెనూ నుండి దాని సొంత వాల్‌పేపర్ పెట్టవచ్చు.',
  'wallpaper.change': 'మార్చు',
  'wallpaper.allChats': 'అన్ని చాట్‌లకు వర్తిస్తుంది',
  'wallpaper.thisChat': 'ఈ చాట్‌కు మాత్రమే',
  'wallpaper.customSet': 'ఈ చాట్‌కు సొంత వాల్‌పేపర్ ఉంది',
  'wallpaper.usingDefault': 'డిఫాల్ట్ వాల్‌పేపర్ ఉపయోగిస్తోంది',
  'wallpaper.tab.colors': 'రంగులు',
  'wallpaper.tab.gradients': 'గ్రేడియంట్లు',
  'wallpaper.tab.patterns': 'నమూనాలు',
  'wallpaper.tab.photo': 'ఫోటో',
  'wallpaper.tab.library': 'వాల్‌పేపర్లు',
  'wallpaper.libCredit': 'Unsplash ఫోటోలు (Picsum ద్వారా)',
  'wallpaper.libFail': "వాల్‌పేపర్లు లోడ్ కాలేదు. ఇంటర్నెట్ చూడండి.",
  'wallpaper.libMore': 'ఇంకా చూపండి',
  'wallpaper.none': 'ఏదీ లేదు',
  'wallpaper.noneHint': 'సాదా థీమ్ నేపథ్యం',
  'wallpaper.tint': 'నేపథ్య రంగు',
  'wallpaper.yourPhoto': 'మీ ఫోటో',
  'wallpaper.gallery': 'గ్యాలరీ నుండి ఎంచుకోండి',
  'wallpaper.camera': 'ఫోటో తీయండి',
  'wallpaper.photoHint': 'ఫోటో ExiWaveలోకి కాపీ అవుతుంది, కాబట్టి గ్యాలరీ నుండి తొలగించినా ఉంటుంది.',
  'wallpaper.dim': 'మసక',
  'wallpaper.dim.off': 'ఆఫ్',
  'wallpaper.dim.light': 'తక్కువ',
  'wallpaper.dim.medium': 'మధ్యస్థం',
  'wallpaper.dim.strong': 'ఎక్కువ',
  'wallpaper.apply': 'వర్తింపజేయి',
  'wallpaper.useDefault': 'డిఫాల్ట్ ఉపయోగించు',
  'wallpaper.remove': 'వాల్‌పేపర్ తీసివేయి',
  'wallpaper.permPhoto': 'వాల్‌పేపర్ ఎంచుకోవడానికి ఫోటో యాక్సెస్ అనుమతించండి.',
  'wallpaper.permCamera': 'వాల్‌పేపర్ ఫోటో తీయడానికి కెమెరా యాక్సెస్ అనుమతించండి.',
  'wallpaper.photoFailed': 'ఆ ఫోటోను ఉపయోగించలేకపోయాం. మరొకటి ప్రయత్నించండి.'
}

const ta: Record<WallpaperKey, string> = {
  'wallpaper.title': 'அரட்டை வால்பேப்பர்',
  'wallpaper.menu': 'வால்பேப்பர்',
  'wallpaper.settingsHint': 'ஒவ்வொரு அரட்டைக்கும் பின்னால் ஒரு நிறம், வடிவம் அல்லது உங்கள் சொந்த புகைப்படம். எந்த அரட்டைக்கும் ⋮ மெனுவில் தனி வால்பேப்பர் வைக்கலாம்.',
  'wallpaper.change': 'மாற்று',
  'wallpaper.allChats': 'எல்லா அரட்டைகளுக்கும் பொருந்தும்',
  'wallpaper.thisChat': 'இந்த அரட்டைக்கு மட்டும்',
  'wallpaper.customSet': 'இந்த அரட்டைக்கு தனி வால்பேப்பர் உள்ளது',
  'wallpaper.usingDefault': 'இயல்புநிலை வால்பேப்பர் பயன்படுத்தப்படுகிறது',
  'wallpaper.tab.colors': 'நிறங்கள்',
  'wallpaper.tab.gradients': 'சாய்வுகள்',
  'wallpaper.tab.patterns': 'வடிவங்கள்',
  'wallpaper.tab.photo': 'புகைப்படம்',
  'wallpaper.tab.library': 'வால்பேப்பர்கள்',
  'wallpaper.libCredit': 'Unsplash புகைப்படங்கள் (Picsum வழியாக)',
  'wallpaper.libFail': "வால்பேப்பர்கள் ஏற்றப்படவில்லை. இணையத்தைச் சரிபார்க்கவும்.",
  'wallpaper.libMore': 'மேலும் ஏற்று',
  'wallpaper.none': 'எதுவும் இல்லை',
  'wallpaper.noneHint': 'சாதாரண தீம் பின்னணி',
  'wallpaper.tint': 'பின்னணி நிறம்',
  'wallpaper.yourPhoto': 'உங்கள் புகைப்படம்',
  'wallpaper.gallery': 'கேலரியில் இருந்து தேர்வு',
  'wallpaper.camera': 'புகைப்படம் எடு',
  'wallpaper.photoHint': 'புகைப்படம் ExiWave-க்குள் நகலெடுக்கப்படும்; கேலரியில் நீக்கினாலும் இருக்கும்.',
  'wallpaper.dim': 'மங்கல்',
  'wallpaper.dim.off': 'இல்லை',
  'wallpaper.dim.light': 'லேசாக',
  'wallpaper.dim.medium': 'நடுத்தரம்',
  'wallpaper.dim.strong': 'அதிகம்',
  'wallpaper.apply': 'பயன்படுத்து',
  'wallpaper.useDefault': 'இயல்புநிலையைப் பயன்படுத்து',
  'wallpaper.remove': 'வால்பேப்பரை நீக்கு',
  'wallpaper.permPhoto': 'வால்பேப்பர் தேர்வு செய்ய புகைப்பட அணுகலை அனுமதிக்கவும்.',
  'wallpaper.permCamera': 'வால்பேப்பர் புகைப்படம் எடுக்க கேமரா அணுகலை அனுமதிக்கவும்.',
  'wallpaper.photoFailed': 'அந்தப் புகைப்படத்தைப் பயன்படுத்த முடியவில்லை. வேறு ஒன்றை முயற்சிக்கவும்.'
}

const hi: Record<WallpaperKey, string> = {
  'wallpaper.title': 'चैट वॉलपेपर',
  'wallpaper.menu': 'वॉलपेपर',
  'wallpaper.settingsHint': 'हर चैट के पीछे एक रंग, पैटर्न या आपकी अपनी फ़ोटो। किसी भी चैट के ⋮ मेनू से उसका अलग वॉलपेपर भी रख सकते हैं।',
  'wallpaper.change': 'बदलें',
  'wallpaper.allChats': 'सभी चैट पर लागू',
  'wallpaper.thisChat': 'सिर्फ़ इस चैट के लिए',
  'wallpaper.customSet': 'इस चैट का अपना वॉलपेपर है',
  'wallpaper.usingDefault': 'डिफ़ॉल्ट वॉलपेपर इस्तेमाल हो रहा है',
  'wallpaper.tab.colors': 'रंग',
  'wallpaper.tab.gradients': 'ग्रेडिएंट',
  'wallpaper.tab.patterns': 'पैटर्न',
  'wallpaper.tab.photo': 'फ़ोटो',
  'wallpaper.tab.library': 'वॉलपेपर',
  'wallpaper.libCredit': 'Unsplash फ़ोटो (Picsum से)',
  'wallpaper.libFail': "वॉलपेपर लोड नहीं हुए। इंटरनेट जाँचें।",
  'wallpaper.libMore': 'और दिखाएँ',
  'wallpaper.none': 'कोई नहीं',
  'wallpaper.noneHint': 'सादा थीम बैकग्राउंड',
  'wallpaper.tint': 'बैकग्राउंड रंग',
  'wallpaper.yourPhoto': 'आपकी फ़ोटो',
  'wallpaper.gallery': 'गैलरी से चुनें',
  'wallpaper.camera': 'फ़ोटो लें',
  'wallpaper.photoHint': 'फ़ोटो ExiWave में कॉपी हो जाती है, इसलिए गैलरी से हटाने पर भी बनी रहती है।',
  'wallpaper.dim': 'धुंधलापन',
  'wallpaper.dim.off': 'बंद',
  'wallpaper.dim.light': 'हल्का',
  'wallpaper.dim.medium': 'मध्यम',
  'wallpaper.dim.strong': 'गहरा',
  'wallpaper.apply': 'लागू करें',
  'wallpaper.useDefault': 'डिफ़ॉल्ट इस्तेमाल करें',
  'wallpaper.remove': 'वॉलपेपर हटाएँ',
  'wallpaper.permPhoto': 'वॉलपेपर चुनने के लिए फ़ोटो एक्सेस दें।',
  'wallpaper.permCamera': 'वॉलपेपर फ़ोटो लेने के लिए कैमरा एक्सेस दें।',
  'wallpaper.photoFailed': 'यह फ़ोटो इस्तेमाल नहीं हो सकी। कोई और आज़माएँ।'
}

export const wallpaperStrings: { en: Record<WallpaperKey, string>; te: Record<WallpaperKey, string>; ta: Record<WallpaperKey, string>; hi: Record<WallpaperKey, string> } = { en, te, ta, hi }

/** Hook: `w(key)` bound to the app language; re-renders on language change. */
export function useWallpaperT(): (k: WallpaperKey) => string {
  const lang = useAppPrefs((s) => s.language)
  return useCallback((k: WallpaperKey) => wallpaperStrings[lang]?.[k] ?? wallpaperStrings.en[k], [lang])
}
