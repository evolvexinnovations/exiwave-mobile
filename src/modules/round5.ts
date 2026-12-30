import { apiGet, apiPost, apiPatch, apiPut, apiDelete, http } from '../core/http/client'
import type { LiveKitAccess } from './types'

// ---------- Channels ----------
export type ChannelRole = 'OWNER' | 'ADMIN' | null
export type Channel = { id: string; name: string; description: string; verified: boolean; followers: number; myRole: ChannelRole; following: boolean; muted: boolean; lastPostAt: string | null; createdAt: string; /** Set when the owner deleted it; only owner/admins still see it (2 Dec). */ closedAt?: string | null; /** 3 Dec: whose verified badge it is. */ verifiedOrgName?: string | null;
  /** 23 Dec: category, who can find / follow, invite code (owner/admins only), photo. */
  category?: ChannelCategory; discoverable?: ChannelFind; followPolicy?: ChannelFollow; inviteCode?: string | null; avatarUpdatedAt?: string | null; /** 23 Dec (V108) */ bannerUpdatedAt?: string | null }
export type ChannelCategory = 'TECH' | 'NEWS' | 'SPORTS' | 'MOVIES' | 'MUSIC' | 'COMEDY' | 'BUSINESS' | 'EDUCATION' | 'LIFESTYLE' | 'OTHER'
export type ChannelFind = 'EVERYONE' | 'CONTACTS' | 'NOBODY'
export type ChannelFollow = 'EVERYONE' | 'CONTACTS' | 'INVITE'
/** 23 Dec (tester rows 36–43): a channel's Status. viewCount only for its admins. */
export type ChannelStatus = { id: string; channelId: string; kind: 'image' | 'video' | 'text'; text: string | null; bg: string | null; mediaTransferId: string | null; mimeType: string | null
  width: number | null; height: number | null; durationMs: number | null; createdAt: string; expiresAt: string; viewCount?: number | null; viewed: boolean }
export type ChannelStatusViewer = { userId: string; displayName: string; avatarUpdatedAt: string | null; viewedAt: string }
export type ChannelStatusFeed = { channelId: string; name: string; verified: boolean; avatarUpdatedAt: string | null; count: number; unseen: number; latestAt: string }
export type ChannelShared = { media: { postId: string; mediaUrl: string | null; mediaType: string | null; createdAt: string }[]; links: { postId: string; url: string; text: string; createdAt: string }[]; files: number }
export type BlockedChannel = { id: string; name: string; category: ChannelCategory; verified: boolean; blockedAt: string }
/** 30 Dec (owner): a channel admin invite (names only, never phone numbers). */
export type ChannelAdminInvite = { id: string; channelId: string; channelName: string; channelAvatarUpdatedAt: string | null; followers: number
  inviterId: string; inviterName: string; inviteeId: string; inviteeName: string; status: 'PENDING' | 'ACCEPTED' | 'DECLINED' | 'REVOKED' | 'EXPIRED'
  createdAt: string; expiresAt: string }
export type ChannelAdminEntry = { userId: string; displayName: string; role: 'OWNER' | 'ADMIN' | string }
/** 3 Dec: channel followers (admins only; names, never phone numbers) and verification. */
export type ChannelFollower = { userId: string; displayName: string; avatarUpdatedAt: string | null; followedAt: string; role: 'OWNER' | 'ADMIN' | null }
export type ChannelFollowerPage = { items: ChannelFollower[]; page: number; size: number; totalItems: number; totalPages: number; hasNext: boolean }
export type ChannelVerificationCategory = 'GOVERNMENT' | 'BUSINESS' | 'EDUCATION' | 'MEDIA' | 'PUBLIC_FIGURE' | 'ORGANIZATION' | 'OTHER'
export const CHANNEL_VERIFICATION_CATEGORIES: ChannelVerificationCategory[] = ['GOVERNMENT', 'BUSINESS', 'EDUCATION', 'MEDIA', 'PUBLIC_FIGURE', 'ORGANIZATION', 'OTHER']
export type ChannelVerificationRequest = { id: string; channelId: string; channelName: string; followers: number; orgName: string; category: ChannelVerificationCategory;
  website: string | null; officialEmail: string | null; note: string | null; status: 'PENDING' | 'APPROVED' | 'REJECTED' | 'CANCELLED'; reviewNote: string | null;
  requestedByName: string; createdAt: string; decidedAt: string | null; /** 23 Dec: set for a paid (priority) request. */ plan?: 'MONTHLY' | 'YEARLY' | null }
