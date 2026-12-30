/** API types mirroring the ExiWave backend DTOs. */

export interface Page<T> {
  items: T[]
  page: number
  size: number
  totalItems: number
  totalPages: number
  hasNext: boolean
}

export type Channel = 'CALL' | 'MESSAGE' | 'VIDEO_CALL'
export type BasePolicy = 'EVERYONE' | 'CONTACTS_ONLY' | 'SELECTED_PEOPLE_ONLY' | 'NOBODY'
export type Platform = 'ANDROID' | 'IOS' | 'WEB' | 'OTHER'

// users
export type PhotoVisibility = 'EVERYONE' | 'CONTACTS' | 'NOBODY'
export interface Me { id: string; displayName: string; about: string; phoneRegion: string | null; phoneNumber: string | null; state: string; avatarUpdatedAt: string | null; photoVisibility?: PhotoVisibility; createdAt: string; deletionRequestedAt: string | null; groupAddVisibility?: Visibility; aboutVisibility?: Visibility; twoStepEnabled?: boolean; username?: string | null; languages?: string[]; /** 4 Dec: who sees my number (older servers: absent = EVERYONE). */ phoneVisibility?: Visibility; /** 23 Dec: my photo is an animated GIF. */ avatarAnimated?: boolean }
/** WhatsApp-style personal privacy choice. */
export type Visibility = 'EVERYONE' | 'CONTACTS' | 'NOBODY'
export interface PublicProfile { id: string; displayName: string; about: string; phoneNumber: string | null; avatarUpdatedAt: string | null; languages?: string[] }

// devices / sessions
export interface DeviceView { id: string; name: string; platform: Platform; appVersion: string | null; createdAt: string; lastSeenAt: string | null; pushEnabled: boolean; current: boolean; keyVersion: number; model?: string | null; manufacturer?: string | null; osVersion?: string | null; hardwareId?: string | null }
export interface SessionView { id: string; deviceId: string; deviceName: string; platform: Platform | null; createdAt: string; lastUsedAt: string | null; expiresAt: string; current: boolean }

// contacts
export interface DiscoveredContact { digest: string; userId: string; displayName: string; alreadyContact: boolean }
export interface ContactView { userId: string; displayName: string; about: string; alias: string | null; addedAt: string; blocked: boolean }
export interface BlockView { userId: string; displayName: string; blockedAt: string }

// privacy
export interface PersonRuleView { userId: string; channel: Channel; allow: boolean; bypassSchedule: boolean; bypassQuietHours: boolean; windowStart: string | null; windowEnd: string | null }
export interface WindowView { channel: Channel; dayOfWeek: number; start: string; end: string }
export interface OverrideView { id: string; channel: Channel; mode: 'OPEN' | 'CLOSED'; until: string }
export interface PolicyView {
  version: number
  callBase: BasePolicy
  messageBase: BasePolicy
  unknownContactMode: 'ALLOW' | 'REJECT'
  callScheduleEnabled: boolean
  messageScheduleEnabled: boolean
  quietHoursEnabled: boolean
  quietStart: string | null
  quietEnd: string | null
  dndEnabled: boolean
  dndUntil: string | null
  timezone: string
  readReceiptsEnabled: boolean
  people: PersonRuleView[]
  schedule: WindowView[]
  overrides: OverrideView[]
  updatedAt: string | null
  /** 12 Dec: Timer Rules (one per channel) with status by the server clock. Absent from older servers. */
  timerRules?: TimerRuleView[]
  /** The server's clock when this was produced (to correct a phone whose clock is off). */
  serverTime?: string
}
export type TimerRuleStatus = 'SCHEDULED' | 'ACTIVE' | 'EXPIRED'
export interface TimerRuleView { channel: 'CALL' | 'MESSAGE'; startsAt: string; endsAt: string; status: TimerRuleStatus }
export interface CheckResult { userId: string; channel: Channel; allowed: boolean }

// messaging
export type DeliveryState = 'QUEUED' | 'DELIVERED' | 'PERSISTED' | 'READ' | 'EXPIRED' | 'DROPPED'
export interface SendResult { envelopeId: string; clientMessageId: string; sequence: number; acceptedAt: string; expiresAt: string; queuedDevices: number; skippedDevices: number; duplicate: boolean; disappearAt?: string | null; conversationKey?: string | null; convSeq?: number | null }
export interface InboundEnvelope {
  deliveryId: string; envelopeId: string; senderId: string; senderDeviceId: string; clientMessageId: string
  conversationType: 'DIRECT' | 'GROUP'; groupId: string | null; contentType: string; header: string | null
  ciphertext: string | null; sequence: number; sentAt: string; expiresAt: string; state: DeliveryState
  /** TC-258: when the server will stop returning this message (null = never). */
  disappearAt?: string | null
  /** 23 Dec: the chat it belongs to ("d:a:b" / "g:id") and its number in that chat (1, 2, 3 …); null for server metadata. */
  conversationKey?: string | null
  convSeq?: number | null
}

