import { useCallback } from 'react'
import { useAppPrefs } from '../../prefs/appPrefs'

/** 30 Dec 2026 (owner, WhatsApp "Channel admin invite" + Transfer ownership). */
const en = {
  'ca30.invite': 'Invite admin',
  'ca30.inviteHint': 'Enter the person’s ExiWave username. They become an admin when they accept the invite (it expires in 7 days).',
  'ca30.send': 'Send invite',
  'ca30.sent': 'Invite sent to {name}. They’ll become an admin when they accept.',
  'ca30.chatLine': 'Accept this invitation to be an admin for my ExiWave channel, {channel}',
  'ca30.cardSub': 'Channel admin invite',
  'ca30.view': 'View invite',
  'ca30.r1': 'Admins can send updates',
  'ca30.r1s': 'Admins can also change the channel’s profile and settings.',
  'ca30.r2': 'You’re visible to other admins',
  'ca30.r2s': 'Admins for this channel can see your name, profile picture and username, but followers can’t. Your phone number isn’t shown.',
  'ca30.r3': 'You’re responsible for this channel',
  'ca30.r3s': 'This channel needs to follow our guidelines and is reviewed against them.',
  'ca30.expires': 'Expires in {n} days',
  'ca30.expires1': 'Expires in 1 day',
  'ca30.accept': 'Accept invite',
  'ca30.decline': 'Decline',
  'ca30.viewChannel': 'View channel',
  'ca30.accepted': 'You’re now an admin of {channel}.',
  'ca30.st.ACCEPTED': 'This invite was accepted.',
  'ca30.st.DECLINED': 'This invite was declined.',
  'ca30.st.REVOKED': 'This invite was cancelled.',
  'ca30.st.EXPIRED': 'This invite has expired.',
  'ca30.waiting': 'Waiting for {name} to accept.',
  'ca30.cancelInvite': 'Cancel invite',
  'ca30.admins': 'Admins',
  'ca30.owner': 'Owner',
  'ca30.admin': 'Admin',
  'ca30.invited': 'Invited',
  'ca30.transfer': 'Transfer ownership',
  'ca30.transferHint': 'Choose an admin to become the owner. You’ll stay on as an admin.',
  'ca30.transferNone': 'Only an admin can become the owner. Invite an admin first, and once they accept you can transfer ownership to them.',
  'ca30.transferQ': 'Make {name} the owner of {channel}?',
  'ca30.transferQs': 'They’ll be able to remove admins, transfer ownership and delete the channel. You’ll stay on as an admin.',
  'ca30.transferGo': 'Transfer',
  'ca30.transferred': '{name} is now the owner.',
  'ca30.cancel': 'Cancel',
  'ca30.remove': 'Remove admin',
  'ca30.removeQ': 'Remove {name} as an admin?'
}
export type Ca30Key = keyof typeof en
const te: Partial<Record<Ca30Key, string>> = {
  'ca30.invite': 'అడ్మిన్‌ను ఆహ్వానించండి', 'ca30.send': 'ఆహ్వానం పంపండి', 'ca30.cardSub': 'ఛానెల్ అడ్మిన్ ఆహ్వానం', 'ca30.view': 'ఆహ్వానం చూడండి',
  'ca30.accept': 'ఆహ్వానాన్ని అంగీకరించండి', 'ca30.decline': 'తిరస్కరించండి', 'ca30.viewChannel': 'ఛానెల్ చూడండి', 'ca30.expires': '{n} రోజుల్లో ముగుస్తుంది',
  'ca30.admins': 'అడ్మిన్‌లు', 'ca30.owner': 'యజమాని', 'ca30.admin': 'అడ్మిన్', 'ca30.invited': 'ఆహ్వానించారు', 'ca30.transfer': 'యాజమాన్యాన్ని బదిలీ చేయండి',
  'ca30.transferGo': 'బదిలీ చేయండి', 'ca30.cancel': 'రద్దు', 'ca30.cancelInvite': 'ఆహ్వానం రద్దు చేయండి'
}
const ta: Partial<Record<Ca30Key, string>> = {
  'ca30.invite': 'நிர்வாகியை அழைக்கவும்', 'ca30.send': 'அழைப்பை அனுப்பு', 'ca30.cardSub': 'சேனல் நிர்வாகி அழைப்பு', 'ca30.view': 'அழைப்பைப் பார்',
  'ca30.accept': 'அழைப்பை ஏற்கவும்', 'ca30.decline': 'நிராகரி', 'ca30.viewChannel': 'சேனலைப் பார்', 'ca30.expires': '{n} நாட்களில் காலாவதியாகும்',
  'ca30.admins': 'நிர்வாகிகள்', 'ca30.owner': 'உரிமையாளர்', 'ca30.admin': 'நிர்வாகி', 'ca30.invited': 'அழைக்கப்பட்டது', 'ca30.transfer': 'உரிமையை மாற்று',
  'ca30.transferGo': 'மாற்று', 'ca30.cancel': 'ரத்து', 'ca30.cancelInvite': 'அழைப்பை ரத்து செய்'
}
const hi: Partial<Record<Ca30Key, string>> = {
  'ca30.invite': 'एडमिन को आमंत्रित करें', 'ca30.send': 'आमंत्रण भेजें', 'ca30.cardSub': 'चैनल एडमिन आमंत्रण', 'ca30.view': 'आमंत्रण देखें',
  'ca30.accept': 'आमंत्रण स्वीकार करें', 'ca30.decline': 'अस्वीकार करें', 'ca30.viewChannel': 'चैनल देखें', 'ca30.expires': '{n} दिनों में समाप्त',
  'ca30.admins': 'एडमिन', 'ca30.owner': 'मालिक', 'ca30.admin': 'एडमिन', 'ca30.invited': 'आमंत्रित', 'ca30.transfer': 'स्वामित्व ट्रांसफ़र करें',
  'ca30.transferGo': 'ट्रांसफ़र करें', 'ca30.cancel': 'रद्द करें', 'ca30.cancelInvite': 'आमंत्रण रद्द करें'
}
export const ca30Strings: Record<'en' | 'te' | 'ta' | 'hi', Partial<Record<Ca30Key, string>>> = { en, te, ta, hi }

export function useCa30T(): (k: Ca30Key, vars?: Record<string, string | number>) => string {
  const lang = useAppPrefs((s) => s.language)
  return useCallback((k: Ca30Key, vars?: Record<string, string | number>) => {
    const table = ca30Strings[(lang as 'en' | 'te' | 'ta' | 'hi')] ?? en
    let s = table[k] ?? en[k]
    if (vars) for (const [n, v] of Object.entries(vars)) s = s.split(`{${n}}`).join(String(v))
    return s
  }, [lang])
}
