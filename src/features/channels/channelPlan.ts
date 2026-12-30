// 23 Dec (owner mockup screens 5–6): paid channel verification in the app. Pure helpers + words (en/te/ta/hi).
import { useCallback } from 'react'
import { useAppPrefs } from '../../core/prefs/appPrefs'
import type { ChannelPlanId, ChannelPlanOverview } from '../../modules/round5'

/**
 * Payment runs on ExiWave Web (Razorpay Checkout), not inside the app: Google Play requires Play Billing for digital
 * goods bought in an app, so the app opens the web page for this one step.
 */
export const WEB_BASE = 'https://web.exiwave.org'
export const payUrl = (channelId: string, plan: ChannelPlanId) => `${WEB_BASE}/#/channel/${channelId}/pay-${plan === 'YEARLY' ? 'yearly' : 'monthly'}`

export const rupees = (paise: number) => `₹${(paise / 100).toLocaleString('en-IN', { maximumFractionDigits: paise % 100 ? 2 : 0 })}`

export type Req = { ok: boolean; key: 'profile' | 'followers' | 'violations'; missing: ('name' | 'description' | 'logo' | 'banner')[] }
export function requirements(e: ChannelPlanOverview['eligibility']): Req[] {
  const missing = ([['name', e.hasName], ['description', e.hasDescription], ['logo', e.hasLogo], ['banner', e.hasBanner]] as const).filter(([, has]) => !has).map(([k]) => k)
  // 30 Dec (owner, testing): a complete profile isn't required right now - the server says so (older servers don't, so it shows).
  return [
    ...(e.profileRequired === false ? [] : [{ ok: missing.length === 0, key: 'profile' as const, missing }]),
    { ok: e.followers >= e.minFollowers, key: 'followers', missing: [] },
    { ok: e.noRecentViolations, key: 'violations', missing: [] },
  ]
}

/** What the Get Verified screen offers: the plan button, or why not. */
export type PlanAction = 'choose' | 'renew' | 'pending' | 'notOwner' | 'notEligible' | 'unavailable' | 'none'
export function planAction(o: ChannelPlanOverview): PlanAction {
  if (!o.isOwner) return 'notOwner'
  if (o.latest?.status === 'PENDING') return 'pending'
  if (!o.paymentsEnabled) return 'unavailable'
  if (o.verified) return o.canRenew ? 'renew' : 'none'
  return o.eligibility.eligible ? 'choose' : 'notEligible'
}