/** 23 Dec: GET /messages/resync — this device's messages in one chat after a number (gap repair). */
export interface ResyncResponse { envelopes: InboundEnvelope[]; ownSeqs: number[]; latestSeq: number; hasMore: boolean }
export interface SyncResponse { envelopes: InboundEnvelope[]; hasMore: boolean }

// groups
export type GroupRole = 'OWNER' | 'ADMIN' | 'MEMBER'
export interface GroupView { id: string; name: string; description: string; createdBy: string; onlyAdminsPost: boolean; onlyAdminsInvite: boolean; memberCount: number; myRole: GroupRole | null; version: number; avatarUpdatedAt?: string | null; createdAt: string; updatedAt: string }
export type GroupAudience = 'ALL_MEMBERS' | 'ADMINS_ONLY'
export interface GroupSettingsView {
  groupId: string
  showReadReceipts: boolean; trackReadReceipts: boolean; showReadTimestamps: boolean; showDeliveryInfo: boolean
  showTypingIndicators: boolean; showRecordingIndicators: boolean
  whoCanSendMessages: GroupAudience; whoCanAddMembers: GroupAudience; whoCanEditGroupInfo: GroupAudience
  lastSeenPolicy: string; onlineStatusPolicy: string
  canEdit: boolean; updatedBy?: string | null; updatedAt?: string | null
  /** "Approve new members" for people joining by link, and how many are waiting (admins only). */
  joinApproval?: boolean; pendingJoinRequests?: number
}
export type UpdateGroupSettings = Partial<Pick<GroupSettingsView, 'showReadReceipts' | 'trackReadReceipts' | 'showReadTimestamps' | 'showDeliveryInfo' | 'showTypingIndicators' | 'showRecordingIndicators' | 'whoCanSendMessages' | 'whoCanAddMembers' | 'joinApproval'>>
export type LastSeenVisibility = 'EVERYONE' | 'CONTACTS' | 'CONTACTS_EXCEPT' | 'NOBODY'
export type OnlineVisibility = 'EVERYONE' | 'SAME_AS_LAST_SEEN'
export interface PresenceSettingsView { typingIndicators: boolean; lastSeen: LastSeenVisibility; online: OnlineVisibility; lastSeenExcept: string[] }
export interface PresenceView { userId: string; online?: boolean | null; lastSeenAt?: string | null }
export interface GroupMemberView { userId: string; displayName: string; role: GroupRole; joinedAt: string }
export interface GroupInviteView { id: string; groupId: string; groupName: string; inviterId: string; state: string; createdAt: string; expiresAt: string }

// circles
export type CircleRole = 'OWNER' | 'ADMIN' | 'MODERATOR' | 'MEMBER'
/** 3 Dec: who may create groups in a circle. */
export type GroupCreatePolicy = 'ADMINS' | 'MODERATORS' | 'MEMBERS'
export type CircleKind = 'FAMILY' | 'FRIENDS' | 'INTEREST' | 'TRAVEL' | 'EVENT' | 'OTHER'
export type Sector = 'GOVERNMENT' | 'JOBS' | 'EDUCATION' | 'BUSINESS'
export type VerificationStatus = 'UNVERIFIED' | 'PENDING' | 'VERIFIED' | 'REJECTED' | 'SUSPENDED' | 'REVOKED' | 'EXPIRED'
export type VerificationLevel = 'COMMUNITY_IDENTITY' | 'ORGANIZATION_IDENTITY' | 'OFFICIAL_AUTHORIZATION'
/** Server-computed badge: `active` is the only thing that may draw a "verified" mark. */
export interface BadgeView { sector: Sector | null; status: VerificationStatus; active: boolean; level: VerificationLevel | null; label: string | null; orgName: string | null; verifiedAt: string | null; expiresAt: string | null; reviewNeeded: boolean; explanation: string }
export interface CircleView { id: string; name: string; kind: CircleKind; description: string; createdBy: string; memberCount: number; myRole: CircleRole | null; myState: string | null; createdAt: string; updatedAt: string; sector?: Sector | null; verification?: BadgeView; announcementGroupId?: string | null
  /** TC-247 (absent on older servers) */
  groupCount?: number; avatarUpdatedAt?: string | null; coverUpdatedAt?: string | null; category?: string | null; website?: string | null; info?: string | null; rules?: string | null; ownerId?: string | null; ownerName?: string | null
  /** 3 Dec: who may create groups here, and whether I may (older servers send neither). */
  groupCreatePolicy?: GroupCreatePolicy; canCreateGroups?: boolean }
