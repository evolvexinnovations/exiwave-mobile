import { queryClient } from '../../core/query'
import { circlesApi } from '../../modules/circles'
import type { CircleView, GroupView } from '../../modules/types'
import { useMessageStore } from '../chat/messageStore'
import { useChatPrefs } from '../chat/chatPrefs'
import { useChatExtras } from '../chat/chatExtras'
import { communityOfGroup } from './groupModel'
import { forgetMembershipLines } from './membershipEvents'

/**
 * A community's chat in the chat list is its announcement group. The server refuses "leave group" for it
 * (GroupService.leave → "Leave the community to stop getting its announcements…"): the member has to leave
 * the COMMUNITY (POST /circles/{id}/leave), which also takes them out of the announcement group.
 */
export async function findCommunityForGroup(groupId: string): Promise<CircleView | null> {
  const cached = communityOfGroup(queryClient.getQueryData<CircleView[]>(['circles']), groupId)
  if (cached) return cached
  try {
    const mine = (await circlesApi.mine('ACTIVE', 0, 100)).items
    queryClient.setQueryData(['circles'], mine)
    return communityOfGroup(mine, groupId)
  } catch {
    return null
  }
}

/** Drop a group chat from this phone: messages, pin/mute/favourite/archive, membership lines, cached group. */
export async function forgetGroupChat(groupId: string): Promise<void> {
  const key = `group:${groupId}`
  await useMessageStore.getState().clearConversation(key)
  useChatPrefs.getState().forget(key)
  useChatExtras.getState().forget(key)
  forgetMembershipLines(groupId)
  queryClient.setQueryData<GroupView[]>(['groups'], (old) => old?.filter((g) => g.id !== groupId))
  queryClient.removeQueries({ queryKey: ['group', groupId] })
}

/** Leave a community and remove its chat(s) from the chat list. */
export async function leaveCommunity(circle: Pick<CircleView, 'id' | 'announcementGroupId'>): Promise<void> {
  await circlesApi.leave(circle.id)
  if (circle.announcementGroupId) await forgetGroupChat(circle.announcementGroupId)
  queryClient.setQueryData<CircleView[]>(['circles'], (old) => old?.filter((c) => c.id !== circle.id))
  queryClient.removeQueries({ queryKey: ['circle', circle.id] })
  void queryClient.invalidateQueries({ queryKey: ['circles'] })
  void queryClient.invalidateQueries({ queryKey: ['groups'] })
}
