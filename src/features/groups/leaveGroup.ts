import { Platform, ToastAndroid } from 'react-native'
import { groupsApi } from '../../modules/groups'
import { ApiError } from '../../shared/errors'
import { queryClient } from '../../core/query'
import { forgetGroupChat } from './communityLeave'
import { leaveOutcome } from './leaveModel'
import { leaveNow } from '../../core/i18n/extra/leave1130'

/**
 * The ONE "leave group" (TC-97, 30 Nov) for Group info, the chat's ⋮ menu and the chat list's actions.
 *
 * - One request per group at a time: repeated taps share the same request (no duplicate leaves).
 * - "Not found" from the server means we are not a member any more — usually an earlier try that got
 *   through while its answer was lost to a bad connection — so it counts as left, not as an error.
 * - Any other failure (offline, server) leaves everything as it was and is reported to the caller.
 * - After leaving: the chat is removed from this phone's chat list (messages, pin/mute, membership lines,
 *   cached group), the group list refreshes, and a short "You left the group" confirmation shows.
 *   The group itself stays for everyone else (the server hands ownership on if the owner leaves).
 */
const inFlight = new Map<string, Promise<void>>()

export function leaveGroup(groupId: string): Promise<void> {
  const running = inFlight.get(groupId)
  if (running) return running
  const p = (async () => {
    try {
      await groupsApi.leave(groupId)
    } catch (e) {
      if (leaveOutcome(e instanceof ApiError ? e.kind : null) !== 'alreadyLeft') throw e
    }
    await forgetGroupChat(groupId)
    void queryClient.invalidateQueries({ queryKey: ['groups'] })
    if (Platform.OS === 'android') { try { ToastAndroid.show(leaveNow('leave.done'), ToastAndroid.SHORT) } catch { /* no toast */ } }
  })().finally(() => { inFlight.delete(groupId) })
  inFlight.set(groupId, p)
  return p
}

/** True while a leave for this group is on its way (to disable the button). */
export function isLeaving(groupId: string): boolean {
  return inFlight.has(groupId)
}
