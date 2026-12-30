import { AppState } from 'react-native'
import { scheduledApi } from '../../modules/scheduled'
import { isNetworkFailure } from '../../shared/errors'
import { useMessageStore } from './messageStore'
import { useScheduledStore } from './scheduledStore'
import { reconcilePlan, type LocalScheduled } from './scheduledModel'

/**
 * 3 Dec: keep this phone's scheduled messages in step with the server. Runs when the app comes to the
 * foreground, when a chat with scheduled messages is open (every 30 s), and after the user acts on one.
 * Only does a request when this phone has something scheduled.
 */
let running: Promise<void> | null = null
let lastRun = 0

export function reconcileScheduled(force = false): Promise<void> {
  if (running) return running
  if (!useScheduledStore.getState().items.length) return Promise.resolve()
  if (!force && Date.now() - lastRun < 10_000) return Promise.resolve()
  running = (async () => {
    try {
      lastRun = Date.now()
      const server = await scheduledApi.list()
      const store = useScheduledStore.getState()
      for (const a of reconcilePlan(store.items, server, Date.now())) {
        if (a.op === 'insertSent') { useMessageStore.getState().placeScheduledSent(a.local, a.envelopeId); store.remove(a.local.id) }
        else if (a.op === 'drop') store.remove(a.local.id)
        else if (a.op === 'update') store.patch(a.local.id, a.patch)
        else if (a.op === 'sendFromPhone') await sendFromPhone(a.local).catch(() => { /* noted on the entry */ })
      }
    } catch { /* offline or signed out: next foreground tries again */ } finally { running = null }
  })()
  return running
}

/** Needs-phone (recipient's devices changed) or the person tapped "Send now" on a failed one. */
export async function sendFromPhone(local: LocalScheduled): Promise<void> {
  const store = useScheduledStore.getState()
  try {
    const envelopeId = await useMessageStore.getState().sendScheduledNow(local)
    await scheduledApi.sentByPhone(local.id, envelopeId).catch(() => { /* the chat already has it; the server entry ages out */ })
    store.remove(local.id)
  } catch (e) {
    // No connection: try again on the next run. Refused (blocked, removed from the group…): stop and show it.
    if (!isNetworkFailure(e)) store.patch(local.id, { phoneTried: true, status: 'FAILED', reason: e instanceof Error ? e.message : null })
    throw e
  }
}

let started = false
/** Call once (root layout): reconcile whenever the app comes back to the foreground. */
export function startScheduledSync(): void {
  if (started) return
  started = true
  void reconcileScheduled(true)
  AppState.addEventListener('change', (st) => { if (st === 'active') void reconcileScheduled(true) })
}