/** 23 Dec: paid channel verification (Monthly / Yearly). Payment itself runs on ExiWave Web (see features/channels/channelPlan). */
export type ChannelPlanId = 'MONTHLY' | 'YEARLY'
export type ChannelPlanOverview = { channelId: string; channelName: string; verified: boolean; plan: ChannelPlanId | null; verifiedUntil: string | null
  plans: { id: ChannelPlanId; amountPaise: number; currency: string; period: string; savePercent: number | null }[]
  eligibility: { followers: number; minFollowers: number; hasName: boolean; hasDescription: boolean; hasLogo: boolean; hasBanner: boolean; noRecentViolations: boolean; eligible: boolean; profileRequired?: boolean }
  latest: { requestId: string; plan: ChannelPlanId | null; status: string; paidAt: string | null; reviewNote: string | null } | null
  paymentsEnabled: boolean; isOwner: boolean; canRenew: boolean }
export type ChannelVerification = { verified: boolean; verifiedOrgName: string | null; verifiedAt: string | null; latest: ChannelVerificationRequest | null }
export type ChannelVerificationPage = { items: ChannelVerificationRequest[]; page: number; size: number; totalItems: number; totalPages: number; hasNext: boolean }
export type ChannelPost = { id: string; channelId: string; text: string; linkUrl: string | null; hasImage: boolean; reactions: Record<string, number>; myReaction: string | null; createdAt: string; editedAt: string | null; mediaUrl?: string; mediaType?: 'image' | 'video' }
export type ChannelPage = { items: Channel[]; page: number; size: number; totalItems: number; totalPages: number; hasNext: boolean }