/** A group inside a community (TC-247). state: JOINED / REQUESTED (waiting for the group's admins) / NONE. */
export interface CommunityGroupView { groupId: string; name: string; memberCount: number; member: boolean; avatarUpdatedAt: string | null; addedAt: string; description?: string; visibility?: 'OPEN' | 'APPROVAL'; state?: 'JOINED' | 'REQUESTED' | 'NONE'; groupAdmin?: boolean }
export interface CircleMemberPage { items: CircleMemberView[]; page: number; size: number; totalItems: number; hasNext: boolean; memberCount: number; fullList: boolean }
export type RequestStatus = 'DRAFT' | 'PENDING' | 'NEEDS_INFO' | 'APPROVED' | 'REJECTED' | 'WITHDRAWN'
export interface EvidenceView { id: string; fileName: string; contentType: string; sizeBytes: number; uploadedAt: string }
export interface VerificationRequestView { id: string; circleId: string; status: RequestStatus; sector: Sector; requestedLevel: VerificationLevel; orgName: string; orgType: string; relationship: string; contactEmail: string | null; contactPhone: string | null; website: string | null; note: string | null; infoRequest: string | null; applicantResponse: string | null; approvedLevel: VerificationLevel | null; decisionReason: string | null; createdAt: string; submittedAt: string | null; decidedAt: string | null; evidence: EvidenceView[] }
export interface WorkEmailView { domain: string; orgName: string; verifiedAt: string }
export interface CommunityVerification { badge: BadgeView; canManage: boolean; latestRequest: VerificationRequestView | null; canRequest: boolean; cannotRequestReason: string | null; workEmail?: WorkEmailView | null }
export interface ReviewQueueItem { id: string; circleId: string; circleName: string; status: RequestStatus; sector: Sector; requestedLevel: VerificationLevel; orgName: string; orgType: string; submittedAt: string | null; evidenceCount: number }
export interface HistoryEntry { action: string; fromStatus: string | null; toStatus: string | null; level: string | null; sector: string | null; reason: string | null; actorId: string | null; at: string }
export interface ReviewDetail { id: string; circleId: string; circleName: string; circleDescription: string; memberCount: number; applicantId: string; applicantName: string; status: RequestStatus; sector: Sector; requestedLevel: VerificationLevel; orgName: string; orgType: string; relationship: string; contactEmail: string | null; contactPhone: string | null; website: string | null; note: string | null; declarationAt: string; infoRequest: string | null; applicantResponse: string | null; approvedLevel: VerificationLevel | null; decisionReason: string | null; reviewerNotes: string | null; reviewerId: string | null; submittedAt: string | null; decidedAt: string | null; evidence: EvidenceView[]; currentBadge: BadgeView; history: HistoryEntry[]; canGrantOfficial: boolean; workEmailVerified?: boolean; workEmailVerifiedAt?: string | null }
export interface VerificationSummary { totalCommunities: number; bySector: Record<string, number>; unverified: number; pendingRequests: number; needsInfo: number; verified: number; rejectedRequests: number; suspended: number; revoked: number; expired: number }
export interface VerificationRoles { roles: string[]; reviewer: boolean; admin: boolean }
export interface CircleMemberView { userId: string; displayName: string; role: CircleRole; state: string; joinedAt: string }
export interface CircleItemView { id: string; circleId: string; type: 'UPDATE' | 'TASK' | 'EVENT' | 'ANNOUNCEMENT'; title: string; body: string; startsAt: string | null; endsAt: string | null; dueAt: string | null; assignedTo: string | null; completedAt: string | null; createdBy: string; createdAt: string; updatedAt: string; version: number; pinnedAt?: string | null }

// status
/** TC-253 reshare fields: set when the status is a reshare — the ciphertext/media are then the ORIGINAL's. */
export interface ReshareInfo { allowShare?: boolean; reshareOf?: string | null; originalAuthorId?: string | null; originalCreatedAt?: string | null }
export interface OwnStatus extends ReshareInfo { id: string; contentType: string; ciphertext: string; audience: string; createdAt: string; expiresAt: string; viewCount: number; viewers: string[]; mediaTransferId: string | null }
export interface StatusItem extends ReshareInfo { id: string; authorId: string; contentType: string; ciphertext: string; createdAt: string; expiresAt: string; viewed: boolean; mediaTransferId: string | null }

