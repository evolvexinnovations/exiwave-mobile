import { websiteOk, normalizeWebsite } from '../communities/communityModel'
import type { ChannelVerificationCategory } from '../../modules/round5'

/** 3 Dec: the channel verification form. Same rules the server applies (ChannelAdminService.apply). */
export type VerifyForm = { orgName: string; category: ChannelVerificationCategory | null; website: string; officialEmail: string; note: string }
export type VerifyProblem = 'needOrg' | 'needCategory' | 'needContact' | 'badEmail' | 'badWebsite'

/** Same as the server: up to 64 characters before @, a dot in the domain, an ending of 2+. */
const EMAIL = /^[^@\s]{1,64}@[^@\s]+\.[^@\s]{2,}$/

export function verifyProblems(f: VerifyForm): VerifyProblem[] {
  const out: VerifyProblem[] = []
  if (!f.orgName.trim() || f.orgName.trim().length > 120) out.push('needOrg')
  if (!f.category) out.push('needCategory')
  const web = f.website.trim()
  const mail = f.officialEmail.trim()
  if (!web && !mail) out.push('needContact')
  if (mail && (!EMAIL.test(mail) || mail.length > 200)) out.push('badEmail')
  if (web && (!websiteOk(web) || web.length > 200)) out.push('badWebsite')
  return out
}

/** The request body: website gets https:// when the owner typed a bare domain; blanks are left out. */
export function verifyBody(f: VerifyForm) {
  const web = f.website.trim()
  return {
    orgName: f.orgName.trim(),
    category: f.category!,
    website: web ? normalizeWebsite(web) : undefined,
    officialEmail: f.officialEmail.trim().toLowerCase() || undefined,
    note: f.note.trim() || undefined
  }
}

/** What the owner sees about the latest request. */
export function verifyStatus(v: { verified: boolean; verifiedOrgName: string | null; latest: { status: string; reviewNote: string | null } | null } | undefined):
  { kind: 'verified'; org: string } | { kind: 'pending' } | { kind: 'rejected'; note: string } | { kind: 'cancelled' } | { kind: 'none' } {
  if (!v) return { kind: 'none' }
  if (v.verified) return { kind: 'verified', org: v.verifiedOrgName ?? '' }
  switch (v.latest?.status) {
    case 'PENDING': return { kind: 'pending' }
    case 'REJECTED': return { kind: 'rejected', note: v.latest.reviewNote ?? '' }
    case 'CANCELLED': return { kind: 'cancelled' }
    default: return { kind: 'none' }
  }
}
