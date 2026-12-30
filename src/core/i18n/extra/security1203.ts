import { useCallback } from 'react'
import { useAppPrefs } from '../../prefs/appPrefs'

/** Security records (3 Dec): sign-in location consent, Login activity, private address. */
const en = {
  'sec.loc.title': 'Sign-in location',
  'sec.loc.body': 'To keep your account safe, ExiWave notes where each sign-in happens. Only you and ExiWave’s security team can see it. It’s recorded once, now — you are never tracked.',
  'sec.loc.allow': 'Allow',
  'sec.loc.notNow': 'Not now',
  'sec.logins.title': 'Login activity',
  'sec.logins.hint': 'Every sign-in to your account. If one wasn’t you, sign that device out in Devices & sessions.',
  'sec.logins.none': 'No sign-ins recorded yet',
  'sec.logins.gps': 'Location',
  'sec.logins.network': 'From network',
  'sec.m.OTP': 'SMS code',
  'sec.m.FIREBASE': 'SMS code',
  'sec.m.PASSWORD': 'Password',
  'sec.m.TWO_STEP': 'Two-step PIN',
  'sec.m.PASSKEY': 'Passkey',
  'sec.m.LINKED': 'Linked device',
  'sec.m.REGISTER': 'New account',
  'sec.m.OTHER': 'Sign-in',
  'sec.addr.title': 'Address (private)',
  'sec.addr.hint': 'Never shown to other people. Used only for account security and verification.',
  'sec.addr.line': 'House / street',
  'sec.addr.city': 'City',
  'sec.addr.state': 'State',
  'sec.addr.pin': 'PIN code',
  'sec.addr.country': 'Country',
  'sec.addr.save': 'Save',
  'sec.addr.saved': 'Address saved',
  'sec.failed': 'Couldn’t load this right now. Please try again.'
}
export type SecKey = keyof typeof en
const te: Record<SecKey, string> = {
  'sec.loc.title': 'సైన్-ఇన్ లొకేషన్',
  'sec.loc.body': 'మీ ఖాతా సురక్షితంగా ఉండేందుకు, ప్రతి సైన్-ఇన్ ఎక్కడ జరిగిందో ExiWave నమోదు చేస్తుంది. మీకు మరియు ExiWave భద్రతా బృందానికి మాత్రమే కనిపిస్తుంది. ఇప్పుడు ఒక్కసారి మాత్రమే — మిమ్మల్ని ఎప్పుడూ ట్రాక్ చేయదు.',
  'sec.loc.allow': 'అనుమతించు',
  'sec.loc.notNow': 'ఇప్పుడు కాదు',
  'sec.logins.title': 'లాగిన్ కార్యకలాపం',
  'sec.logins.hint': 'మీ ఖాతాలోకి ప్రతి సైన్-ఇన్. ఏదైనా మీది కాకపోతే, డివైజ్‌లు & సెషన్‌లలో ఆ డివైజ్‌ను సైన్ అవుట్ చేయండి.',
  'sec.logins.none': 'ఇంకా సైన్-ఇన్‌లు నమోదు కాలేదు',
  'sec.logins.gps': 'లొకేషన్',
  'sec.logins.network': 'నెట్‌వర్క్ నుండి',
  'sec.m.OTP': 'SMS కోడ్',
  'sec.m.FIREBASE': 'SMS కోడ్',
  'sec.m.PASSWORD': 'పాస్‌వర్డ్',
  'sec.m.TWO_STEP': 'టూ-స్టెప్ PIN',
  'sec.m.PASSKEY': 'పాస్‌కీ',
  'sec.m.LINKED': 'లింక్ చేసిన డివైజ్',
  'sec.m.REGISTER': 'కొత్త ఖాతా',
  'sec.m.OTHER': 'సైన్-ఇన్',
  'sec.addr.title': 'చిరునామా (ప్రైవేట్)',
  'sec.addr.hint': 'ఇతరులకు ఎప్పుడూ కనిపించదు. ఖాతా భద్రత, ధృవీకరణ కోసం మాత్రమే.',
  'sec.addr.line': 'ఇల్లు / వీధి',
  'sec.addr.city': 'నగరం',
  'sec.addr.state': 'రాష్ట్రం',
  'sec.addr.pin': 'పిన్ కోడ్',
  'sec.addr.country': 'దేశం',
  'sec.addr.save': 'సేవ్ చేయి',
  'sec.addr.saved': 'చిరునామా సేవ్ అయింది',
  'sec.failed': 'ఇప్పుడు లోడ్ కాలేదు. దయచేసి మళ్లీ ప్రయత్నించండి.'
}
const ta: Record<SecKey, string> = {
  'sec.loc.title': 'உள்நுழைவு இருப்பிடம்',
  'sec.loc.body': 'உங்கள் கணக்கைப் பாதுகாக்க, ஒவ்வொரு உள்நுழைவும் எங்கே நடந்தது என்பதை ExiWave பதிவு செய்யும். உங்களுக்கும் ExiWave பாதுகாப்புக் குழுவுக்கும் மட்டுமே தெரியும். இப்போது ஒருமுறை மட்டும் — நீங்கள் கண்காணிக்கப்பட மாட்டீர்கள்.',
  'sec.loc.allow': 'அனுமதி',
  'sec.loc.notNow': 'இப்போது வேண்டாம்',
  'sec.logins.title': 'உள்நுழைவு செயல்பாடு',
  'sec.logins.hint': 'உங்கள் கணக்கின் ஒவ்வொரு உள்நுழைவும். ஏதாவது நீங்கள் இல்லையெனில், சாதனங்கள் & அமர்வுகளில் அந்தச் சாதனத்தை வெளியேற்றவும்.',
  'sec.logins.none': 'இன்னும் உள்நுழைவுகள் பதிவாகவில்லை',
  'sec.logins.gps': 'இருப்பிடம்',
  'sec.logins.network': 'நெட்வொர்க்கிலிருந்து',
  'sec.m.OTP': 'SMS குறியீடு',
  'sec.m.FIREBASE': 'SMS குறியீடு',
  'sec.m.PASSWORD': 'கடவுச்சொல்',
  'sec.m.TWO_STEP': 'இரு-படி PIN',
  'sec.m.PASSKEY': 'பாஸ்கீ',
  'sec.m.LINKED': 'இணைத்த சாதனம்',
  'sec.m.REGISTER': 'புதிய கணக்கு',
  'sec.m.OTHER': 'உள்நுழைவு',
  'sec.addr.title': 'முகவரி (தனிப்பட்டது)',
  'sec.addr.hint': 'மற்றவர்களுக்கு ஒருபோதும் காட்டப்படாது. கணக்குப் பாதுகாப்பு, சரிபார்ப்புக்கு மட்டும்.',
  'sec.addr.line': 'வீடு / தெரு',
  'sec.addr.city': 'நகரம்',
  'sec.addr.state': 'மாநிலம்',
  'sec.addr.pin': 'PIN குறியீடு',
  'sec.addr.country': 'நாடு',
  'sec.addr.save': 'சேமி',
  'sec.addr.saved': 'முகவரி சேமிக்கப்பட்டது',
  'sec.failed': 'இப்போது ஏற்ற முடியவில்லை. மீண்டும் முயலவும்.'
}
const hi: Record<SecKey, string> = {
  'sec.loc.title': 'साइन-इन लोकेशन',
  'sec.loc.body': 'आपका खाता सुरक्षित रखने के लिए ExiWave हर साइन-इन की जगह दर्ज करता है। यह सिर्फ़ आपको और ExiWave की सुरक्षा टीम को दिखती है। अभी सिर्फ़ एक बार — आपको कभी ट्रैक नहीं किया जाता।',
  'sec.loc.allow': 'अनुमति दें',
  'sec.loc.notNow': 'अभी नहीं',
  'sec.logins.title': 'लॉगिन गतिविधि',
  'sec.logins.hint': 'आपके खाते में हर साइन-इन। अगर कोई आपका नहीं है, तो डिवाइस और सेशन में उस डिवाइस को साइन आउट करें।',
  'sec.logins.none': 'अभी कोई साइन-इन दर्ज नहीं',
  'sec.logins.gps': 'लोकेशन',
  'sec.logins.network': 'नेटवर्क से',
  'sec.m.OTP': 'SMS कोड',
  'sec.m.FIREBASE': 'SMS कोड',
  'sec.m.PASSWORD': 'पासवर्ड',
  'sec.m.TWO_STEP': 'टू-स्टेप PIN',
  'sec.m.PASSKEY': 'पासकी',
  'sec.m.LINKED': 'लिंक किया डिवाइस',
  'sec.m.REGISTER': 'नया खाता',
  'sec.m.OTHER': 'साइन-इन',
  'sec.addr.title': 'पता (निजी)',
  'sec.addr.hint': 'दूसरों को कभी नहीं दिखता। सिर्फ़ खाते की सुरक्षा और सत्यापन के लिए।',
  'sec.addr.line': 'मकान / गली',
  'sec.addr.city': 'शहर',
  'sec.addr.state': 'राज्य',
  'sec.addr.pin': 'पिन कोड',
  'sec.addr.country': 'देश',
  'sec.addr.save': 'सेव करें',
  'sec.addr.saved': 'पता सेव हो गया',
  'sec.failed': 'अभी लोड नहीं हो सका। कृपया फिर कोशिश करें।'
}
export const secStrings: Record<'en' | 'te' | 'ta' | 'hi', Record<SecKey, string>> = { en, te, ta, hi }
export function useSecT(): (k: SecKey) => string {
  const lang = useAppPrefs((s) => s.language)
  return useCallback((k: SecKey) => (secStrings as Record<string, Record<SecKey, string>>)[lang]?.[k] ?? en[k], [lang])
}
export function secNow(k: SecKey): string {
  const lang = useAppPrefs.getState().language
  return (secStrings as Record<string, Record<SecKey, string>>)[lang]?.[k] ?? en[k]
}
