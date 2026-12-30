/**
 * Strings for call status, caller identity, audio routes and live captions / translation.
 * Resolve with `useCxT()` (or `cxNow()` outside React). English is the source; te/ta/hi mirror every key.
 * `{name}` / `{lang}` are filled with `fill()`.
 */
import { useCallback } from 'react'
import { useAppPrefs } from '../../prefs/appPrefs'

const en = {
  'cx.calling': 'Calling…',
  'cx.ringing': 'Ringing…',
  'cx.connecting': 'Connecting…',
  'cx.reconnecting': 'Reconnecting…',
  'cx.declined': 'Call declined',
  'cx.busy': 'On another call',
  'cx.noAnswer': 'No answer',
  'cx.cancelled': 'Call cancelled',
  'cx.failed': 'Call failed',
  'cx.ended': 'Call ended',
  'cx.weak': 'Weak connection',
  'cx.poor': 'Poor connection — audio may break up',
  'cx.notInContacts': 'Not in your contacts',
  'cx.unknownCaller': 'Unknown caller',
  'cx.exiCall': 'ExiWave call',
  'cx.audio': 'Audio',
  'cx.route.earpiece': 'Phone',
  'cx.route.speaker': 'Speaker',
  'cx.route.headset': 'Headphones',
  'cx.route.bluetooth': 'Bluetooth',
  'cx.captions': 'Captions',
  'cx.langPanel': 'Language and captions',
  'cx.mode.off': 'Off',
  'cx.mode.original': 'Captions in their language',
  'cx.mode.translated': 'Translated captions',
  'cx.mode.both': 'Original and translation',
  'cx.translateTo': 'Translate into',
  'cx.iSpeak': 'I speak',
  'cx.audioMode': 'What I hear',
  'cx.audio.original': 'Their voice',
  'cx.audio.translated': 'Spoken translation (their voice lowered)',
  'cx.audio.mixed': 'Their voice and the spoken translation',
  'cx.audioNote': 'The spoken translation plays only on your phone. Your microphone pauses while it speaks so it never reaches {name}.',
  'cx.ttsUnavailable': 'Spoken translation isn’t available for {lang} on this phone.',
  'cx.sttUnavailable': 'Live captions aren’t available for {lang} on this phone.',
  'cx.needsLiveKit': 'Captions aren’t available on this connection.',
  'cx.consentTitle': '{name} turned on live captions',
  'cx.consentBody': 'If you allow it, your phone turns your speech into text and sends it to {name} during this call. To translate it, ExiWave sends that text (never audio) to its translation service. Nothing is recorded or kept after the call. You can stop at any time.',
  'cx.allow': 'Allow',
  'cx.notNow': 'Not now',
  'cx.waiting': 'Waiting for {name} to allow captions…',
  'cx.declinedCaptions': '{name} didn’t allow captions.',
  'cx.sharing': 'Your speech is captioned for {name}',
  'cx.stopSharing': 'Stop',
  'cx.aiNote': 'Automatic captions — may contain mistakes',
  'cx.delayed': 'Translation delayed…',
  'cx.trUnavailable': 'Translation unavailable — showing what they said',
  'cx.hint': 'Captions appear when {name} speaks',
  'cx.you': 'You',
  'cx.close': 'Close',
  'cx.minimize': 'Back to chats (call continues)',
  'cx.returnToCall': 'Return to call',
  'cx.onPhoneCall': 'You’re on a phone call. End it to make an ExiWave call.',
  'cx.onHoldMe': 'On hold · you’re on a phone call',
  'cx.onHoldPeer': 'On hold · {name} is on another call',
  'cx.captionsStopped': 'Captions stopped on {name}’s phone (speech recognition isn’t working there).',
  'cx.sttFailed': 'Captions of your speech stopped: speech recognition isn’t working on this phone.'
} as const

export type CxKey = keyof typeof en

