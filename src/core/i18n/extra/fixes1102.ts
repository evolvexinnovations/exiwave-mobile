import { useCallback } from 'react'
import { useAppPrefs } from '../../prefs/appPrefs'

/** Strings for the 2 Nov fixes (offline banner, phone number hint, remove-photo confirmation). */
const en = {
  'fx.offline': 'You’re offline. Messages will send when you’re back online.',
  'fx.phone.tooLong': 'That’s too many digits. Enter a valid 10-digit mobile number.',
  'fx.phone.invalid': 'Enter a valid mobile number.',
  'fx.photo.removeTitle': 'Remove profile photo?',
  'fx.photo.removeGroupTitle': 'Remove group photo?',
  'fx.photo.removeBody': 'People will see your initials instead.',
  'fx.photo.remove': 'Remove',
  'fx.cancel': 'Cancel',
  'fx.long.title': 'Message too long',
  'fx.long.body': 'This message is {n} characters. ExiWave can send up to about 45,000 characters in one message (fewer in Telugu, Tamil or Hindi). You can send it as a text file instead.',
  'fx.long.asFile': 'Send as file',
  'fx.long.editBody': 'An edited message can\'t be longer than about 45,000 characters. Shorten it and try again.',
  'fx.player.failed': 'Couldn’t open {site}',
  'fx.player.failedHint': 'Check your internet. Some Wi-Fi networks (office, college) block {site} — try mobile data.',
  'fx.player.retry': 'Try again',
  'fx.player.openApp': 'Open in the {site} app',
  'fx.player.openBrowser': 'Open in browser',
  'fx.player.spotifyOpening': 'Opening Spotify…',
  'fx.player.spotifyWhy': 'Spotify only plays full songs in its own app or a browser, so ExiWave opens it there.',
  'fx.player.slow': 'Taking long? Open it outside ExiWave:',
}
export type FixKey = keyof typeof en
const te: Record<FixKey, string> = {
  'fx.offline': 'మీరు ఆఫ్‌లైన్‌లో ఉన్నారు. మళ్లీ ఆన్‌లైన్‌కి వచ్చినప్పుడు మెసేజ్‌లు వెళ్తాయి.',
  'fx.phone.tooLong': 'అంకెలు ఎక్కువయ్యాయి. సరైన 10 అంకెల మొబైల్ నంబర్ నమోదు చేయండి.',
  'fx.phone.invalid': 'సరైన మొబైల్ నంబర్ నమోదు చేయండి.',
  'fx.photo.removeTitle': 'ప్రొఫైల్ ఫోటో తీసేయాలా?',
  'fx.photo.removeGroupTitle': 'గ్రూప్ ఫోటో తీసేయాలా?',
  'fx.photo.removeBody': 'ఫోటోకి బదులు మీ పేరు మొదటి అక్షరాలు కనిపిస్తాయి.',
  'fx.photo.remove': 'తీసేయండి',
  'fx.cancel': 'రద్దు చేయండి',
  'fx.long.title': 'మెసేజ్ చాలా పొడవుగా ఉంది',
  'fx.long.body': 'ఈ మెసేజ్‌లో {n} అక్షరాలు ఉన్నాయి. ExiWave ఒక మెసేజ్‌లో సుమారు 45,000 అక్షరాల వరకు పంపగలదు (తెలుగు, తమిళం, హిందీలో తక్కువ). బదులుగా దీన్ని టెక్స్ట్ ఫైల్‌గా పంపవచ్చు.',
  'fx.long.asFile': 'ఫైల్‌గా పంపండి',
  'fx.long.editBody': 'ఎడిట్ చేసిన మెసేజ్ సుమారు 45,000 అక్షరాలకు మించకూడదు. చిన్నగా చేసి మళ్లీ ప్రయత్నించండి.',
  'fx.player.failed': '{site} తెరవలేకపోయాం',
  'fx.player.failedHint': 'మీ ఇంటర్నెట్ చూడండి. కొన్ని Wi-Fi నెట్‌వర్క్‌లు (ఆఫీస్, కాలేజీ) {site}ను అడ్డుకుంటాయి — మొబైల్ డేటాతో ప్రయత్నించండి.',
  'fx.player.retry': 'మళ్ళీ ప్రయత్నించు',
  'fx.player.openApp': '{site} యాప్‌లో తెరువు',
  'fx.player.openBrowser': 'బ్రౌజర్‌లో తెరువు',
  'fx.player.spotifyOpening': 'Spotify తెరుస్తోంది…',
  'fx.player.spotifyWhy': 'Spotify పూర్తి పాటలను తన యాప్‌లో లేదా బ్రౌజర్‌లో మాత్రమే ప్లే చేస్తుంది, అందుకే ExiWave అక్కడ తెరుస్తుంది.',
  'fx.player.slow': 'ఎక్కువ సమయం పడుతోందా? ExiWave బయట తెరవండి:',
}
const ta: Record<FixKey, string> = {
  'fx.offline': 'நீங்கள் ஆஃப்லைனில் உள்ளீர்கள். மீண்டும் ஆன்லைனுக்கு வந்ததும் செய்திகள் அனுப்பப்படும்.',
  'fx.phone.tooLong': 'இலக்கங்கள் அதிகம். சரியான 10 இலக்க மொபைல் எண்ணை உள்ளிடவும்.',
  'fx.phone.invalid': 'சரியான மொபைல் எண்ணை உள்ளிடவும்.',
  'fx.photo.removeTitle': 'சுயவிவரப் படத்தை அகற்றவா?',
  'fx.photo.removeGroupTitle': 'குழுப் படத்தை அகற்றவா?',
  'fx.photo.removeBody': 'படத்திற்குப் பதிலாக உங்கள் பெயரின் முதலெழுத்துகள் தெரியும்.',
  'fx.photo.remove': 'அகற்று',
  'fx.cancel': 'ரத்துசெய்',
  'fx.long.title': 'செய்தி மிக நீளமாக உள்ளது',
  'fx.long.body': 'இந்தச் செய்தியில் {n} எழுத்துகள் உள்ளன. ExiWave ஒரு செய்தியில் சுமார் 45,000 எழுத்துகள் வரை அனுப்பும் (தெலுங்கு, தமிழ், இந்தியில் குறைவு). இதை உரைக் கோப்பாக அனுப்பலாம்.',
  'fx.long.asFile': 'கோப்பாக அனுப்பு',
  'fx.long.editBody': 'திருத்திய செய்தி சுமார் 45,000 எழுத்துகளுக்கு மேல் இருக்கக்கூடாது. சுருக்கி மீண்டும் முயற்சிக்கவும்.',
  'fx.player.failed': '{site} திறக்க முடியவில்லை',
  'fx.player.failedHint': 'உங்கள் இணையத்தைச் சரிபார்க்கவும். சில Wi-Fi நெட்வொர்க்குகள் (அலுவலகம், கல்லூரி) {site}ஐத் தடுக்கும் — மொபைல் டேட்டாவை முயலவும்.',
  'fx.player.retry': 'மீண்டும் முயல்',
  'fx.player.openApp': '{site} செயலியில் திற',
  'fx.player.openBrowser': 'உலாவியில் திற',
  'fx.player.spotifyOpening': 'Spotify திறக்கிறது…',
  'fx.player.spotifyWhy': 'Spotify முழுப் பாடல்களை தன் செயலியில் அல்லது உலாவியில் மட்டுமே இயக்கும், அதனால் ExiWave அங்கு திறக்கிறது.',
  'fx.player.slow': 'நேரம் ஆகிறதா? ExiWave-க்கு வெளியே திறக்கவும்:',
}
const hi: Record<FixKey, string> = {
  'fx.offline': 'आप ऑफ़लाइन हैं। वापस ऑनलाइन आने पर मैसेज भेज दिए जाएंगे।',
  'fx.phone.tooLong': 'अंक ज़्यादा हैं। सही 10 अंकों का मोबाइल नंबर डालें।',
  'fx.phone.invalid': 'सही मोबाइल नंबर डालें।',
  'fx.photo.removeTitle': 'प्रोफ़ाइल फ़ोटो हटाएं?',
  'fx.photo.removeGroupTitle': 'ग्रुप फ़ोटो हटाएं?',
  'fx.photo.removeBody': 'फ़ोटो की जगह आपके नाम के पहले अक्षर दिखेंगे।',
  'fx.photo.remove': 'हटाएं',
  'fx.cancel': 'रद्द करें',
  'fx.long.title': 'मैसेज बहुत लंबा है',
  'fx.long.body': 'इस मैसेज में {n} अक्षर हैं। ExiWave एक मैसेज में लगभग 45,000 अक्षर तक भेज सकता है (तेलुगु, तमिल या हिंदी में कम)। आप इसे टेक्स्ट फ़ाइल के रूप में भेज सकते हैं।',
  'fx.long.asFile': 'फ़ाइल के रूप में भेजें',
  'fx.long.editBody': 'एडिट किया गया मैसेज लगभग 45,000 अक्षरों से लंबा नहीं हो सकता। छोटा करके फिर से कोशिश करें।',
  'fx.player.failed': '{site} नहीं खुल सका',
  'fx.player.failedHint': 'अपना इंटरनेट जाँचें। कुछ Wi-Fi नेटवर्क (ऑफ़िस, कॉलेज) {site} को रोकते हैं — मोबाइल डेटा आज़माएँ।',
  'fx.player.retry': 'फिर से कोशिश करें',
  'fx.player.openApp': '{site} ऐप में खोलें',
  'fx.player.openBrowser': 'ब्राउज़र में खोलें',
  'fx.player.spotifyOpening': 'Spotify खुल रहा है…',
  'fx.player.spotifyWhy': 'Spotify पूरे गाने सिर्फ़ अपने ऐप या ब्राउज़र में चलाता है, इसलिए ExiWave उसे वहीं खोलता है।',
  'fx.player.slow': 'देर हो रही है? ExiWave के बाहर खोलें:',
}
export const fixStrings: Record<'en' | 'te' | 'ta' | 'hi', Record<FixKey, string>> = { en, te, ta, hi }
export function useFixT(): (k: FixKey) => string {
  const lang = useAppPrefs((s) => s.language)
  return useCallback((k: FixKey) => (fixStrings as Record<string, Record<FixKey, string>>)[lang]?.[k] ?? en[k], [lang])
}
export function fixNow(k: FixKey): string {
  const lang = useAppPrefs.getState().language
  return (fixStrings as Record<string, Record<FixKey, string>>)[lang]?.[k] ?? en[k]
}
