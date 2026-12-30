import { useCallback } from 'react'
import { useAppPrefs } from '../../prefs/appPrefs'

/** 11 Dec (owner): what message notifications show, and one notification per chat with a count. */
const en = {
  'n12.show': 'Show in notifications',
  'n12.full': 'Name and message',
  'n12.full.sub': 'Who it’s from and what they wrote',
  'n12.name': 'Name only',
  'n12.name.sub': 'Who it’s from, without the message',
  'n12.none': 'Nothing',
  'n12.none.sub': 'Just “New message” - nothing readable on the lock screen',
  'n12.closedNote': 'Each chat shows one notification with the number of new messages. While ExiWave is closed, the phone may show only the chat’s name and the count until the app opens the messages.',
  'n12.one': 'New message',
  'n12.count': '{n} new messages',
  'n12.titleCount': '{name} ({n} messages)'
}
export type Notif1211Key = keyof typeof en
const te: Record<Notif1211Key, string> = {
  'n12.show': 'నోటిఫికేషన్‌లలో చూపించు',
  'n12.full': 'పేరు మరియు మెసేజ్',
  'n12.full.sub': 'ఎవరి నుంచి, ఏం రాశారో',
  'n12.name': 'పేరు మాత్రమే',
  'n12.name.sub': 'ఎవరి నుంచో మాత్రమే, మెసేజ్ లేకుండా',
  'n12.none': 'ఏమీ వద్దు',
  'n12.none.sub': '“కొత్త మెసేజ్” మాత్రమే - లాక్ స్క్రీన్‌పై చదవగలిగేది ఏమీ ఉండదు',
  'n12.closedNote': 'ప్రతి చాట్‌కు ఒకే నోటిఫికేషన్, కొత్త మెసేజ్‌ల సంఖ్యతో. ExiWave మూసి ఉన్నప్పుడు, యాప్ మెసేజ్‌లను తెరిచే వరకు ఫోన్ చాట్ పేరు, సంఖ్య మాత్రమే చూపించవచ్చు.',
  'n12.one': 'కొత్త మెసేజ్',
  'n12.count': '{n} కొత్త మెసేజ్‌లు',
  'n12.titleCount': '{name} ({n} మెసేజ్‌లు)'
}
const ta: Record<Notif1211Key, string> = {
  'n12.show': 'அறிவிப்புகளில் காட்டு',
  'n12.full': 'பெயர் மற்றும் செய்தி',
  'n12.full.sub': 'யாரிடமிருந்து, என்ன எழுதினார்கள்',
  'n12.name': 'பெயர் மட்டும்',
  'n12.name.sub': 'யாரிடமிருந்து என்பது மட்டும், செய்தி இல்லாமல்',
  'n12.none': 'எதுவும் வேண்டாம்',
  'n12.none.sub': '“புதிய செய்தி” மட்டும் - பூட்டுத் திரையில் படிக்கக்கூடியது எதுவும் இல்லை',
  'n12.closedNote': 'ஒவ்வொரு உரையாடலுக்கும் புதிய செய்திகளின் எண்ணிக்கையுடன் ஒரே அறிவிப்பு. ExiWave மூடியிருக்கும்போது, ஆப் செய்திகளைத் திறக்கும் வரை உரையாடலின் பெயரும் எண்ணிக்கையும் மட்டும் தெரியலாம்.',
  'n12.one': 'புதிய செய்தி',
  'n12.count': '{n} புதிய செய்திகள்',
  'n12.titleCount': '{name} ({n} செய்திகள்)'
}
const hi: Record<Notif1211Key, string> = {
  'n12.show': 'नोटिफ़िकेशन में दिखाएँ',
  'n12.full': 'नाम और मैसेज',
  'n12.full.sub': 'किसने भेजा और क्या लिखा',
  'n12.name': 'सिर्फ़ नाम',
  'n12.name.sub': 'किसने भेजा, मैसेज के बिना',
  'n12.none': 'कुछ नहीं',
  'n12.none.sub': 'सिर्फ़ “नया मैसेज” - लॉक स्क्रीन पर पढ़ने लायक कुछ नहीं',
  'n12.closedNote': 'हर चैट का एक ही नोटिफ़िकेशन, नए मैसेज की गिनती के साथ। ExiWave बंद होने पर, ऐप के मैसेज खोलने तक फ़ोन सिर्फ़ चैट का नाम और गिनती दिखा सकता है।',
  'n12.one': 'नया मैसेज',
  'n12.count': '{n} नए मैसेज',
  'n12.titleCount': '{name} ({n} मैसेज)'
}
export const notif1211Strings: Record<'en' | 'te' | 'ta' | 'hi', Record<Notif1211Key, string>> = { en, te, ta, hi }
export function useNotif1211T(): (k: Notif1211Key) => string {
  const lang = useAppPrefs((s) => s.language)
  return useCallback((k: Notif1211Key) => (notif1211Strings as Record<string, Record<Notif1211Key, string>>)[lang]?.[k] ?? en[k], [lang])
}
export function notif1211Now(k: Notif1211Key): string {
  const lang = useAppPrefs.getState().language
  return (notif1211Strings as Record<string, Record<Notif1211Key, string>>)[lang]?.[k] ?? en[k]
}