const te: Record<CxKey, string> = {
  'cx.calling': 'కాల్ చేస్తోంది…', 'cx.ringing': 'రింగ్ అవుతోంది…', 'cx.connecting': 'కనెక్ట్ అవుతోంది…', 'cx.reconnecting': 'మళ్లీ కనెక్ట్ అవుతోంది…',
  'cx.declined': 'కాల్ తిరస్కరించారు', 'cx.busy': 'వేరే కాల్‌లో ఉన్నారు', 'cx.noAnswer': 'జవాబు లేదు', 'cx.cancelled': 'కాల్ రద్దయింది', 'cx.failed': 'కాల్ విఫలమైంది', 'cx.ended': 'కాల్ ముగిసింది',
  'cx.weak': 'కనెక్షన్ బలహీనంగా ఉంది', 'cx.poor': 'కనెక్షన్ బాగాలేదు — ఆడియో తెగిపోవచ్చు',
  'cx.notInContacts': 'మీ కాంటాక్ట్స్‌లో లేరు', 'cx.unknownCaller': 'తెలియని కాలర్', 'cx.exiCall': 'ExiWave కాల్',
  'cx.audio': 'ఆడియో', 'cx.route.earpiece': 'ఫోన్', 'cx.route.speaker': 'స్పీకర్', 'cx.route.headset': 'హెడ్‌ఫోన్స్', 'cx.route.bluetooth': 'బ్లూటూత్',
  'cx.captions': 'క్యాప్షన్లు', 'cx.langPanel': 'భాష మరియు క్యాప్షన్లు',
  'cx.mode.off': 'ఆఫ్', 'cx.mode.original': 'వారి భాషలో క్యాప్షన్లు', 'cx.mode.translated': 'అనువదించిన క్యాప్షన్లు', 'cx.mode.both': 'అసలు మరియు అనువాదం',
  'cx.translateTo': 'దీనిలోకి అనువదించండి', 'cx.iSpeak': 'నేను మాట్లాడే భాష', 'cx.audioMode': 'నేను వినేది',
  'cx.audio.original': 'వారి స్వరం', 'cx.audio.translated': 'అనువాదం చదివి వినిపించండి (వారి స్వరం తగ్గుతుంది)', 'cx.audio.mixed': 'వారి స్వరం మరియు అనువాదం రెండూ',
  'cx.audioNote': 'అనువాదం మీ ఫోన్‌లో మాత్రమే వినిపిస్తుంది. అది మాట్లాడుతున్నప్పుడు మీ మైక్ ఆగుతుంది, కాబట్టి {name}కి చేరదు.',
  'cx.ttsUnavailable': 'ఈ ఫోన్‌లో {lang} అనువాదం వినిపించడం అందుబాటులో లేదు.', 'cx.sttUnavailable': 'ఈ ఫోన్‌లో {lang} లైవ్ క్యాప్షన్లు అందుబాటులో లేవు.',
  'cx.needsLiveKit': 'ఈ కనెక్షన్‌లో క్యాప్షన్లు అందుబాటులో లేవు.',
  'cx.consentTitle': '{name} లైవ్ క్యాప్షన్లు ఆన్ చేశారు',
  'cx.consentBody': 'మీరు అనుమతిస్తే, ఈ కాల్‌లో మీ మాటలను మీ ఫోన్ టెక్స్ట్‌గా మార్చి {name}కి పంపుతుంది. అనువదించడానికి ExiWave ఆ టెక్స్ట్‌ను (ఆడియో కాదు) తన అనువాద సేవకు పంపుతుంది. ఏదీ రికార్డ్ చేయబడదు, కాల్ తర్వాత ఉంచబడదు. ఎప్పుడైనా ఆపవచ్చు.',
  'cx.allow': 'అనుమతించు', 'cx.notNow': 'ఇప్పుడు కాదు', 'cx.waiting': '{name} క్యాప్షన్లను అనుమతించే వరకు వేచి ఉంది…', 'cx.declinedCaptions': '{name} క్యాప్షన్లను అనుమతించలేదు.',
  'cx.sharing': 'మీ మాటలు {name} కోసం క్యాప్షన్లుగా వెళ్తున్నాయి', 'cx.stopSharing': 'ఆపు', 'cx.aiNote': 'ఆటోమేటిక్ క్యాప్షన్లు — తప్పులు ఉండవచ్చు',
  'cx.delayed': 'అనువాదం ఆలస్యమవుతోంది…', 'cx.trUnavailable': 'అనువాదం అందుబాటులో లేదు — వారు చెప్పింది చూపిస్తున్నాం', 'cx.hint': '{name} మాట్లాడినప్పుడు క్యాప్షన్లు కనిపిస్తాయి',
  'cx.you': 'మీరు', 'cx.close': 'మూసివేయి', 'cx.minimize': 'చాట్‌లకు వెళ్లండి (కాల్ కొనసాగుతుంది)', 'cx.returnToCall': 'కాల్‌కు తిరిగి వెళ్లండి',
  'cx.onPhoneCall': 'మీరు ఫోన్ కాల్‌లో ఉన్నారు. ExiWave కాల్ చేయడానికి దాన్ని ముగించండి.',
  'cx.onHoldMe': 'హోల్డ్‌లో ఉంది · మీరు ఫోన్ కాల్‌లో ఉన్నారు',
  'cx.onHoldPeer': 'హోల్డ్‌లో ఉంది · {name} మరో కాల్‌లో ఉన్నారు',
  'cx.captionsStopped': '{name} ఫోన్‌లో క్యాప్షన్లు ఆగిపోయాయి (అక్కడ మాట గుర్తింపు పనిచేయడం లేదు).',
  'cx.sttFailed': 'మీ మాటల క్యాప్షన్లు ఆగిపోయాయి: ఈ ఫోన్‌లో మాట గుర్తింపు పనిచేయడం లేదు.'
}

