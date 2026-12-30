import { Alert } from 'react-native'
import { ForwardRefused } from '../chat/forwardTrace'
import { guardNow } from '../../core/i18n/extra/guard1204'
import { assessLink } from './linkGuardian'
import { checkLinks, clientPolicy, cachedPolicy, lookupForward, type LinkWarning } from './sipClient'
import { extractLinks, scamSignals } from './sipModel'
import { forwardConcerns, type ForwardFacts } from './forwardGuardModel'

export { forwardConcerns, type ForwardConcern, type ForwardFacts } from './forwardGuardModel'

/**
 * Before forwarding (EXI-SIP, 4 Dec pm): "Check before you forward" when what is being forwarded has spread a
 * lot on ExiWave, carries a link that looks unsafe, or has common scam wording. Never blocks on its own — the
 * person decides; the server's own limits still apply. Everything is judged on this phone; the server sees only
 * the keyed fingerprint it already gets for forwards and hashes of listed links.
 */
const WAIT_MS = 3000

function within<T>(p: Promise<T>, fallback: T): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  return Promise.race([p.catch(() => fallback), new Promise<T>((r) => { timer = setTimeout(() => r(fallback), WAIT_MS) })])
    .finally(() => { if (timer) clearTimeout(timer) })
}

/** Gather the facts for the messages about to be forwarded (texts and captions). */
export async function forwardFacts(texts: (string | null | undefined)[]): Promise<ForwardFacts> {
  const list = texts.filter((x): x is string => !!x && !!x.trim()).slice(0, 10)
  const policy = await within(clientPolicy(), cachedPolicy())
  const circulation = await Promise.all(list.map((x) => within(lookupForward(x).then((c) => c?.risk ?? null), null)))
  const links: ForwardFacts['links'] = []
  if (policy.urlCheck) {
    for (const x of list) {
      const listed = await within(checkLinks(x), [] as LinkWarning[])
      for (const link of extractLinks(x)) {
        const a = assessLink(link, listed.filter((v) => v.link === link))
        if (a) links.push({ risk: a.risk, domain: a.domain })
      }
    }
  }
  const scamWording = policy.scamPhraseWarning && list.some((x) => scamSignals(x).length > 0)
  return { circulation, links, scamWording }
}

/** Resolves true to go ahead. Shows nothing when there's nothing to say. */
export async function confirmForward(texts: (string | null | undefined)[]): Promise<boolean> {
  const concerns = forwardConcerns(await forwardFacts(texts))
  if (!concerns.length) return true
  const lines = concerns.map((c) => c.kind === 'SPREAD' ? guardNow('fw.spread') : c.kind === 'LINK' ? guardNow('fw.link', { host: c.host }) : guardNow('fw.scam'))
  return new Promise((resolve) => {
    Alert.alert(guardNow('fw.title'), lines.map((l) => '• ' + l).join('\n') + '\n\n' + guardNow('fw.ask'), [
      { text: guardNow('fw.cancel'), style: 'cancel', onPress: () => resolve(false) },
      { text: guardNow('fw.send'), onPress: () => resolve(true) },
    ], { cancelable: true, onDismiss: () => resolve(false) })
  })
}

/** The server refused a forward on purpose: say why in the person's language (null = not a refusal). */
export function forwardRefusalText(e: unknown): string | null {
  if (!(e instanceof ForwardRefused)) return null
  if (e.status === 403) return guardNow('fw.paused')
  if (e.status === 429) return guardNow('fw.limit')
  return null
}