/** WhatsApp-style Channels: one-way broadcasts. Public by design, so not end-to-end encrypted. */
export const channelsApi = {
  create: (name: string, description: string, extra?: { category?: ChannelCategory; discoverable?: ChannelFind; followPolicy?: ChannelFollow }) => apiPost<Channel>('/channels', { name, description, ...(extra ?? {}) }),
  directory: (q: string, page = 0, categories?: readonly string[]) => apiGet<ChannelPage>(`/channels/directory?q=${encodeURIComponent(q)}&page=${page}&size=30${categories?.length ? `&categories=${categories.join(',')}` : ''}`),
  /** 23 Dec (Channels settings). */
  setPrivacy: (id: string, body: { category?: ChannelCategory; discoverable?: ChannelFind; followPolicy?: ChannelFollow }) => apiPatch<Channel>(`/channels/${id}/privacy`, body),
  newInviteCode: (id: string) => apiPost<Channel>(`/channels/${id}/invite-code`),
  blocked: () => apiGet<BlockedChannel[]>('/channels/blocked'),
  /** 23 Dec (V108): banner, media / links, channel Status. */
  setBanner: async (id: string, bytes: Uint8Array, mime: string): Promise<void> => {
    await http.put(`/channels/${id}/banner`, bytes, { headers: { 'Content-Type': mime }, transformRequest: [(d) => d] })
  },
  bannerImage: async (id: string): Promise<{ data: ArrayBuffer; mime: string }> => {
    const res = await http.get<ArrayBuffer>(`/channels/${id}/banner`, { responseType: 'arraybuffer' })
    return { data: res.data, mime: (res.headers?.['content-type'] as string) || 'image/jpeg' }
  },
  shared: (id: string) => apiGet<ChannelShared>(`/channels/${id}/shared`),
  statusFeed: () => apiGet<ChannelStatusFeed[]>('/channels/status-feed'),
  statuses: (id: string) => apiGet<ChannelStatus[]>(`/channels/${id}/status`),
  postStatus: (id: string, body: { kind: 'image' | 'video' | 'text'; text?: string; bg?: string; mediaTransferId?: string; mimeType?: string; width?: number; height?: number; durationMs?: number; hours?: number }) =>
    apiPost<ChannelStatus>(`/channels/${id}/status`, body),
  viewStatus: (id: string, statusId: string) => apiPost<void>(`/channels/${id}/status/${statusId}/view`),
  statusViewers: (id: string, statusId: string) => apiGet<{ total: number; viewers: ChannelStatusViewer[] }>(`/channels/${id}/status/${statusId}/viewers`),
  deleteStatus: (id: string, statusId: string) => apiDelete<void>(`/channels/${id}/status/${statusId}`),
  /** 23 Dec (tester row 21): channel info (creator's name, admins). */
  info: (id: string) => apiGet<{ channel: Channel; ownerId: string; ownerName: string; admins: number }>(`/channels/${id}/info`),
  block: (id: string) => apiPost<void>(`/channels/${id}/block`),
  unblock: (id: string) => apiDelete<void>(`/channels/${id}/block`),
  setAvatar: async (id: string, bytes: Uint8Array, mime: string): Promise<void> => {
    await http.put(`/channels/${id}/avatar`, bytes, { headers: { 'Content-Type': mime }, transformRequest: [(d) => d] })
  },
  avatarImage: async (id: string): Promise<{ data: ArrayBuffer; mime: string }> => {
    const res = await http.get<ArrayBuffer>(`/channels/${id}/avatar`, { responseType: 'arraybuffer' })
    return { data: res.data, mime: (res.headers?.['content-type'] as string) || 'image/jpeg' }
  },
  mine: () => apiGet<Channel[]>('/channels/mine'),
  get: (id: string) => apiGet<Channel>(`/channels/${id}`),
  update: (id: string, body: { name?: string; description?: string }) => apiPatch<Channel>(`/channels/${id}`, body),
  remove: (id: string) => apiDelete<void>(`/channels/${id}`),
  /** Owner/admin: reopen a deleted channel (public again). */
  reopen: (id: string) => apiPost<Channel>(`/channels/${id}/reopen`),
  follow: (id: string, code?: string) => apiPost<Channel>(`/channels/${id}/follow${code ? `?code=${encodeURIComponent(code)}` : ''}`),
  unfollow: (id: string) => apiDelete<void>(`/channels/${id}/follow`),
  setMuted: (id: string, muted: boolean) => apiPatch<Channel>(`/channels/${id}/follow`, { muted }),
  addAdmin: (id: string, userId: string) => apiPost<void>(`/channels/${id}/admins`, { userId }),
  /** 30 Dec (owner): admin invites - they become an admin when they accept (7 days); Transfer ownership to an admin. */
  inviteAdmin: (id: string, userId: string) => apiPost<ChannelAdminInvite>(`/channels/${id}/admin-invites`, { userId }),
  adminList: (id: string) => apiGet<{ admins: ChannelAdminEntry[]; pending: ChannelAdminInvite[] }>(`/channels/${id}/admin-list`),
  revokeAdminInvite: (id: string, inviteId: string) => apiDelete<void>(`/channels/${id}/admin-invites/${inviteId}`),
  transferOwnership: (id: string, userId: string) => apiPost<void>(`/channels/${id}/transfer-ownership`, { userId }),
  myAdminInvites: () => apiGet<ChannelAdminInvite[]>('/channels/admin-invites'),
  adminInvite: (inviteId: string) => apiGet<ChannelAdminInvite>(`/channels/admin-invites/${inviteId}`),
  acceptAdminInvite: (inviteId: string) => apiPost<ChannelAdminInvite>(`/channels/admin-invites/${inviteId}/accept`),
  declineAdminInvite: (inviteId: string) => apiPost<void>(`/channels/admin-invites/${inviteId}/decline`),
  /** 3 Dec: owner/admins only. */
  followers: (id: string, page = 0) => apiGet<ChannelFollowerPage>(`/channels/${id}/followers?page=${page}&size=50`),
  verification: (id: string) => apiGet<ChannelVerification>(`/channels/${id}/verification`),
  verificationPlan: (id: string) => apiGet<ChannelPlanOverview>(`/channels/${id}/verification/plan`),
  applyVerification: (id: string, body: { orgName: string; category: ChannelVerificationCategory; website?: string; officialEmail?: string; note?: string }) =>
    apiPost<ChannelVerification>(`/channels/${id}/verification`, body),
  cancelVerification: (id: string) => apiDelete<void>(`/channels/${id}/verification`),
  /** Platform verification reviewers only. */
  verificationQueue: (page = 0) => apiGet<ChannelVerificationPage>(`/channels/verification/queue?page=${page}&size=20`),
  decideVerification: (requestId: string, approve: boolean, note?: string) =>
    apiPost<ChannelVerificationRequest>(`/channels/verification/${requestId}/decision`, { approve, note: note || null }),
  removeAdmin: (id: string, userId: string) => apiDelete<void>(`/channels/${id}/admins/${userId}`),
  posts: (id: string, before?: string) => apiGet<ChannelPost[]>(`/channels/${id}/posts?limit=30${before ? `&before=${encodeURIComponent(before)}` : ''}`),
  post: (id: string, text: string, linkUrl?: string) => apiPost<ChannelPost>(`/channels/${id}/posts`, { text, linkUrl: linkUrl || null }),
  edit: (id: string, postId: string, text: string, linkUrl?: string | null) => apiPatch<ChannelPost>(`/channels/${id}/posts/${postId}`, { text, linkUrl: linkUrl || null }),
  deletePost: (id: string, postId: string) => apiDelete<void>(`/channels/${id}/posts/${postId}`),
  image: async (id: string, postId: string): Promise<{ data: ArrayBuffer; mime: string }> => {
    const res = await http.get<ArrayBuffer>(`/channels/${id}/posts/${postId}/image`, { responseType: 'arraybuffer' })
    return { data: res.data, mime: (res.headers?.['content-type'] as string) || 'image/jpeg' }
  },
  setImage: async (id: string, postId: string, bytes: Uint8Array, mime: string): Promise<void> => {
    await http.put(`/channels/${id}/posts/${postId}/image`, bytes, { headers: { 'Content-Type': mime }, transformRequest: [(d) => d] })
  },
  react: (id: string, postId: string, emoji: string) => apiPut<ChannelPost>(`/channels/${id}/posts/${postId}/reaction`, { emoji }),
  unreact: (id: string, postId: string) => apiDelete<ChannelPost>(`/channels/${id}/posts/${postId}/reaction`),
}