const ta: Record<CxKey, string> = {
  'cx.calling': 'அழைக்கிறது…', 'cx.ringing': 'ஒலிக்கிறது…', 'cx.connecting': 'இணைக்கிறது…', 'cx.reconnecting': 'மீண்டும் இணைக்கிறது…',
  'cx.declined': 'அழைப்பு நிராகரிக்கப்பட்டது', 'cx.busy': 'வேறு அழைப்பில் உள்ளார்', 'cx.noAnswer': 'பதில் இல்லை', 'cx.cancelled': 'அழைப்பு ரத்து', 'cx.failed': 'அழைப்பு தோல்வி', 'cx.ended': 'அழைப்பு முடிந்தது',
  'cx.weak': 'இணைப்பு பலவீனம்', 'cx.poor': 'இணைப்பு மோசம் — ஒலி துண்டிக்கலாம்',
  'cx.notInContacts': 'உங்கள் தொடர்புகளில் இல்லை', 'cx.unknownCaller': 'தெரியாத அழைப்பாளர்', 'cx.exiCall': 'ExiWave அழைப்பு',
  'cx.audio': 'ஒலி', 'cx.route.earpiece': 'போன்', 'cx.route.speaker': 'ஸ்பீக்கர்', 'cx.route.headset': 'ஹெட்போன்', 'cx.route.bluetooth': 'ப்ளூடூத்',
  'cx.captions': 'தலைப்புகள்', 'cx.langPanel': 'மொழி மற்றும் தலைப்புகள்',
  'cx.mode.off': 'அணை', 'cx.mode.original': 'அவர்கள் மொழியில் தலைப்புகள்', 'cx.mode.translated': 'மொழிபெயர்த்த தலைப்புகள்', 'cx.mode.both': 'மூலமும் மொழிபெயர்ப்பும்',
  'cx.translateTo': 'இதற்கு மொழிபெயர்', 'cx.iSpeak': 'நான் பேசும் மொழி', 'cx.audioMode': 'நான் கேட்பது',
  'cx.audio.original': 'அவர்கள் குரல்', 'cx.audio.translated': 'மொழிபெயர்ப்பைப் பேசு (அவர்கள் குரல் குறையும்)', 'cx.audio.mixed': 'அவர்கள் குரலும் மொழிபெயர்ப்பும்',
  'cx.audioNote': 'மொழிபெயர்ப்பு உங்கள் போனில் மட்டும் ஒலிக்கும். அது பேசும்போது உங்கள் மைக் நிற்கும், அதனால் {name}க்கு போகாது.',
  'cx.ttsUnavailable': 'இந்த போனில் {lang} பேச்சு மொழிபெயர்ப்பு இல்லை.', 'cx.sttUnavailable': 'இந்த போனில் {lang} நேரடி தலைப்புகள் இல்லை.',
  'cx.needsLiveKit': 'இந்த இணைப்பில் தலைப்புகள் இல்லை.',
  'cx.consentTitle': '{name} நேரடி தலைப்புகளை இயக்கினார்',
  'cx.consentBody': 'அனுமதித்தால், இந்த அழைப்பில் உங்கள் பேச்சை உங்கள் போன் உரையாக மாற்றி {name}க்கு அனுப்பும். மொழிபெயர்க்க ExiWave அந்த உரையை (ஒலியை அல்ல) தன் மொழிபெயர்ப்பு சேவைக்கு அனுப்பும். எதுவும் பதிவு செய்யப்படாது, அழைப்புக்குப் பின் வைக்கப்படாது. எப்போது வேண்டுமானாலும் நிறுத்தலாம்.',
  'cx.allow': 'அனுமதி', 'cx.notNow': 'இப்போது வேண்டாம்', 'cx.waiting': '{name} அனுமதிக்கக் காத்திருக்கிறது…', 'cx.declinedCaptions': '{name} தலைப்புகளை அனுமதிக்கவில்லை.',
  'cx.sharing': 'உங்கள் பேச்சு {name}க்கு தலைப்பாகிறது', 'cx.stopSharing': 'நிறுத்து', 'cx.aiNote': 'தானியங்கி தலைப்புகள் — பிழைகள் இருக்கலாம்',
  'cx.delayed': 'மொழிபெயர்ப்பு தாமதம்…', 'cx.trUnavailable': 'மொழிபெயர்ப்பு இல்லை — அவர்கள் சொன்னதைக் காட்டுகிறோம்', 'cx.hint': '{name} பேசும்போது தலைப்புகள் தோன்றும்',
  'cx.you': 'நீங்கள்', 'cx.close': 'மூடு', 'cx.minimize': 'அரட்டைகளுக்குச் செல் (அழைப்பு தொடரும்)', 'cx.returnToCall': 'அழைப்புக்குத் திரும்பு',
  'cx.onPhoneCall': 'நீங்கள் ஒரு போன் அழைப்பில் உள்ளீர்கள். ExiWave அழைப்பு செய்ய அதை முடிக்கவும்.',
  'cx.onHoldMe': 'காத்திருப்பில் · நீங்கள் போன் அழைப்பில் உள்ளீர்கள்',
  'cx.onHoldPeer': 'காத்திருப்பில் · {name} வேறொரு அழைப்பில் உள்ளார்',
  'cx.captionsStopped': '{name} போனில் தலைப்புகள் நின்றுவிட்டன (அங்கு பேச்சு அறிதல் வேலை செய்யவில்லை).',
  'cx.sttFailed': 'உங்கள் பேச்சின் தலைப்புகள் நின்றன: இந்த போனில் பேச்சு அறிதல் வேலை செய்யவில்லை.'
}

