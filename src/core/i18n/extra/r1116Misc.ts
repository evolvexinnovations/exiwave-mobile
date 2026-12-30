import { useCallback } from 'react'
import { useAppPrefs } from '../../prefs/appPrefs'

/** Strings for the 16 Nov tester round (Misc): Wave wording + friendly names, "Share to…", leave game, group created date. */
const en = {
  'rmisc.share.title': 'Share to…',
  'rmisc.share.sub': 'Choose where to send it',
  'rmisc.share.toChat': 'Send to a chat',
  'rmisc.share.toChatHint': 'People and groups on ExiWave',
  'rmisc.share.text': 'Text',
  'rmisc.share.sending': 'Sending…',
  'rmisc.share.skipped': 'Some items couldn’t be shared (too large or not allowed): {n}',
  'rmisc.share.nothing': 'There’s nothing ExiWave can send from that share.',
  'rmisc.share.failed': 'Couldn’t send it. Please try again.',
  'rmisc.share.cancel': 'Cancel',
  'rmisc.waveGone.title': 'Wave file sharing has ended',
  'rmisc.waveGone.body': 'Sending files by code with Wave is no longer available. Send photos, videos and documents in any chat instead — they stay end-to-end encrypted.',
  'rmisc.waveGone.ok': 'Go to chats',
  'rmisc.share.connectTitle': 'Send to a business',
  'rmisc.version.title': 'App version',
  'rmisc.version.updated': 'Updated {date}',
  'rmisc.share.connectHint': 'Tap a business to send it to them on ExiConnect.',
  'rmisc.game.leaveTitle': 'Leave Game?',
  'rmisc.game.leaveBody': 'Are you sure you want to leave this game? Your current match will end, and you will lose this game.',
  'rmisc.game.leaveBtn': 'Leave Game',
  'rmisc.game.cancel': 'Cancel',
  'rmisc.group.createdOn': 'Created on {date}',
}
export type RMiscKey = keyof typeof en
const te: Record<RMiscKey, string> = {
  'rmisc.share.title': 'దీనికి షేర్ చేయి…',
  'rmisc.share.sub': 'ఎక్కడికి పంపాలో ఎంచుకోండి',
  'rmisc.share.toChat': 'చాట్‌కు పంపు',
  'rmisc.share.toChatHint': 'ExiWaveలోని వ్యక్తులు, గ్రూపులు',
  'rmisc.share.text': 'టెక్స్ట్',
  'rmisc.share.sending': 'పంపుతోంది…',
  'rmisc.share.skipped': 'కొన్ని అంశాలు షేర్ కాలేదు (చాలా పెద్దవి లేదా అనుమతి లేదు): {n}',
  'rmisc.share.nothing': 'ఆ షేర్‌లో ExiWave పంపగలిగేది ఏమీ లేదు.',
  'rmisc.share.failed': 'పంపలేకపోయాం. దయచేసి మళ్లీ ప్రయత్నించండి.',
  'rmisc.share.cancel': 'రద్దు చేయి',
  'rmisc.waveGone.title': 'వేవ్ ఫైల్ షేరింగ్ ముగిసింది',
  'rmisc.waveGone.body': 'కోడ్‌తో వేవ్ ద్వారా ఫైళ్లు పంపడం ఇక అందుబాటులో లేదు. ఫోటోలు, వీడియోలు, డాక్యుమెంట్లను ఏ చాట్‌లోనైనా పంపండి — అవి ఎండ్-టు-ఎండ్ ఎన్‌క్రిప్ట్ అయి ఉంటాయి.',
  'rmisc.waveGone.ok': 'చాట్‌లకు వెళ్లండి',
  'rmisc.share.connectTitle': 'వ్యాపారానికి పంపండి',
  'rmisc.version.title': 'యాప్ వెర్షన్',
  'rmisc.version.updated': 'అప్‌డేట్ చేసినది {date}',
  'rmisc.share.connectHint': 'ExiConnect‌లో పంపడానికి ఒక వ్యాపారాన్ని నొక్కండి.',
  'rmisc.game.leaveTitle': 'ఆట నుండి వెళ్లిపోవాలా?',
  'rmisc.game.leaveBody': 'మీరు ఖచ్చితంగా ఈ ఆట నుండి వెళ్లిపోవాలనుకుంటున్నారా? ప్రస్తుత మ్యాచ్ ముగుస్తుంది, మీరు ఈ ఆటలో ఓడిపోతారు.',
  'rmisc.game.leaveBtn': 'ఆట వదిలివెళ్లు',
  'rmisc.game.cancel': 'రద్దు చేయి',
  'rmisc.group.createdOn': '{date}న సృష్టించబడింది',
}
const ta: Record<RMiscKey, string> = {
  'rmisc.share.title': 'இதற்குப் பகிர்…',
  'rmisc.share.sub': 'எங்கே அனுப்ப வேண்டும் எனத் தேர்ந்தெடுக்கவும்',
  'rmisc.share.toChat': 'அரட்டைக்கு அனுப்பு',
  'rmisc.share.toChatHint': 'ExiWave-இல் உள்ள நபர்கள், குழுக்கள்',
  'rmisc.share.text': 'உரை',
  'rmisc.share.sending': 'அனுப்புகிறது…',
  'rmisc.share.skipped': 'சில உருப்படிகளைப் பகிர முடியவில்லை (மிகப் பெரியவை அல்லது அனுமதி இல்லை): {n}',
  'rmisc.share.nothing': 'அந்தப் பகிர்வில் ExiWave அனுப்பக்கூடியது எதுவும் இல்லை.',
  'rmisc.share.failed': 'அனுப்ப முடியவில்லை. மீண்டும் முயற்சிக்கவும்.',
  'rmisc.share.cancel': 'ரத்து செய்',
  'rmisc.waveGone.title': 'வேவ் கோப்புப் பகிர்வு நிறுத்தப்பட்டது',
  'rmisc.waveGone.body': 'குறியீட்டுடன் வேவ் மூலம் கோப்புகளை அனுப்புவது இனி கிடைக்காது. புகைப்படங்கள், வீடியோக்கள், ஆவணங்களை எந்த அரட்டையிலும் அனுப்புங்கள் — அவை முழுமையாக மறைகுறியாக்கப்பட்டவை.',
  'rmisc.waveGone.ok': 'அரட்டைகளுக்குச் செல்',
  'rmisc.share.connectTitle': 'வணிகத்திற்கு அனுப்பு',
  'rmisc.version.title': 'ஆப் பதிப்பு',
  'rmisc.version.updated': 'புதுப்பிக்கப்பட்டது {date}',
  'rmisc.share.connectHint': 'ExiConnect-இல் அனுப்ப ஒரு வணிகத்தைத் தட்டவும்.',
  'rmisc.game.leaveTitle': 'விளையாட்டை விட்டு வெளியேறவா?',
  'rmisc.game.leaveBody': 'இந்த விளையாட்டை விட்டு வெளியேற விரும்புகிறீர்களா? தற்போதைய போட்டி முடிவடையும், நீங்கள் இந்த விளையாட்டில் தோற்றுவிடுவீர்கள்.',
  'rmisc.game.leaveBtn': 'விளையாட்டை விட்டு வெளியேறு',
  'rmisc.game.cancel': 'ரத்து செய்',
  'rmisc.group.createdOn': '{date} அன்று உருவாக்கப்பட்டது',
}
const hi: Record<RMiscKey, string> = {
  'rmisc.share.title': 'इसमें शेयर करें…',
  'rmisc.share.sub': 'चुनें कि कहाँ भेजना है',
  'rmisc.share.toChat': 'चैट में भेजें',
  'rmisc.share.toChatHint': 'ExiWave पर लोग और ग्रुप',
  'rmisc.share.text': 'टेक्स्ट',
  'rmisc.share.sending': 'भेजा जा रहा है…',
  'rmisc.share.skipped': 'कुछ आइटम शेयर नहीं हो सके (बहुत बड़े या अनुमति नहीं): {n}',
  'rmisc.share.nothing': 'उस शेयर में ExiWave के भेजने लायक कुछ नहीं है।',
  'rmisc.share.failed': 'भेजा नहीं जा सका। कृपया फिर से कोशिश करें।',
  'rmisc.share.cancel': 'रद्द करें',
  'rmisc.waveGone.title': 'वेव फ़ाइल शेयरिंग बंद हो गई है',
  'rmisc.waveGone.body': 'कोड से वेव के ज़रिए फ़ाइलें भेजना अब उपलब्ध नहीं है। फ़ोटो, वीडियो और दस्तावेज़ किसी भी चैट में भेजें — वे एंड-टू-एंड एन्क्रिप्टेड रहते हैं।',
  'rmisc.waveGone.ok': 'चैट पर जाएँ',
  'rmisc.share.connectTitle': 'किसी बिज़नेस को भेजें',
  'rmisc.version.title': 'ऐप वर्ज़न',
  'rmisc.version.updated': 'अपडेट किया गया {date}',
  'rmisc.share.connectHint': 'ExiConnect पर भेजने के लिए किसी बिज़नेस पर टैप करें।',
  'rmisc.game.leaveTitle': 'गेम छोड़ें?',
  'rmisc.game.leaveBody': 'क्या आप सच में यह गेम छोड़ना चाहते हैं? आपका मौजूदा मैच खत्म हो जाएगा और आप यह गेम हार जाएँगे।',
  'rmisc.game.leaveBtn': 'गेम छोड़ें',
  'rmisc.game.cancel': 'रद्द करें',
  'rmisc.group.createdOn': '{date} को बनाया गया',
}
export const rMiscStrings: Record<'en' | 'te' | 'ta' | 'hi', Record<RMiscKey, string>> = { en, te, ta, hi }
export function useRMiscT(): (k: RMiscKey) => string {
  const lang = useAppPrefs((s) => s.language)
  return useCallback((k: RMiscKey) => (rMiscStrings as Record<string, Record<RMiscKey, string>>)[lang]?.[k] ?? en[k], [lang])
}
export function rMiscNow(k: RMiscKey): string {
  const lang = useAppPrefs.getState().language
  return (rMiscStrings as Record<string, Record<RMiscKey, string>>)[lang]?.[k] ?? en[k]
}