// ---------- Usernames & change number ----------
export type UsernameProfile = { id: string; displayName: string; username: string; about: string | null; avatarUpdatedAt: string | null }
export const usernameApi = {
  set: (username: string) => apiPut<{ username?: string }>('/users/me/username', { username }),
  available: (u: string) => apiGet<{ available: boolean }>(`/users/username-available?u=${encodeURIComponent(u)}`),
  find: (u: string) => apiGet<UsernameProfile>(`/users/by-username/${encodeURIComponent(u.replace(/^@/, ''))}`)
}
export const changeNumberApi = {
  request: (phoneNumber: string) => apiPost<{ codeLength: number; expiresInSeconds: number; resendAfterSeconds: number; delivered: boolean }>('/users/me/change-number/request', { phoneNumber }),
  verify: (phoneNumber: string, code: string) => apiPost<{ phoneNumber: string }>('/users/me/change-number/verify', { phoneNumber, code })
}

// ---------- Call links & scheduled calls ----------
export type CallLink = { id: string; token: string; media: 'video' | 'voice'; title: string; scheduledAt: string | null; createdAt: string; creatorId: string; creatorName: string; mine: boolean; inCall: number }
export const callLinksApi = {
  create: (media: 'video' | 'voice', title?: string, scheduledAt?: string | null) => apiPost<CallLink>('/call-links', { media, title: title ?? '', scheduledAt: scheduledAt ?? null }),
  mine: () => apiGet<CallLink[]>('/call-links/mine'),
  preview: (token: string) => apiGet<CallLink>(`/call-links/${encodeURIComponent(token)}`),
  join: (token: string) => apiPost<{ link: CallLink; access: LiveKitAccess }>(`/call-links/${encodeURIComponent(token)}/join`),
  leave: (token: string) => apiPost<void>(`/call-links/${encodeURIComponent(token)}/leave`),
  revoke: (id: string) => apiDelete<void>(`/call-links/id/${id}`)
}