const hi: Record<CxKey, string> = {
  'cx.calling': 'कॉल कर रहे हैं…', 'cx.ringing': 'घंटी बज रही है…', 'cx.connecting': 'कनेक्ट हो रहा है…', 'cx.reconnecting': 'फिर से कनेक्ट हो रहा है…',
  'cx.declined': 'कॉल अस्वीकार हुई', 'cx.busy': 'दूसरी कॉल पर हैं', 'cx.noAnswer': 'कोई जवाब नहीं', 'cx.cancelled': 'कॉल रद्द हुई', 'cx.failed': 'कॉल विफल', 'cx.ended': 'कॉल समाप्त',
  'cx.weak': 'कमज़ोर कनेक्शन', 'cx.poor': 'खराब कनेक्शन — आवाज़ टूट सकती है',
  'cx.notInContacts': 'आपके संपर्कों में नहीं', 'cx.unknownCaller': 'अज्ञात कॉलर', 'cx.exiCall': 'ExiWave कॉल',
  'cx.audio': 'ऑडियो', 'cx.route.earpiece': 'फ़ोन', 'cx.route.speaker': 'स्पीकर', 'cx.route.headset': 'हेडफ़ोन', 'cx.route.bluetooth': 'ब्लूटूथ',
  'cx.captions': 'कैप्शन', 'cx.langPanel': 'भाषा और कैप्शन',
  'cx.mode.off': 'बंद', 'cx.mode.original': 'उनकी भाषा में कैप्शन', 'cx.mode.translated': 'अनुवादित कैप्शन', 'cx.mode.both': 'मूल और अनुवाद',
  'cx.translateTo': 'इसमें अनुवाद करें', 'cx.iSpeak': 'मैं बोलता/बोलती हूँ', 'cx.audioMode': 'मैं क्या सुनूँ',
  'cx.audio.original': 'उनकी आवाज़', 'cx.audio.translated': 'बोला गया अनुवाद (उनकी आवाज़ धीमी)', 'cx.audio.mixed': 'उनकी आवाज़ और बोला गया अनुवाद',
  'cx.audioNote': 'अनुवाद सिर्फ़ आपके फ़ोन पर सुनाई देता है। बोलते समय आपका माइक रुक जाता है, ताकि वह {name} तक न पहुँचे।',
  'cx.ttsUnavailable': 'इस फ़ोन पर {lang} में बोला गया अनुवाद उपलब्ध नहीं है।', 'cx.sttUnavailable': 'इस फ़ोन पर {lang} लाइव कैप्शन उपलब्ध नहीं हैं।',
  'cx.needsLiveKit': 'इस कनेक्शन पर कैप्शन उपलब्ध नहीं हैं।',
  'cx.consentTitle': '{name} ने लाइव कैप्शन चालू किए',
  'cx.consentBody': 'अनुमति देने पर, इस कॉल में आपका फ़ोन आपकी बातों को टेक्स्ट में बदलकर {name} को भेजेगा। अनुवाद के लिए ExiWave वह टेक्स्ट (आवाज़ नहीं) अपनी अनुवाद सेवा को भेजता है। कुछ भी रिकॉर्ड या कॉल के बाद रखा नहीं जाता। आप कभी भी रोक सकते हैं।',
  'cx.allow': 'अनुमति दें', 'cx.notNow': 'अभी नहीं', 'cx.waiting': '{name} की अनुमति का इंतज़ार…', 'cx.declinedCaptions': '{name} ने कैप्शन की अनुमति नहीं दी।',
  'cx.sharing': 'आपकी बातें {name} के लिए कैप्शन हो रही हैं', 'cx.stopSharing': 'रोकें', 'cx.aiNote': 'स्वचालित कैप्शन — गलतियाँ हो सकती हैं',
  'cx.delayed': 'अनुवाद में देरी…', 'cx.trUnavailable': 'अनुवाद उपलब्ध नहीं — उन्होंने जो कहा वही दिखा रहे हैं', 'cx.hint': '{name} के बोलने पर कैप्शन दिखेंगे',
  'cx.you': 'आप', 'cx.close': 'बंद करें', 'cx.minimize': 'चैट पर जाएँ (कॉल चलती रहेगी)', 'cx.returnToCall': 'कॉल पर लौटें',
  'cx.onPhoneCall': 'आप फ़ोन कॉल पर हैं। ExiWave कॉल करने के लिए उसे खत्म करें।',
  'cx.onHoldMe': 'होल्ड पर · आप फ़ोन कॉल पर हैं',
  'cx.onHoldPeer': 'होल्ड पर · {name} दूसरी कॉल पर हैं',
  'cx.captionsStopped': '{name} के फ़ोन पर कैप्शन रुक गए (वहाँ बोली पहचान काम नहीं कर रही)।',
  'cx.sttFailed': 'आपकी बोली के कैप्शन रुक गए: इस फ़ोन पर बोली पहचान काम नहीं कर रही।'
}

const strings: Record<'en' | 'te' | 'ta' | 'hi', Record<CxKey, string>> = { en, te, ta, hi }

export function useCxT(): (k: CxKey) => string {
  const lang = useAppPrefs((s) => s.language)
  return useCallback((k: CxKey) => strings[lang as 'en']?.[k] ?? en[k], [lang])
}

export function cxNow(k: CxKey): string {
  const lang = useAppPrefs.getState().language
  return strings[lang as 'en']?.[k] ?? en[k]
}
