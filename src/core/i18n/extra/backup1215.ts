import { useCallback } from 'react'
import { useAppPrefs } from '../../prefs/appPrefs'

/** 15 Dec (owner): backups are kept on the phone (a folder) or in the user's own Google Drive - not in ExiWave's cloud. */
const en = {
  'bk15.driveScope': 'Allow ExiWave to keep its backup in your Google Drive. Tap Link again and, on Google\'s screen, tick “See, create and delete its own configuration data in your Google Drive”.',
  'bk15.driveApiOff': 'Google Drive backup isn’t switched on for ExiWave yet. Please try again later or use a folder on this phone.',
  'bk15.intro': 'Back up your chats and media to a folder on this phone or to your own Google Drive, so you can restore them on a new phone. Backups are end-to-end encrypted on this phone first — neither ExiWave nor Google can read them.',
  'bk15.whereHeader': 'WHERE TO KEEP YOUR BACKUP',
  'bk15.toDrive': 'Back up to Google Drive',
  'bk15.driveOff': 'Google Drive not linked',
  'bk15.onlyFolder': 'Only the folder on this phone',
  'bk15.nowhere': 'Choose where to keep your backup',
  'bk15.nowhereHint': 'Pick a folder on this phone, link your Google Drive, or both.',
  'bk15.pickDrive': 'Google Drive',
  'bk15.pickFolder': 'Folder on this phone',
  'bk15.unlinkHint': 'Backups will then only be saved to the folder on this phone (if you chose one). Files already in Drive are not deleted.',
  'bk15.oldCloud': 'Older backup in ExiWave cloud',
  'bk15.oldCloudHint': 'ExiWave no longer keeps new backups. You can still restore this one, then delete it.',
  'bk15.deleteOld': 'Delete the old ExiWave cloud backup',
  'bk15.driveNeedsSetup': 'Google Drive isn’t available in this version yet. Use a folder on this phone.',
  'bk15.folderNotWritable': 'ExiWave can’t save into that folder (Android doesn’t allow writing to folders picked under “Downloads”). Tap “Change folder” and pick or create a folder under your phone’s internal storage, for example “ExiWave”.'
}
export type Backup1215Key = keyof typeof en
const te: Record<Backup1215Key, string> = {
  'bk15.driveScope': 'మీ Google Driveలో బ్యాకప్ ఉంచడానికి ExiWaveకి అనుమతి ఇవ్వండి. మళ్లీ లింక్ నొక్కి, Google స్క్రీన్‌లో “See, create and delete its own configuration data in your Google Drive” బాక్స్‌ను టిక్ చేయండి.',
  'bk15.driveApiOff': 'ExiWave కోసం Google Drive బ్యాకప్ ఇంకా ఆన్ కాలేదు. తర్వాత మళ్లీ ప్రయత్నించండి లేదా ఈ ఫోన్‌లోని ఫోల్డర్‌ను ఉపయోగించండి.',
  'bk15.intro': 'కొత్త ఫోన్‌లో రీస్టోర్ చేసుకోవడానికి మీ చాట్‌లు, మీడియాను ఈ ఫోన్‌లోని ఫోల్డర్‌కి లేదా మీ సొంత Google Driveకి బ్యాకప్ చేయండి. బ్యాకప్‌లు ముందుగా ఈ ఫోన్‌లోనే ఎండ్-టు-ఎండ్ ఎన్‌క్రిప్ట్ అవుతాయి — ExiWave కానీ Google కానీ చదవలేవు.',
  'bk15.whereHeader': 'బ్యాకప్ ఎక్కడ ఉంచాలి', 'bk15.toDrive': 'Google Driveకి బ్యాకప్', 'bk15.driveOff': 'Google Drive లింక్ కాలేదు',
  'bk15.onlyFolder': 'ఈ ఫోన్‌లోని ఫోల్డర్ మాత్రమే', 'bk15.nowhere': 'బ్యాకప్ ఎక్కడ ఉంచాలో ఎంచుకోండి',
  'bk15.nowhereHint': 'ఈ ఫోన్‌లో ఒక ఫోల్డర్ ఎంచుకోండి, మీ Google Driveని లింక్ చేయండి, లేదా రెండూ.',
  'bk15.pickDrive': 'Google Drive', 'bk15.pickFolder': 'ఈ ఫోన్‌లోని ఫోల్డర్',
  'bk15.unlinkHint': 'అప్పుడు బ్యాకప్‌లు ఈ ఫోన్‌లోని ఫోల్డర్‌లో మాత్రమే సేవ్ అవుతాయి (మీరు ఎంచుకుంటే). Driveలో ఇప్పటికే ఉన్న ఫైళ్లు తొలగించబడవు.',
  'bk15.oldCloud': 'ExiWave క్లౌడ్‌లో పాత బ్యాకప్', 'bk15.oldCloudHint': 'ExiWave ఇకపై కొత్త బ్యాకప్‌లు ఉంచదు. దీన్ని రీస్టోర్ చేసి, తర్వాత తొలగించవచ్చు.',
  'bk15.deleteOld': 'పాత ExiWave క్లౌడ్ బ్యాకప్‌ను తొలగించండి', 'bk15.driveNeedsSetup': 'ఈ వెర్షన్‌లో Google Drive ఇంకా అందుబాటులో లేదు. ఈ ఫోన్‌లోని ఫోల్డర్ వాడండి.',
  'bk15.folderNotWritable': 'ExiWave ఆ ఫోల్డర్‌లో సేవ్ చేయలేదు (“Downloads” కింద ఎంచుకున్న ఫోల్డర్‌లలో రాయడానికి Android అనుమతించదు). “ఫోల్డర్ మార్చు” నొక్కి, ఫోన్ ఇంటర్నల్ స్టోరేజ్‌లో ఒక ఫోల్డర్ (ఉదా. “ExiWave”) ఎంచుకోండి లేదా సృష్టించండి.'
}
const ta: Record<Backup1215Key, string> = {
  'bk15.driveScope': 'உங்கள் Google Drive-இல் காப்புப்பிரதியை வைக்க ExiWave-க்கு அனுமதி கொடுங்கள். மீண்டும் இணை என்பதைத் தட்டி, Google திரையில் “See, create and delete its own configuration data in your Google Drive” என்பதைத் டிக் செய்யுங்கள்.',
  'bk15.driveApiOff': 'ExiWave-க்கான Google Drive காப்புப்பிரதி இன்னும் இயக்கப்படவில்லை. பின்னர் முயற்சிக்கவும் அல்லது இந்த ஃபோனில் உள்ள கோப்புறையைப் பயன்படுத்தவும்.',
  'bk15.intro': 'புதிய ஃபோனில் மீட்டெடுக்க, உங்கள் அரட்டைகளையும் மீடியாவையும் இந்த ஃபோனில் ஒரு கோப்புறைக்கோ உங்கள் சொந்த Google Drive-க்கோ காப்புப்பிரதி எடுக்கவும். காப்புப்பிரதிகள் முதலில் இந்த ஃபோனிலேயே முழுமையாக குறியாக்கப்படுகின்றன — ExiWave-ஓ Google-ஓ படிக்க முடியாது.',
  'bk15.whereHeader': 'காப்புப்பிரதியை எங்கே வைப்பது', 'bk15.toDrive': 'Google Drive-க்கு காப்புப்பிரதி', 'bk15.driveOff': 'Google Drive இணைக்கப்படவில்லை',
  'bk15.onlyFolder': 'இந்த ஃபோனில் உள்ள கோப்புறை மட்டும்', 'bk15.nowhere': 'காப்புப்பிரதியை எங்கே வைப்பது என்று தேர்ந்தெடுங்கள்',
  'bk15.nowhereHint': 'இந்த ஃபோனில் ஒரு கோப்புறையைத் தேர்ந்தெடுங்கள், உங்கள் Google Drive-ஐ இணையுங்கள், அல்லது இரண்டும்.',
  'bk15.pickDrive': 'Google Drive', 'bk15.pickFolder': 'இந்த ஃபோனில் உள்ள கோப்புறை',
  'bk15.unlinkHint': 'பிறகு காப்புப்பிரதிகள் இந்த ஃபோனில் உள்ள கோப்புறையில் மட்டும் சேமிக்கப்படும் (தேர்ந்தெடுத்திருந்தால்). Drive-ல் ஏற்கனவே உள்ள கோப்புகள் நீக்கப்படாது.',
  'bk15.oldCloud': 'ExiWave கிளவுடில் பழைய காப்புப்பிரதி', 'bk15.oldCloudHint': 'ExiWave இனி புதிய காப்புப்பிரதிகளை வைத்திருக்காது. இதை மீட்டெடுத்து, பிறகு நீக்கலாம்.',
  'bk15.deleteOld': 'பழைய ExiWave கிளவுட் காப்புப்பிரதியை நீக்கு', 'bk15.driveNeedsSetup': 'இந்தப் பதிப்பில் Google Drive இன்னும் கிடைக்கவில்லை. இந்த ஃபோனில் உள்ள கோப்புறையைப் பயன்படுத்துங்கள்.',
  'bk15.folderNotWritable': 'ExiWave அந்தக் கோப்புறையில் சேமிக்க முடியாது (“Downloads” கீழ் தேர்ந்தெடுத்த கோப்புறைகளில் எழுத Android அனுமதிக்காது). “கோப்புறையை மாற்று” தட்டி, ஃபோனின் உள் சேமிப்பகத்தில் ஒரு கோப்புறையை (எ.கா. “ExiWave”) தேர்ந்தெடுக்கவும் அல்லது உருவாக்கவும்.'
}
const hi: Record<Backup1215Key, string> = {
  'bk15.driveScope': 'ExiWave को अपनी Google Drive में बैकअप रखने की अनुमति दें। फिर से लिंक करें पर टैप करें और Google स्क्रीन पर “See, create and delete its own configuration data in your Google Drive” पर टिक करें।',
  'bk15.driveApiOff': 'ExiWave के लिए Google Drive बैकअप अभी चालू नहीं है। बाद में फिर कोशिश करें या इस फ़ोन के फ़ोल्डर का उपयोग करें।',
  'bk15.intro': 'नए फ़ोन पर वापस लाने के लिए अपनी चैट और मीडिया का बैकअप इस फ़ोन के किसी फ़ोल्डर में या अपनी Google Drive में लें। बैकअप पहले इसी फ़ोन पर एंड-टू-एंड एन्क्रिप्ट होते हैं — न ExiWave पढ़ सकता है, न Google।',
  'bk15.whereHeader': 'बैकअप कहाँ रखें', 'bk15.toDrive': 'Google Drive पर बैकअप', 'bk15.driveOff': 'Google Drive लिंक नहीं है',
  'bk15.onlyFolder': 'सिर्फ़ इस फ़ोन का फ़ोल्डर', 'bk15.nowhere': 'चुनें कि बैकअप कहाँ रखना है',
  'bk15.nowhereHint': 'इस फ़ोन पर कोई फ़ोल्डर चुनें, अपनी Google Drive लिंक करें, या दोनों।',
  'bk15.pickDrive': 'Google Drive', 'bk15.pickFolder': 'इस फ़ोन का फ़ोल्डर',
  'bk15.unlinkHint': 'तब बैकअप सिर्फ़ इस फ़ोन के फ़ोल्डर में सेव होंगे (अगर आपने चुना है)। Drive में पहले से मौजूद फ़ाइलें नहीं हटेंगी।',
  'bk15.oldCloud': 'ExiWave क्लाउड में पुराना बैकअप', 'bk15.oldCloudHint': 'ExiWave अब नए बैकअप नहीं रखता। आप इसे वापस ला सकते हैं, फिर हटा सकते हैं।',
  'bk15.deleteOld': 'पुराना ExiWave क्लाउड बैकअप हटाएँ', 'bk15.driveNeedsSetup': 'इस वर्ज़न में Google Drive अभी उपलब्ध नहीं है। इस फ़ोन का फ़ोल्डर इस्तेमाल करें।',
  'bk15.folderNotWritable': 'ExiWave उस फ़ोल्डर में सेव नहीं कर सकता (“Downloads” के नीचे चुने गए फ़ोल्डर में Android लिखने नहीं देता)। “फ़ोल्डर बदलें” पर टैप करें और फ़ोन की इंटरनल स्टोरेज में कोई फ़ोल्डर (जैसे “ExiWave”) चुनें या बनाएँ।'
}
export const backup1215Strings: Record<'en' | 'te' | 'ta' | 'hi', Record<Backup1215Key, string>> = { en, te, ta, hi }
export function useBackup1215T(): (k: Backup1215Key) => string {
  const lang = useAppPrefs((s) => s.language)
  return useCallback((k: Backup1215Key) => (backup1215Strings as Record<string, Record<Backup1215Key, string>>)[lang]?.[k] ?? en[k], [lang])
}
export function bk15Now(k: Backup1215Key): string {
  const lang = useAppPrefs.getState().language
  return (backup1215Strings as Record<string, Record<Backup1215Key, string>>)[lang]?.[k] ?? en[k]
}