const en = {
  'cp.title': 'Channel Verification', 'cp.get': 'Get Verified', 'cp.verified': 'Verified',
  'cp.intro': 'Build trust, improve credibility and show authenticity for your channel.',
  'cp.until': 'Your badge is active until {date}.',
  'cp.benefits': 'Verification Benefits', 'cp.b1': 'Official verification badge', 'cp.b2': 'Higher trust and visibility', 'cp.b3': 'Improve brand credibility', 'cp.b4': 'Priority support',
  'cp.elig': 'Eligibility Requirements', 'cp.profile': 'Complete channel profile', 'cp.profileHint': '(name, description, logo, banner)', 'cp.add': 'Add: {list}',
  'cp.followers': 'Maintain active followers (min. {min})', 'cp.have': 'You have {n}', 'cp.violations': 'No policy violations in last 90 days',
  'cp.choose': 'Choose a Plan & Apply', 'cp.renew': 'Renew Plan', 'cp.pending': 'Your request is with ExiWave reviewers. We\'ll notify you when it\'s decided.',
  'cp.notOwner': 'Only the channel owner can apply for verification.', 'cp.notEligible': 'Meet all the requirements above to apply.',
  'cp.unavailable': 'Paid verification isn\'t available yet. Please try again later.', 'cp.rejected': 'Last request was not approved: {note}',
  'cp.free': 'Apply without a plan (standard review)',
  'cp.select': 'Select Verification Plan', 'cp.monthly': 'Monthly', 'cp.yearly': 'Yearly', 'cp.perMonth': '{p} / month', 'cp.perYear': '{p} / year', 'cp.save': 'Save {n}%',
  'cp.includes': 'Plan Includes', 'cp.i1': 'Verification badge', 'cp.i2': 'Priority review & approval', 'cp.i3': 'Ongoing verification support', 'cp.i4': 'Increased channel credibility',
  'cp.pay': 'Proceed to Pay', 'cp.secure': 'Secure Payment',
  'cp.payWeb': 'Payment opens on ExiWave Web (web.exiwave.org). Sign in there with this account, pay, then come back — your status updates here.',
  'cp.refund': 'If the request is not approved, the payment is refunded.',
  'cp.paidTag': 'Paid · {plan} — priority review. If rejected, the payment is marked for refund.',
  'cp.openFailed': 'Couldn\'t open the browser. Open web.exiwave.org on any device to pay.',
} as const
export type CpKey = keyof typeof en
const te: Partial<Record<CpKey, string>> = {
  'cp.title': 'ఛానల్ ధృవీకరణ', 'cp.get': 'ధృవీకరణ పొందండి', 'cp.verified': 'ధృవీకరించబడింది', 'cp.intro': 'మీ ఛానల్‌పై నమ్మకం, విశ్వసనీయత పెంచండి.',
  'cp.benefits': 'ధృవీకరణ ప్రయోజనాలు', 'cp.elig': 'అర్హత నియమాలు', 'cp.choose': 'ప్లాన్ ఎంచుకుని దరఖాస్తు చేయండి', 'cp.select': 'ధృవీకరణ ప్లాన్ ఎంచుకోండి',
  'cp.monthly': 'నెలవారీ', 'cp.yearly': 'సంవత్సరం', 'cp.includes': 'ప్లాన్‌లో ఉన్నవి', 'cp.pay': 'చెల్లింపుకు కొనసాగండి', 'cp.secure': 'సురక్షిత చెల్లింపు', 'cp.renew': 'ప్లాన్ పునరుద్ధరించండి',
}
const ta: Partial<Record<CpKey, string>> = {
  'cp.title': 'சேனல் சரிபார்ப்பு', 'cp.get': 'சரிபார்ப்பு பெறுங்கள்', 'cp.verified': 'சரிபார்க்கப்பட்டது', 'cp.intro': 'உங்கள் சேனலின் நம்பிக்கையையும் நம்பகத்தன்மையையும் உயர்த்துங்கள்.',
  'cp.benefits': 'சரிபார்ப்பு நன்மைகள்', 'cp.elig': 'தகுதி நிபந்தனைகள்', 'cp.choose': 'திட்டத்தைத் தேர்ந்து விண்ணப்பிக்கவும்', 'cp.select': 'சரிபார்ப்பு திட்டத்தைத் தேர்ந்தெடுக்கவும்',
  'cp.monthly': 'மாதாந்திரம்', 'cp.yearly': 'ஆண்டு', 'cp.includes': 'திட்டத்தில் அடங்கியவை', 'cp.pay': 'பணம் செலுத்தத் தொடரவும்', 'cp.secure': 'பாதுகாப்பான கட்டணம்', 'cp.renew': 'திட்டத்தைப் புதுப்பிக்கவும்',
}
const hi: Partial<Record<CpKey, string>> = {
  'cp.title': 'चैनल सत्यापन', 'cp.get': 'सत्यापित हों', 'cp.verified': 'सत्यापित', 'cp.intro': 'अपने चैनल पर भरोसा और विश्वसनीयता बढ़ाएँ।',
  'cp.benefits': 'सत्यापन के लाभ', 'cp.elig': 'पात्रता शर्तें', 'cp.choose': 'प्लान चुनें और आवेदन करें', 'cp.select': 'सत्यापन प्लान चुनें',
  'cp.monthly': 'मासिक', 'cp.yearly': 'वार्षिक', 'cp.includes': 'प्लान में शामिल', 'cp.pay': 'भुगतान के लिए आगे बढ़ें', 'cp.secure': 'सुरक्षित भुगतान', 'cp.renew': 'प्लान नवीनीकृत करें',
}
const TABLES: Record<string, Partial<Record<CpKey, string>>> = { en, te, ta, hi }
export function cpTranslate(lang: string | null | undefined, k: CpKey, vars?: Record<string, string | number>): string {
  let s = TABLES[lang ?? 'en']?.[k] ?? en[k]
  for (const [n, v] of Object.entries(vars ?? {})) s = s.split(`{${n}}`).join(String(v))
  return s
}
export function useCpT(): (k: CpKey, vars?: Record<string, string | number>) => string {
  const lang = useAppPrefs((s) => s.language)
  return useCallback((k: CpKey, vars?: Record<string, string | number>) => cpTranslate(lang, k, vars), [lang])
}
