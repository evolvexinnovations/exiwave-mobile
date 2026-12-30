import { riskAtLeast } from './sipModel'

/** Pure part of the pre-forward check (forwardGuard.ts), testable without React Native. */
export type ForwardConcern = { kind: 'SPREAD' } | { kind: 'LINK'; host: string } | { kind: 'SCAM' }

export type ForwardFacts = {
  /** Server's circulation risk per text (null = unknown / not asked). */
  circulation: (string | null)[]
  /** Link verdicts per link (assessed on the phone with the server list). */
  links: { risk: string; domain: string }[]
  scamWording: boolean
}

/** Pure: which concerns to show, at most one of each kind, strongest first. */
export function forwardConcerns(f: ForwardFacts): ForwardConcern[] {
  const out: ForwardConcern[] = []
  if (f.circulation.some((r) => riskAtLeast(r, 'MEDIUM'))) out.push({ kind: 'SPREAD' })
  const bad = f.links.find((l) => riskAtLeast(l.risk, 'HIGH'))
  if (bad) out.push({ kind: 'LINK', host: bad.domain })
  if (f.scamWording) out.push({ kind: 'SCAM' })
  return out
}