// calls
export type CallState = 'RINGING' | 'ACCEPTED' | 'CONNECTED' | 'ENDED'
export interface CallView { id: string; callerId: string; calleeId: string; media: 'AUDIO' | 'VIDEO'; screenShare: boolean; state: CallState; endReason: string | null; createdAt: string; acceptedAt: string | null; connectedAt: string | null; endedAt: string | null; outgoing: boolean; alertedAt?: string | null; myCaptionsConsent?: boolean; peerCaptionsConsent?: boolean }
export interface IceServer { urls: string[]; username: string | null; credential: string | null }
export interface IceConfig { iceServers: IceServer[]; expiresAt: string; transport?: 'livekit' | 'p2p' }
export interface GroupCallView { id: string; groupId: string; startedBy: string; media: 'AUDIO' | 'VIDEO'; state: 'ACTIVE' | 'ENDED'; createdAt: string; endedAt: string | null; participants: { userId: string; joinedAt: string; present: boolean }[]; presentCount: number }
export interface LiveKitAccess { url: string; room: string; token: string; identity: string; expiresAt: string }

// lists & reminders
export interface ListView { id: string; ownerId: string; name: string; canEdit: boolean; itemCount: number; openCount: number; version: number; createdAt: string; updatedAt: string }
export interface ListItemView { id: string; clientItemId: string | null; text: string; quantity: string | null; completed: boolean; completedAt: string | null; createdBy: string; createdAt: string; updatedAt: string }
export interface ListShareView { userId: string; permission: 'VIEW' | 'EDIT' }
export interface ListDetail { list: ListView; items: ListItemView[]; shares: ListShareView[] }
export type ReminderKind = 'REMINDER' | 'ALARM'
export type ReminderRecurrence = 'NONE' | 'DAILY' | 'WEEKLY' | 'MONTHLY' | 'YEARLY' | 'WEEKDAYS'
export interface ReminderView {
  id: string; clientReminderId: string | null; label: string
  /** The instant (UTC). */
  dueAt: string
  /** Same moment as local ISO with offset (e.g. 2026-10-26T18:00:00+05:30) — use for exact device alarms. */
  at?: string | null
  timezone: string
  kind?: ReminderKind | null
  recurrence?: ReminderRecurrence | null
  importantDateId?: string | null
  state: 'SCHEDULED' | 'FIRED' | 'CANCELLED'; createdAt: string; firedAt: string | null
}
/** A birthday / anniversary Exi tracks; yearly reminders at 09:00 local back it. */
export interface ImportantDateView {
  id: string; label: string; relation?: string | null; month: number; day: number; year?: number | null
  /** Days before the date to remind (0 = on the day). */
  remindDaysBefore?: number[] | null
  nextOccurrence?: string | null
  reminders?: ReminderView[] | null
  createdAt?: string; updatedAt?: string
}

// memory
export interface MemorySetting { enabled: boolean; enabledAt: string | null; entryCount: number }
export interface MemoryEntry { id: string; content: string; source: string; sourceRef: string | null; createdAt: string; updatedAt: string }

// assistant
export type AssistantStatus = 'DONE' | 'NEEDS_CONFIRMATION' | 'NEEDS_CLARIFICATION' | 'NEEDS_CAPABILITY' | 'UNSUPPORTED' | 'FAILED'
/** Server-side capability ids (GET /assistant/capabilities, Result.capability). */
export type ExiCapabilityId = 'memory' | 'conversation_history' | 'reminders' | 'important_dates' | 'voice' | 'calling' | 'contacts'
/** What REALLY happened server-side during a turn — the source of truth for action cards. */
export interface AssistantAction {
  tool: string
  ok: boolean
  summary?: string | null
  /** The persisted record as the REST endpoints return it (ReminderView / ImportantDateView / MemoryEntry …). */
  record?: Record<string, unknown> | null
  error?: string | null
}
export interface AssistantResult {
  status: AssistantStatus
  action: string | null
  message: string
  data: Record<string, unknown>
  confirmationId: string | null
  capability?: ExiCapabilityId | string | null
  actions?: AssistantAction[] | null
}
export interface ExiCapabilityView { id: ExiCapabilityId | string; implemented: boolean; available: boolean; enabled: boolean; requiresPermission?: string[] | null }

// notifications
export interface NotificationPreference { messages: boolean; calls: boolean; groups: boolean; status: boolean; circles: boolean; reminders: boolean; security: boolean; previewLevel?: 'FULL' | 'NAME' | 'NONE'
  /** 23 Dec (Circle / Channels settings): finer switches. */
  circleMessages?: boolean; circleMentions?: boolean; circleAnnouncements?: boolean; circleInvites?: boolean; channels?: boolean; channelPreview?: boolean
  /** Android channel id for the space's tone + vibration ('' = normal). */ groupChannel?: string | null; circleChannel?: string | null; channelChannel?: string | null }

// payments
export interface ParsedUpi { payeeVpa: string; payeeName: string | null; amount: string | null; currency: string; transactionNote: string | null; transactionRef: string | null; merchantCode: string | null; amountFixed: boolean; normalizedUri: string; handoffNote: string }

export interface DisappearingView { conversationType: 'DIRECT' | 'GROUP'; peerId: string | null; groupId: string | null; ttlSeconds: number; changedBy: string | null; changedAt: string | null }
