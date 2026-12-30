import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useClearedCalls, clearStamp } from '../../features/chat/clearedCalls'
import { InstagramCard } from '../../features/chat/InstagramCard'
import { ChannelAdminInviteCard } from '../../features/chat/ChannelAdminInviteCard'
import { adminInviteIdOf, adminInviteLink } from '../../features/channels/adminInvite'
import { instagramCardOf } from '../../features/chat/instagramCardModel'
import { useBubbleColors } from '../../features/chat/chatThemes'
import { localUriIfExists } from '../../features/chat/localMedia'
import { replyThumbOf } from '../../features/chat/replyThumbModel'
import { YouTubeCard } from '../../features/chat/YouTubeCard'
import { youtubeCardOf } from '../../features/chat/youtubeCardModel'
import { useGroupMemberLine } from '../../features/home/groupMembersLine'
import { openInViewer } from '../../features/files/openInViewer'
import { shareChatExport } from '../../features/chat/exportChat'
import { useComposerKeyboardInset } from '../../features/chat/composerKeyboard'
import { playSentTone } from '../../features/chat/chatTones'
import { View, FlatList, TextInput, Pressable, KeyboardAvoidingView, Platform, Modal, Image, Alert, ActivityIndicator, Animated, PanResponder, ScrollView, Text, Keyboard, BackHandler, ToastAndroid, Linking, useWindowDimensions } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useLocalSearchParams, useRouter, useFocusEffect } from 'expo-router'
import { useScreenGuard } from '../../core/screenGuard'
import { Ionicons } from '@expo/vector-icons'
import * as ImagePicker from 'expo-image-picker'
import * as DocumentPicker from 'expo-document-picker'
import * as Sharing from 'expo-sharing'
import { File } from 'expo-file-system'
import { useAudioRecorder, useAudioPlayer, useAudioPlayerStatus, RecordingPresets, requestRecordingPermissionsAsync, getRecordingPermissionsAsync, setAudioModeAsync } from 'expo-audio'
import { LinearGradient } from 'expo-linear-gradient'
import { Screen, Txt, Row, IconButton, AccentButton } from '../../ui/components'
import { ScheduleSheet, ScheduledBanner, ScheduledListSheet, formatWhen } from '../../features/chat/ScheduledUi'
import { useSmT } from '../../core/i18n/extra/scheduled1203'
import { PeerAvatar, GroupAvatar } from '../../ui/PhotoAvatar'
import { FEATURES } from '../../core/config'
import { useTheme, FEATURE, BRAND } from '../../ui/theme'
import { useUiT, dayChipLabel, dayKey } from '../../core/i18n/extra/ui'
import { useMessageStore, directKey, groupKey, describeMessage, type ChatMessage, type AttachmentInput, LARGE_FILE_BYTES } from '../../features/chat/messageStore'
import { LocationSheet, PollComposer, RichBlock } from '../../features/chat/RichAttachments'
import { AskedProduct, BusinessBlock, BusinessNotice } from '../../features/business/BusinessBlock'
import { businessKindOf } from '../../features/business/businessKinds'
import { useBusinessOf } from '../../features/business/useBusiness'
import { richKindOf, type LocationPayload, type ContactPayload, type PollPayload } from '../../features/chat/richKinds'
import { base64ToBytes, isImageMime, humanSize, formatDuration, useTransferMedia, useTransferFile, fetchAndKeep, ALLOWED_MIME, MAX_ATTACHMENT_BYTES } from '../../features/chat/attachments'
import { useDisplayName } from '../../features/chat/names'
import { useTyping, typingLabel, TypingSender } from '../../features/chat/typing'
import { usePxT } from '../../core/i18n/extra/privacyx'
import { useBizT } from '../../core/i18n/extra/business'
import { presenceApi, groupPresenceApi } from '../../modules/presence'
import { presenceLine as presenceLineOf, onlineMembersLine } from '../../features/groups/groupPresenceModel'
import { usePhonebook } from '../../features/contacts/phonebook'
import { ExiContactPicker } from '../../features/contacts/ExiContactPicker'
import { UnknownSenderCard } from '../../features/contacts/UnknownSenderCard'
import { isUnknownNumber } from '../../features/contacts/contactInfoModel'
import type { PublicProfile } from '../../modules/types'
import { useContacts, useMe, OFFICIAL_ACCOUNT_ID } from '../../hooks/useMe'
import { OfficialOnlyNotice } from '../../features/official/OfficialOnlyNotice'
import { VerifiedMark, VerifiedBadge, BADGE_SIZE } from '../../features/verified/VerifiedBadge'
import { OfficialMediaBlock } from '../../features/official/OfficialMediaBlock'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { contactsApi } from '../../modules/contacts'
import { groupsApi } from '../../modules/groups'
import { callsApi } from '../../modules/calls'
import { useChatPrefs, useAdvancedPrivacy } from '../../features/chat/chatPrefs'
import { blockedReason } from '../../features/chat/fileSafety'
import { STICKER_PACKS } from '../../features/chat/stickers'
import { AnimatedEmoji, isSingleEmoji } from '../../features/chat/AnimatedEmoji'
import { stickerSearchEnabled, trendingStickers, searchStickers, downloadSticker, NotAvailable, type NetSticker } from '../../features/chat/stickerSearch'
import { ChallengePicker } from '../../features/games/ChallengePicker'
import { authenticateForChat } from '../../core/chatLock'
import { useAuthStore } from '../../core/auth/authStore'
import { useCallStore } from '../../core/calls/callStore'
import { useGamesVisible, useAppPrefs } from '../../core/prefs/appPrefs'
import { useT, useLocale, currentLocale } from '../../core/i18n'
import { useRListT, rListNow } from '../../core/i18n/extra/r1116List'
import { useWallpaperT } from '../../core/i18n/extra/wallpaper'
import { useWallpaper } from '../../features/chat/wallpaper'
import { WallpaperLayer, bubbleShadow, pillColors } from '../../features/chat/WallpaperLayer'
import { errorMessage, isNetworkFailure } from '../../shared/errors'
import { isOfflineNow, explainOfflineOnce } from '../../core/network/connectivity'
import { netNow } from '../../core/i18n/extra/net1130'
import { packForSection, kindOfPack, isCurrent, cacheKey, PickerCache, failureText } from '../../features/chat/pickerModel'
import { clockTime } from '../../shared/time'
import { useW8T } from '../../core/i18n/extra/wave8'
import { useFxcT } from '../../core/i18n/extra/fixesChat'
import { EmojiPanel, type PanelTab } from '../../features/chat/EmojiPanel'
import { insertAt, backspaceAt } from '../../features/chat/emojiData'
import * as Clipboard from 'expo-clipboard'
import { useChatExtras, type SavedSticker } from '../../features/chat/chatExtras'
import { TranslateSheet, WritingHelpSheet } from '../../features/chat/aiHelp'
import { startLiveShare } from '../../features/chat/liveLocation'
import { MicHoldButton, HoldStrip, LockedBar, PreviewBar } from '../../features/chat/VoiceRecorder'
import { dbToLevel, packWaveform, unpackWaveform } from '../../features/chat/voiceWave'
import { useKeyChangedAt, useKeyWatch } from '../../features/chat/keyWatch'
import { recipientHasDevices } from '../../features/chat/secureSend'
import { ReportSheet } from '../../features/chat/ReportSheet'
import { FormattedText, LinkCard, SecurityNotice, PinnedBar, SelectionHeader, ChatSearchHeader, EmojiReactionPicker, MultiForwardPicker, MentionSuggestions, type ForwardTarget } from '../../features/chat/parityUi'
import { chatToText, findUrls, activeMentionQuery, insertMention, mentionsInText, nextForwardScore, isForwardedMany, MAX_FORWARD_CHATS, searchMessages } from '../../features/chat/formatting'
import { fetchLinkPreview, previewForSend, linkForSend, type LinkMeta } from '../../features/chat/linkPreview'
import '../../features/chat/linkThumb'
import { useParT } from '../../core/i18n/extra/parity'
import { MediaSendSheet, type PickedMedia } from '../../features/chat/MediaSendSheet'
import { InAppCamera, type CapturedMedia } from '../../features/camera/InAppCamera'
import { selfChatState } from '../../features/chat/selfTicks'
import { traceForward } from '../../features/chat/forwardTrace'
import { SipNotes, SenderRiskBanner, confirmSensitive, fileAllowed } from '../../features/security/SipNotes'
import { reportEvidence } from '../../features/security/reportEvidence'
import { confirmForward, forwardRefusalText } from '../../features/security/forwardGuard'
import { ForwardInfoSheet } from '../../features/security/ForwardInfo'
import { cachedPolicy, clientPolicy } from '../../features/security/sipClient'
import { ChatGallery } from '../../features/chat/ChatGallery'
import { preparePhoto } from '../../features/chat/preparePhoto'
import type { PhotoQuality } from '../../features/chat/mediaPrefs'
import { useR8T } from '../../core/i18n/extra/round8chat'
import { isEventBody } from '../../features/chat/events'
import type { EventBody } from '../../core/crypto/envelope'
import { canKeep, firstOnOrAfter, shouldOfferSummary } from '../../features/chat/round8Model'
import { useR8T as useR8MoreT } from '../../core/i18n/extra/round8more'
import { AddToListSheet } from '../../features/chat/AddToListSheet'
import { BroomIcon } from '../../ui/BroomIcon'
import { showDialog } from '../../ui/ExiDialog'
import { messagingApi } from '../../modules/messaging'
import { useT28 } from '../../core/i18n/extra/tester1228'
import { albumCaption, groupAlbums, albumKindOf, albumTiles, albumLabelOf, type AlbumItemKind } from '../../features/chat/albumModel'
import { findCommunityForGroup, leaveCommunity } from '../../features/groups/communityLeave'
import { leaveGroup, isLeaving } from '../../features/groups/leaveGroup'
import { useLeaveT } from '../../core/i18n/extra/leave1130'
import { useQGroupT } from '../../core/i18n/extra/qa1109Group'
import { useMembershipMessages, isMembershipMessage } from '../../features/groups/membershipEvents'
import { MembershipLine } from '../../features/groups/MembershipLine'
import { mergeByTime } from '../../features/groups/groupModel'
import { UndoSnackbar } from '../../features/chat/UndoSnackbar'
import { EventComposer, eventPatch, EventCard, SystemLine, SummaryBanner, ReminderSheet, RemindersListSheet, TranscriptView, VideoNoteRecorder, VideoNoteBubble, DatePickerSheet } from '../../features/chat/round8Ui'
import { remindAboutMessage } from '../../features/chat/messageReminders'
import { transcribeVoiceNote, transcriptionBusy } from '../../features/chat/transcribe'
import { messageTooLong, utf8Bytes, utf8Length } from '../../features/chat/messageLimit'
import { fixNow } from '../../core/i18n/extra/fixes1102'
import { saveFavouriteFromFile, saveFavouriteEmoji } from '../../features/stickers/favourites'
import { favouriteIdForBytes, favouriteIdForEmoji } from '../../features/stickers/favouriteId'
import { StickerSheet } from '../../features/stickers/StickerSheet'
import { useViewerAction } from '../../features/chat/viewerActions'
import { StickerMaker, pickStickerPhoto } from '../../features/stickers/StickerMaker'
import { previousOf, distanceFromLatest, AT_LATEST_PX, actionListMaxHeight } from '../../features/chat/chatScrollModel'
import { replyAuthorLabel } from '../../features/chat/replyAuthor'
import { TypingOverlay, TYPING_OVERLAY_SPACE, type TypingOverlayState } from '../../features/chat/TypingOverlay'
import { overlayTypers } from '../../features/chat/typingLabel'
import { canDeleteForEveryone, hasActions, canSelect, deleteChoices, micStartPlan } from '../../features/chat/qa1109Model'
import { useHome1212T } from '../../core/i18n/extra/home1212'
import { QUICK_REACTIONS } from '../../features/chat/stickers'
import { withSystemDialog } from '../../features/security/systemDialogs'
import { useQChatT } from '../../core/i18n/extra/qa1109Chat'
import { useRChatT } from '../../core/i18n/extra/r1116Chat'
import { canEditMessage, quoteSnippet, showJumpButton, unreadSince, isCallCardId, sendBlockedByAdmins } from '../../features/chat/r1116Model'
import { firstUnread, shouldJumpToUnread } from '../../features/chat/unreadJump'
import { useO4T } from '../../core/i18n/extra/owner1204'
import { ReactionsSheet, useCallCardMessages, useGroupCallCardMessages, CallCardRow, JumpToLatestButton, AdminsOnlyNotice, BlockedContactNotice } from '../../features/chat/r1116Ui'
import { useR5T } from '../../core/i18n/extra/r1205'
import { MAX_MEDIA_PER_SEND, capMedia } from '../../features/chat/attachLimit'
import { readableMediaName } from '../../features/files/readableName'
import { useRChat23T, rChat23Now } from '../../core/i18n/extra/r1123Chat'
import { timerText, replyPreview, replyQuoteText, statusIdOfReply, denialKey, privacyRefusal, mentionsAll, highlightNames, localizeMentions, isTimerSystem, backAction } from '../../features/chat/r1123Model'
import { ReplyComposerBar, StatusReplyQuote, TimerSystemLine, MessageInfoLists, MediaThumb } from '../../features/chat/r1123Ui'
import { seenByLine, lastOwnMessageId } from '../../features/chat/receipts'
import { useT7 } from '../../core/i18n/extra/tester1223'
import { officialMediaUrl } from '../../features/official/officialAccount'

const REACTION_EMOJIS = ['👍', '❤️', '😂', '😮', '😢', '🙏']

type Tr = ReturnType<typeof useT>
/** Timer label in the app language (24 hours / 7 days / 30 days / Off; any other value too). */
function disappearText(seconds: number | undefined): string {
  return timerText(seconds, rChat23Now)
}

/** The explanation for a message the recipient's privacy refused (row 117), or null for any other failure. */
function refusalText(e: unknown): string | null {
  const reason = privacyRefusal(e)
  return reason === null ? null : rChat23Now(denialKey(reason))
}

function previewOf(tr: Tr, m: ChatMessage): string {
  return describeMessage(m, { deleted: tr('chat.deletedMsg'), undecryptable: tr('chat.undecryptablePreview'), attachment: tr('chat.attachment') })
}

/** A message counts as on screen when at least half of it is visible (for the reopen position, TC-141). */

export default function ChatThread() {
  const t = useTheme()
  const kbRef = useRef<View>(null)
  const kb = useComposerKeyboardInset(kbRef)
  const q = useQChatT()
  useScreenGuard('chat')
  const tr = useT()
  const fx = useFxcT()
  const gamesVisible = useGamesVisible()
  const bizT = useBizT()
  const router = useRouter()
  const { id, kind, compose, search: openSearch } = useLocalSearchParams<{ id: string; kind: 'direct' | 'group'; compose?: 'voice' | 'videonote'; search?: string }>()
  const isGroup = kind === 'group'
  const messagesLoaded = useMessageStore((st) => st.loaded)
  const key = isGroup ? groupKey(id!) : directKey(id!)
  // A business account (ExiWave Connect): its assistant answers; it can't be called.
  const business = useBusinessOf(isGroup ? null : id)
  const myId = useAuthStore((s) => s.userId)
  const messages = useMessageStore((s) => s.messagesFor(key))
  // Group membership lines ("Admin added X", "X left") shown in time order between the messages.
  const memberLines = useMembershipMessages(key)
  // 1:1 calls with this person as WhatsApp-style call cards, in time order between the messages.
  const directCards = useCallCardMessages(key, isGroup ? null : (id ?? null))
  // 5 Dec (owner): group calls show in the group afterwards too.
  const groupCards = useGroupCallCardMessages(key, isGroup ? (id ?? null) : null)
  const callCards = isGroup ? groupCards : directCards
  const rows = useMemo(() => {
    const withMembers = memberLines.length ? mergeByTime(messages, memberLines) : messages
    return callCards.rows.length ? mergeByTime(withMembers, callCards.rows) : withMembers
  }, [messages, memberLines, callCards.rows])
  // TC-141: the list is inverted (newest first, drawn at the bottom) — see chatScrollModel.
  // 28 Dec (tester row 31 + owner's mockup): photos / GIFs / videos sent together are drawn as one album (its newest
  // message); the other items are left out of the list and shown inside it.
  const albums = useMemo(() => groupAlbums(rows as ChatMessage[]), [rows])
  const listData = useMemo(() => rows.filter((m) => !albums.hidden.has(m.id)).reverse(), [rows, albums])
  // 23 Dec (owner): "Seen by …" under my newest message in a group / circle chat.
  const t7 = useT7()
  const lastOwnId = useMemo(() => lastOwnMessageId(listData as ChatMessage[]), [listData])
  const rc = useRChatT()
  const rc23 = useRChat23T()
  const [reactionsFor, setReactionsFor] = useState<string | null>(null)
  const setOpen = useMessageStore((s) => s.setOpen)
  const closeChat = useMessageStore((s) => s.closeChat)
  const sendDirect = useMessageStore((s) => s.sendDirect)
  const sendGroup = useMessageStore((s) => s.sendGroup)
  const addReaction = useMessageStore((s) => s.react)
  const editMessage = useMessageStore((s) => s.editMessage)
  const deleteMessage = useMessageStore((s) => s.deleteMessage)
  // Delete for me with Undo (TC-234): hidden at once, back with Undo, final after the window (this phone only).
  const hideForMe = useMessageStore((s) => s.hideForMe)
  /** WhatsApp-style choice. "For everyone" only for your own messages that weren't already deleted, within 2 days. */
  function confirmDelete(m: ChatMessage) {
    const forEveryone = canDeleteForEveryone(m, Date.now())
    Alert.alert(u('ui.deleteMessageQ'), undefined, [
      ...(forEveryone ? [{ text: u('ui.deleteForEveryone'), style: 'destructive' as const, onPress: () => { void deleteMessage(key, m.id).catch((e) => Alert.alert(fx('fxc.deleteFailed'), errorMessage(e, tr('common.tryAgainLater')))) } }] : []),
      { text: u('ui.deleteForMe'), style: 'destructive' as const, onPress: () => { hideForMe(key, [m.id]) } },
      { text: u('ui.cancel'), style: 'cancel' as const }
    ], { cancelable: true })
  }
  const retryMessage = useMessageStore((s) => s.retryMessage)
  const sendAttachment = useMessageStore((s) => s.sendAttachment)
  const sendLocation = useMessageStore((s) => s.sendLocation)
  const sendContactCard = useMessageStore((s) => s.sendContactCard)
  const sendPoll = useMessageStore((s) => s.sendPoll)
  const sync = useMessageStore((s) => s.sync)
  const startCall = useCallStore((s) => s.startOutgoing)
  const startGroupCall = useCallStore((s) => s.startGroupCall)
  const joinGroupCall = useCallStore((s) => s.joinGroupCall)
  const callPhase = useCallStore((s) => s.phase)
  const ongoingCall = useQuery({ queryKey: ['group', id, 'call'], queryFn: () => callsApi.groupCurrent(id!), enabled: isGroup && !!id, refetchInterval: 15000, retry: false })
  // A draft you left in this chat comes back (WhatsApp keeps drafts per chat).
  const [text, setText] = useState(() => useChatExtras.getState().drafts[key] ?? '')
  const par = useParT()
  const extras = useChatExtras()
  const s12 = useHome1212T()
  const [selected, setSelected] = useState<string[]>([])
  const selectMode = selected.length > 0
  const toggleSelected = (mid: string) => setSelected((cur) => cur.includes(mid) ? cur.filter((x) => x !== mid) : [...cur, mid])
  /** An album is selected as a whole: all of its items, or none. */
  const toggleMany = (ids: string[]) => setSelected((cur) => ids.every((x) => cur.includes(x)) ? cur.filter((x) => !ids.includes(x)) : [...cur, ...ids.filter((x) => !cur.includes(x))])
  // 5 Dec: Contact info → Search opens the chat with search already open.
  const [searchOpen, setSearchOpen] = useState(openSearch === '1')
  const [searchQ, setSearchQ] = useState('')
  const [searchIdx, setSearchIdx] = useState(0)
  const [highlightId, setHighlightId] = useState<string | null>(null)
  const [emojiPickerFor, setEmojiPickerFor] = useState<ChatMessage | null>(null)
  const [reportOpen, setReportOpen] = useState(false)
  const [mentionPicked, setMentionPicked] = useState<{ userId: string; name: string }[]>([])
  const [caret, setCaret] = useState(0)
  const [linkPv, setLinkPv] = useState<{ url: string; meta: LinkMeta | null } | null>(null)
  const [linkDismissed, setLinkDismissed] = useState<string | null>(null)
  const [pendingMedia, setPendingMedia] = useState<PickedMedia[]>([])
  /** ExiWave's own camera (enhancement 1 Dec: Camera / Video opened the phone's camera app). */
  const [cameraFor, setCameraFor] = useState<'image' | 'video' | null>(null)
  const [galleryOpen, setGalleryOpen] = useState(false)
  const [replyingTo, setReplyingTo] = useState<ChatMessage | null>(null)
  const [editing, setEditing] = useState<ChatMessage | null>(null)
  const [sheetFor, setSheetFor] = useState<ChatMessage | null>(null)
  // When the action sheet opened: Edit is offered only inside the 15-minute window at that moment.
  const [sheetAt, setSheetAt] = useState(0)
  const [infoFor, setInfoFor] = useState<string | null>(null)
  const [forwarding, setForwarding] = useState<ChatMessage[] | null>(null)
  const [attachOpen, setAttachOpen] = useState(false)
  // 3 Dec: scheduled messages (hold Send).
  const sm = useSmT()
  const [scheduleOpen, setScheduleOpen] = useState(false)
  const [scheduledListOpen, setScheduledListOpen] = useState(false)
  const [, setStickersOpen] = useState(false)
  const [translating, setTranslating] = useState<string | null>(null)
  const [writingHelp, setWritingHelp] = useState(false)
  // ---- round 8: events, reminders, search by date, video notes, summaries, transcripts ----
  const r8 = useR8T()
  const r5 = useR5T()
  const [eventForm, setEventForm] = useState<{ editing: ChatMessage | null } | null>(null)
  const [reminderFor, setReminderFor] = useState<ChatMessage | null>(null)
  const [remindersOpen, setRemindersOpen] = useState(false)
  const [listsOpen, setListsOpen] = useState(false)
  const [reportMsg, setReportMsg] = useState<ChatMessage | null>(null)
  const [datePickOpen, setDatePickOpen] = useState(false)
  const [videoNoteOpen, setVideoNoteOpen] = useState(false)
  const [summaryHidden, setSummaryHidden] = useState(false)
  // What was unread when the chat opened (opening marks it read right away): the summary covers only these.
  const [unreadAtOpen] = useState(() => new Set(useMessageStore.getState().messagesFor(key).filter((m) => !m.fromMe && m.state === 'delivered' && !m.deleted).map((m) => m.id)))
  /**
   * Save a received or sent sticker to Favourites. Uses the copy already on this phone (the relay may have
   * released it, which made the server answer "conflict"); fetches only if it was never downloaded here.
   */
  async function saveSticker(m: ChatMessage) {
    const tell = (msg: string) => { if (Platform.OS === 'android') ToastAndroid.show(msg, ToastAndroid.SHORT); else Alert.alert(msg) }
    try {
      let r: 'saved' | 'exists'
      if (!m.body.transferId && !m.localUri) {
        const emoji = (m.body.text ?? '').trim()
        if (!emoji) return
        r = saveFavouriteEmoji(emoji)
      } else {
        const tid = m.body.transferId
        const uri = (m.localUri && new File(m.localUri).exists ? m.localUri : null)
          ?? (tid ? localUriIfExists(tid, m.body.fileName) : null)
          ?? (tid ? await fetchAndKeep(tid, m.body.fileName, m.body.mimeType) : null)
        if (!uri) throw new Error(par('par.st.notAvailable'))
        r = await saveFavouriteFromFile(uri, m.body.mimeType, m.body.width, m.body.height)
      }
      tell(r === 'exists' ? par('par.st.already') : par('par.st.saved'))
    } catch (e) {
      Alert.alert(tr('chat.failed'), e instanceof Error && !(e as { kind?: string }).kind ? e.message : errorMessage(e, par('par.st.notAvailable')))
    }
  }
  // 15 Dec (owner, WhatsApp screenshot): long-press a sticker → the sticker big + Add to favourites / Edit / Create your own.
  const [stickerFor, setStickerFor] = useState<ChatMessage | null>(null)
  const [stickerUri, setStickerUri] = useState<string | null>(null)
  const [stickerFavId, setStickerFavId] = useState<string | null>(null)
  const [makerSource, setMakerSource] = useState<{ uri: string; width: number; height: number } | null>(null)
  const savedStickerIds = useChatExtras((st) => st.savedStickers)
  async function openStickerSheet(m: ChatMessage) {
    Keyboard.dismiss()
    setStickerFor(m); setStickerUri(null); setStickerFavId(null)
    const emoji = !m.body.transferId && !m.localUri ? (m.body.text ?? '').trim() : ''
    if (emoji) { setStickerFavId(favouriteIdForEmoji(emoji)); return }
    try {
      const tid = m.body.transferId
      const uri = (m.localUri && new File(m.localUri).exists ? m.localUri : null)
        ?? (tid ? localUriIfExists(tid, m.body.fileName) : null)
        ?? (tid ? await fetchAndKeep(tid, m.body.fileName, m.body.mimeType) : null)
      if (!uri) return
      setStickerUri(uri)
      setStickerFavId(favouriteIdForBytes(await new File(uri).bytes()))
    } catch { /* the sheet still offers Create your own / Select */ }
  }
  const [emojiOpen, setEmojiOpen] = useState(false)
  const inputRef = useRef<TextInput>(null)
  const selection = useRef<{ start: number; end: number } | null>(null)
  const [forcedSel, setForcedSel] = useState<{ start: number; end: number } | undefined>(undefined)
  function insertEmoji(e: string) {
    const r = insertAt(text, selection.current, e)
    setText(r.text); selection.current = { start: r.caret, end: r.caret }; setForcedSel({ start: r.caret, end: r.caret })
    typingSender.typing()
  }
  /** Reply (swipe or the action sheet): quote the message above the box and open the keyboard, like WhatsApp. */
  function startReply(m: ChatMessage) {
    if (m.deleted || m.undecryptable) return
    if (editing) { setEditing(null); setText('') }
    setReplyingTo(m)
    setEmojiOpen(false)
    // After the reply bar has rendered, so the keyboard opens with the quote already above the box.
    setTimeout(() => inputRef.current?.focus(), 60)
  }
  function emojiBackspace() {
    const r = backspaceAt(text, selection.current)
    setText(r.text); selection.current = { start: r.caret, end: r.caret }; setForcedSel({ start: r.caret, end: r.caret })
  }
  // 15 Dec: actions picked in the photo/video viewer's menu run here when the chat is back on screen.
  useFocusEffect(useCallback(() => {
    const req = useViewerAction.getState().take(key)
    if (!req) return
    const m = (useMessageStore.getState().byConversation[key] ?? []).find((x) => x.id === req.mid)
    if (!m) return
    const t = setTimeout(() => {
      if (req.action === 'forward') setForwarding([m])
      else if (req.action === 'show') jumpTo(m.id)
      else if (req.action === 'delete') confirmDeleteMany([m.id])
      else if (req.action === 'report') setReportOpen(true)
      else {
        const tid = m.body.transferId
        const uri = (m.localUri && new File(m.localUri).exists ? m.localUri : null) ?? (tid ? localUriIfExists(tid, m.body.fileName) : null)
        if (!uri) return
        if (req.action === 'sticker') setMakerSource({ uri, width: m.body.width || 1024, height: m.body.height || 1024 })
        else if (req.action === 'edit') setPendingMedia([{ uri, type: 'image', mimeType: m.body.mimeType, fileName: m.body.fileName, width: m.body.width, height: m.body.height, duration: null }])
      }
    }, 250)
    return () => clearTimeout(t)
  }, [key])) // eslint-disable-line react-hooks/exhaustive-deps
  // Android back from a chat goes to the screen under it (row 52: back to the Locked chats list, not Chats home).
  // The Chats tab stays mounted under this screen and listens for back to close its Locked chats folder; without
  // this (registered while the chat is on screen, so it runs before the tab's) back closed the folder instead.
  useFocusEffect(useCallback(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (backAction(router.canGoBack()) !== 'pop') return false
      router.back()
      return true
    })
    return () => sub.remove()
  }, [router]))
  // Android back closes the emoji panel first (like the keyboard), instead of leaving the chat.
  useEffect(() => {
    if (!emojiOpen) return
    const sub = BackHandler.addEventListener('hardwareBackPress', () => { setEmojiOpen(false); return true })
    return () => sub.remove()
  }, [emojiOpen])
  function toggleEmoji() {
    if (emojiOpen) { setEmojiOpen(false); setTimeout(() => inputRef.current?.focus(), 30) }
    else { Keyboard.dismiss(); setPanelTab('emoji'); setEmojiOpen(true) }
  }
  /** One panel for emoji, GIFs, stickers and favourites (the attach menu's Sticker opens it on Stickers). */
  const [panelTab, setPanelTab] = useState<PanelTab>('emoji')
  function openStickerPanel() { Keyboard.dismiss(); setPanelTab('stickers'); setEmojiOpen(true) }
  const [challengeOpen, setChallengeOpen] = useState(false)
  const [locationOpen, setLocationOpen] = useState(false)
  const [contactOpen, setContactOpen] = useState(false)
  const [pollOpen, setPollOpen] = useState(false)
  const [recording, setRecording] = useState(false)
  const [recordSecs, setRecordSecs] = useState(0)
  const recorder = useAudioRecorder({ ...RecordingPresets.HIGH_QUALITY, isMeteringEnabled: true })
  // Voice notes: hold (slide up to lock, left to cancel), locked hands-free with pause, preview, view once.
  const [recLocked, setRecLocked] = useState(false)
  // From the missed-call screen: open straight into a voice message (locked recording) or a video note.
  const composeHandled = useRef(false)
  useEffect(() => {
    if (composeHandled.current || !compose) return
    composeHandled.current = true
    const h = setTimeout(() => {
      if (compose === 'videonote') setVideoNoteOpen(true)
      else if (compose === 'voice') { void startRecording().then((ok) => { if (ok) setRecLocked(true) }) }
    }, 400)
    return () => clearTimeout(h)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [compose])
  const [recPaused, setRecPaused] = useState(false)
  const [recLevels, setRecLevels] = useState<number[]>([])
  const levelsRef = useRef<number[]>([])
  const [voicePreview, setVoicePreview] = useState<{ uri: string; durationMs: number; wave: number[] } | null>(null)
  const [voiceOnce, setVoiceOnce] = useState(false)
  const recordTimer = useRef<ReturnType<typeof setInterval> | null>(null)
  const listRef = useRef<FlatList<ChatMessage>>(null)
  const peerName = useDisplayName(isGroup ? null : id)
  const px = usePxT()
  // ---- typing / recording indicators (ephemeral, server-gated) ----
  const typingSender = useMemo(() => new TypingSender(isGroup ? { conversationType: 'GROUP', groupId: id } : { conversationType: 'DIRECT', peerId: id }), [isGroup, id])
  useEffect(() => () => typingSender.stop(), [typingSender])
  const typingEntries = useTyping(isGroup ? `group:${id}` : `direct:${id}`)
  const { byId: contactsById } = useContacts()
  const qc = useQueryClient()
  const pbNames = usePhonebook((st) => st.names)
  const nameOfUser = (uid: string) => contactsById.get(uid)?.alias || pbNames[uid] || qc.getQueryData<PublicProfile>(['profile', uid])?.phoneNumber || tr('common.exiUser')
  const typingText = typingLabel(typingEntries, nameOfUser, Date.now(),
    { isTyping: px('px.isTyping'), areTyping: px('px.areTyping'), peopleTyping: px('px.peopleTyping'), isRecording: px('px.isRecording'), and: px('px.and') }, !isGroup)
  // TC-260: the animated "typing…" indicator floats at the bottom of the message area (the header line stays too).
  const typers = overlayTypers(typingEntries, myId, Date.now())
  const typingOverlay: TypingOverlayState = typers ? {
    kind: typers.kind,
    label: typingLabel(typers.entries, nameOfUser, Date.now(), { isTyping: px('px.isTyping'), areTyping: px('px.areTyping'), peopleTyping: px('px.peopleTyping'), isRecording: px('px.isRecording'), and: px('px.and') })
  } : null
  // ---- presence for direct chats: shown only if the other person's privacy allows it (server-enforced) ----
  const presence = useQuery({ queryKey: ['presence', id], queryFn: () => presenceApi.of(id!), enabled: !isGroup && !!id, refetchInterval: 30_000, staleTime: 15_000 })
  const presenceText = !isGroup && presence.data ? presenceLineOf(presence.data.online, presence.data.lastSeenAt, px, currentLocale()) : null
  // 15 Dec (owner): groups too - "Swetha, Kavya · online" while members are online (each member's own privacy decides).
  const groupPresence = useQuery({ queryKey: ['group', id, 'presence'], queryFn: () => groupPresenceApi.of(id!), enabled: isGroup && !!id, refetchInterval: 30_000, staleTime: 15_000, retry: false })
  // Group name + member count for the header line ("12 members"); falls back to the generic label.
  // Refreshed by the server's group events (settings / role changes) and every 30 s, so "only admins can send"
  // takes effect while the chat is open.
  const group = useQuery({ queryKey: ['group', id], queryFn: () => groupsApi.get(id!), enabled: isGroup && !!id, staleTime: 15_000, refetchInterval: isGroup ? 30_000 : false, retry: false })
  const sendLocked = isGroup && sendBlockedByAdmins(group.data)
  const name = isGroup ? (group.data?.name ?? tr('group.default')) : peerName
  const u = useUiT()
  const w8 = useW8T()
  const locale = useLocale()
  const [menuOpen, setMenuOpen] = useState(false)
  // 29 Dec (tester row 48): the ⋮ menu opens right under the ⋮ (measured), compact, never over half the screen.
  const menuBtnRef = useRef<View>(null)
  const { height: menuWinH } = useWindowDimensions()
  const [menuTop, setMenuTop] = useState(56)
  function openMenu() {
    const btn = menuBtnRef.current
    if (!btn) { setMenuOpen(true); return }
    btn.measureInWindow((_x, y, _w, h) => { if (Number.isFinite(y) && h > 0) setMenuTop(Math.round(y + h + 2)); setMenuOpen(true) })
  }
  const { byId: contactById } = useContacts()
  const clearConversation = useMessageStore((s) => s.clearConversation)
  const chatPrefs = useChatPrefs()
  // 12 Dec (owner): "Tap to unblock" / Delete chat must show only to the person who BLOCKED. contact.blocked is true in
  // either direction, so the person who was blocked saw it too (and learned they were blocked). My own block list is
  // the source of truth; the person blocked keeps the normal composer (their sends just fail as "unavailable").
  const myBlocks = useQuery({ queryKey: ['blocks'], queryFn: async () => (await contactsApi.blocks(0, 200)).items, enabled: !isGroup && !!id, staleTime: 30_000 })
  const isBlocked = !isGroup && !!myBlocks.data?.some((b) => b.userId === id)
  const ttl = chatPrefs.disappearing[key] ?? 0
  // Advanced chat privacy: no export, no auto-download/gallery, no Exi features in this chat.
  const privacyOn = useAdvancedPrivacy(key)
  const linkPreviewsOn = chatPrefs.linkPreviews !== false
  const isSelf = !isGroup && !!myId && id === myId
  // 30 Dec (owner: "for restricting, without even sending we should show a popup: can't send a message to this person
  // right now"): whether this person accepts my messages now (same check the server does before a send). null = yes /
  // unknown; a reason = refused. A refusal is checked again at the moment of sending (their settings may change).
  const canMessage = useQuery({
    queryKey: ['can-message', id],
    queryFn: async (): Promise<string | null> => {
      try { await messagingApi.keys(id!); return null } catch (e) { return privacyRefusal(e) }
    },
    enabled: !isGroup && !!id && !isSelf, staleTime: 60_000, retry: false
  })
  async function refusedNow(): Promise<string | null> {
    if (isGroup || isSelf || !id || canMessage.data == null) return null
    return (await canMessage.refetch()).data ?? null
  }
  function showRefused(reason: string) {
    showDialog(tr('chat.notDelivered'), rChat23Now(denialKey(reason)), undefined, undefined, 'undelivered')
  }
  // 10 Dec ("unknown sender, so safety tools are displaying" for the ExiWave official account): it's
  // nobody's phone contact, so every stranger-sender check below would otherwise fire on its own
  // announcements. Treated the same as a verified business for these purposes - see OfficialTick.
  const isOfficial = !isGroup && id === OFFICIAL_ACCOUNT_ID
  // Row 72 (23 Nov): a message from a number you haven't saved shows who they are (groups in common) with
  // Continue / Add to Contacts / Block — only until you reply or tap Continue.
  const [unknownDismissed, setUnknownDismissed] = useState(false)
  const peerPhone = !isGroup && id ? (qc.getQueryData<PublicProfile>(['profile', id])?.phoneNumber ?? null) : null
  const showUnknownCard = !isGroup && !!id && !isSelf && !business && !isOfficial && !unknownDismissed
    && isUnknownNumber({ alias: contactById.get(id)?.alias, phonebook: pbNames[id] })
    && messages.some((m) => !m.fromMe) && !messages.some((m) => m.fromMe)
  const isLocked = chatPrefs.locked.includes(key)
  // EXI-SIP switches (forward limit, sensitive-info warning…): fetched once an hour, used synchronously.
  useEffect(() => { void clientPolicy() }, [])
  // Which chat this screen has unlocked (derived, so switching chats or locking needs no effect).
  const [unlockedFor, setUnlockedFor] = useState<string | null>(isLocked ? null : key)
  const unlocked = !isLocked || unlockedFor === key
  const wt = useWallpaperT()
  const t28 = useT28()
  const lv = useLeaveT()
  const qg = useQGroupT()
  const wallpaper = useWallpaper(key, t.dark ? 'dark' : 'light')
  const onWallpaper = wallpaper.kind !== 'none'
  const pill = pillColors(wallpaper, t.dark ? 'dark' : 'light')

  // Chat lock: a locked chat asks for biometrics/PIN every time it is opened.
  // Locking it from this screen's own menu counts as unlocked here (the user just authenticated).
  useEffect(() => {
    if (unlocked) return
    let alive = true
    authenticateForChat(name).then((ok) => { if (!alive) return; if (ok) setUnlockedFor(key); else router.back() })
    return () => { alive = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isLocked, key])

  /** Disappearing messages: its own screen (24 hours / 7 days / 30 days / Off), which returns straight here. */
  function menuDisappearing() {
    router.push({ pathname: '/chat/disappearing', params: { id: id!, kind: isGroup ? 'group' : 'direct' } } as never)
  }
  async function exportChat() {
    if (privacyOn) { Alert.alert(r8('r8.acp.title'), r8('r8.acp.exportBlocked')); return }
    const text = chatToText(name, messages.filter((m) => !m.undecryptable && !m.body.viewOnce), (m) => (m.fromMe ? tr('common.you') : isGroup ? nameOfUser(m.senderId) : name), { deleted: tr('chat.deletedMsg'), media: tr('chat.attachment') })
    try { await shareChatExport(name, text) } catch (e) { Alert.alert(par('par.export'), errorMessage(e, tr('common.tryAgainLater'))) }
  }
  function menuChatPrivacy() {
    Alert.alert(r8('r8.acp.title'), r8('r8.acp.hint'), [
      { text: tr('common.cancel'), style: 'cancel' },
      { text: r8(privacyOn ? 'r8.acp.turnOff' : 'r8.acp.turnOn'), onPress: () => { void useMessageStore.getState().setChatPrivacy(key, !privacyOn).catch((e) => Alert.alert(r8('r8.acp.failed'), errorMessage(e, tr('common.tryAgainLater')))) } }
    ])
  }
  function menuClear() {
    Alert.alert(tr('chat.menu.clear') + '?', tr('chat.clearHint'), [
      { text: tr('common.cancel'), style: 'cancel' },
      // 29 Dec (tester row 74): the chat's call cards go too.
      { text: tr('chat.menu.clear'), style: 'destructive', onPress: () => { useClearedCalls.getState().markCleared(key, clearStamp([...callCards.byId.values()], Date.now())); void clearConversation(key) } }
    ])
  }
  function menuBlock() {
    Alert.alert(`${isBlocked ? tr('chat.menu.unblock') : tr('chat.menu.block')} ${name}?`, isBlocked ? undefined : tr('chat.blockHint'), [
      { text: tr('common.cancel'), style: 'cancel' },
      { text: isBlocked ? tr('chat.menu.unblock') : tr('chat.menu.block'), style: isBlocked ? 'default' : 'destructive',
        onPress: async () => { try { if (isBlocked) await contactsApi.unblock(id!); else await contactsApi.block(id!); void qc.invalidateQueries({ queryKey: ['contacts'] }); void qc.invalidateQueries({ queryKey: ['blocks'] }) } catch (e) { Alert.alert(tr('chat.failed'), errorMessage(e)) } } }
    ])
  }
  // 10 Dec (owner): "when i block the user only 2 options should be displayed delete chat or unblock no
  // option to send message should be displayed" - the composer below is swapped for BlockedContactNotice.
  function deleteThisChat() {
    Alert.alert(`${u('ui.deleteChat')}?`, u('ui.deleteChatHint'), [
      { text: tr('common.cancel'), style: 'cancel' },
      { text: u('ui.deleteChat'), style: 'destructive', onPress: () => { chatPrefs.forget(key); extras.forget(key); useClearedCalls.getState().markCleared(key, clearStamp([...callCards.byId.values()], Date.now())); router.replace('/(tabs)'); void clearConversation(key) } }
    ])
  }
  // 28 Dec (tester row 8): Leave group from the ⋮ menu — the same confirmation and flow as Group info's Exit group
  // (a circle's own chat is left by leaving the circle; the server refuses leaving it alone).
  const leaveAskedMenu = useRef(false)
  async function menuLeave() {
    if (!id || leaveAskedMenu.current || isLeaving(id)) return
    leaveAskedMenu.current = true
    try {
      const community = await findCommunityForGroup(id)
      if (community) {
        Alert.alert(qg('qgroup.comm.exitTitle'), qg('qgroup.comm.exitBody', { name: community.name }), [
          { text: qg('qgroup.cancel'), style: 'cancel' },
          { text: qg('qgroup.comm.exit'), style: 'destructive', onPress: async () => {
            try { await leaveCommunity(community); router.dismissAll?.(); router.replace('/(tabs)') } catch (e) { Alert.alert(qg('qgroup.comm.exitFailed'), errorMessage(e)) }
          } }
        ], { cancelable: true })
        return
      }
      Alert.alert(lv('leave.title'), `${lv('leave.body')} ${par('par.exitSilently')}`, [
        { text: lv('leave.cancel'), style: 'cancel' },
        { text: lv('leave.confirm'), style: 'destructive', onPress: async () => {
          try { await leaveGroup(id); router.dismissAll?.(); router.replace('/(tabs)') }
          catch (e) { Alert.alert(tr('group.couldNotLeave'), errorMessage(e)) }
        } }
      ], { cancelable: true })
    } finally { leaveAskedMenu.current = false }
  }
  const menuItems: { icon: keyof typeof Ionicons.glyphMap | 'broom'; label: string; color?: string; onPress: () => void }[] = [
    // 5 Dec (owner mockup): the ⋮ menu keeps only what is about using the chat. Contact info / Group info (tap the
    // name or photo) has View contact, Media, Mute, Pin, Favourites, Lock chat, Disappearing messages, Encryption,
    // Starred, Export, Block, Report and Exit group.
    ...(business ? [{ icon: 'storefront-outline' as const, label: bizT('biz.shop'), onPress: () => router.push({ pathname: '/shop/[handle]', params: { handle: business.handle } }) },
      { icon: 'checkmark-done-outline' as const, label: bizT('biz.endChat'), onPress: () => Alert.alert(bizT('biz.endChat'), bizT('biz.endAsk').replace('{name}', business.displayName), [
        { text: bizT('biz.endNo'), style: 'cancel' },
        { text: bizT('biz.endChat'), onPress: () => { void sendDirect(id!, 'End chat').catch(() => Alert.alert(bizT('biz.sendFailed'))) } }
      ]) },
      { icon: 'notifications-outline' as const, label: bizT('biz.updates'), onPress: () => Alert.alert(bizT('biz.updates'), bizT('biz.updatesAsk').replace('{name}', business.displayName), [
        { text: tr('common.cancel'), style: 'cancel' },
        { text: bizT('biz.updatesStop'), style: 'destructive', onPress: () => { void sendDirect(id!, 'STOP UPDATES').catch(() => Alert.alert(bizT('biz.sendFailed'))) } },
        { text: bizT('biz.updatesAllow'), onPress: () => { void sendDirect(id!, 'ALLOW UPDATES').catch(() => Alert.alert(bizT('biz.sendFailed'))) } }
      ]) }] : []),
    { icon: 'search-outline', label: par('par.searchInChat'), onPress: () => { setSearchQ(''); setSearchOpen(true) } },
    ...(!isGroup && !isSelf ? [{ icon: 'shield-half-outline' as const, label: tr('chat.menu.restrict'), onPress: () => router.push({ pathname: '/restrict/[id]', params: { id: id! } }) }] : []),
    // 29 Dec (tester row 63): a business chat has Shop, End chat, Updates, Search, Restrict, Reminders, Clear chat, Block — no game or wallpaper.
    ...(!isGroup && !isSelf && gamesVisible && !business ? [{ icon: 'game-controller-outline' as const, label: tr('chat.menu.challenge'), onPress: () => setChallengeOpen(true) }] : []),
    // 28 Dec (tester rows 3–4): groups get Disappearing messages and Chat theme (themes + wallpaper, one screen).
    ...(isGroup ? [{ icon: 'timer-outline' as const, label: t28('t28.menu.disappearing'), onPress: menuDisappearing }] : []),
    ...(!business ? [{ icon: 'color-palette-outline' as const, label: isGroup ? t28('t28.menu.theme') : wt('wallpaper.menu'), onPress: () => router.push({ pathname: '/wallpaper', params: { key } } as never) }] : []),
    // 28 Dec (tester rows 5–7): Add to list (Favourites, my lists, New list).
    ...(isGroup ? [{ icon: 'list-outline' as const, label: t28('t28.menu.addToList'), onPress: () => setListsOpen(true) }] : []),
    ...(!business ? [{ icon: (privacyOn ? 'shield-checkmark' : 'shield-checkmark-outline') as keyof typeof Ionicons.glyphMap, label: r8(privacyOn ? 'r8.acp.menuOn' : 'r8.acp.menuOff'), onPress: menuChatPrivacy }] : []),
    { icon: 'alarm-outline', label: r8('r8.rem.list'), onPress: () => setRemindersOpen(true) },
    // Your own notes have no Contact info: keep Starred and Export here.
    ...(isSelf ? [{ icon: 'star-outline' as const, label: par('par.starred'), onPress: () => router.push({ pathname: '/starred', params: { key } } as never) }] : []),
    // 29 Dec (tester rows 48–49): Export chat in every one-to-one chat's ⋮ (it was only in Contact info), after Reminders.
    ...(!isGroup && !business ? [{ icon: 'share-outline' as const, label: par('par.export'), onPress: () => { void exportChat() } }] : []),
    { icon: 'broom', label: tr('chat.menu.clear'), onPress: menuClear }, // 28 Dec (owner's picture)
    // 12 Dec (owner): Block (or Unblock) right in the ⋮ menu of a one-to-one chat.
    ...(!isGroup && !isSelf && !isOfficial ? [{ icon: 'ban-outline' as const, label: isBlocked ? tr('chat.menu.unblock') : tr('chat.menu.block'), color: isBlocked ? undefined : t.colors.danger, onPress: menuBlock }] : []),
    // 28 Dec (tester row 8)
    ...(isGroup && group.data ? [{ icon: 'exit-outline' as const, label: t28('t28.menu.leave'), color: t.colors.danger, onPress: () => { void menuLeave() } }] : []),
  ]

  const peerKeyId = isGroup ? null : id
  useEffect(() => {
    // A locked chat is not "open" (no read receipts, no clearing notifications) until it's unlocked.
    if (!unlocked) return
    setOpen(key)
    useChatExtras.getState().clearUnreadMark(key)
    // Fetching the peer's keys also compares them with the ones we knew ("security code changed").
    if (!isGroup && peerKeyId) void recipientHasDevices(peerKeyId)
    void sync()
    // Keep pulling while the thread is open so incoming messages appear without leaving the screen.
    const id = setInterval(() => void sync(), 5000)
    // Only close if this chat is still the open one: when switching chats, the next screen's
    // setOpen(next) can run before this cleanup, and a blind setOpen(null) would "close" it.
    return () => { clearInterval(id); closeChat(key) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, unlocked])

  // Only auto-scroll when the user is already at (or near) the bottom. Previously every content-size
  // change — keyboard opening, a bubble re-measuring, an incoming message — yanked the list to the end,
  // so scrolling up to read older messages was impossible while typing.
  // Opens at the latest message and keeps it there while the list and its pictures finish loading.
  // Inverted list (TC-141): offset 0 is the latest message; the chat opens there without any scrolling.
  const atLatest = useRef(true)
  // Where the PERSON left the list (only their own drags change it): at the latest message or scrolled up.
  // Phone, 2 Dec: after "Delete for everyone" a bubble shrank, the list kept another bubble in place and the
  // newest message ended up half hidden. While the person is at the latest message, any change in the
  // content's height (a delete, an edit, a picture finishing loading) snaps back to it.
  const stayAtLatest = useRef(true)
  const dragging = useRef(false)
  const scrollEnd = () => { atLatest.current = true; stayAtLatest.current = true; setTimeout(() => listRef.current?.scrollToOffset({ offset: 0, animated: true }), 50) } // own sends always jump to the end
  const onUserScrollEnd = (e: { nativeEvent: { contentOffset: { y: number } } }) => { dragging.current = false; stayAtLatest.current = distanceFromLatest(e.nativeEvent.contentOffset.y) < AT_LATEST_PX }
  const onListContentSize = () => { if (stayAtLatest.current && !dragging.current) listRef.current?.scrollToOffset({ offset: 0, animated: false }) }
  // A chat always opens at the latest message (phone, 1 Dec: reopening "on the message you were reading" put
  // people in the middle of the chat and they had to scroll down every time to reply).
  // Floating ↓ button when scrolled up (WhatsApp); its badge counts messages that arrived since.
  const [farFromEnd, setFarFromEnd] = useState(false)
  const [seenWhenAway, setSeenWhenAway] = useState<ReadonlySet<string>>(() => new Set())
  const onListScroll = (e: { nativeEvent: { contentOffset: { y: number }; contentSize: { height: number }; layoutMeasurement: { height: number } } }) => {
    const { contentOffset, contentSize, layoutMeasurement } = e.nativeEvent
    void contentSize; void layoutMeasurement
    const distance = distanceFromLatest(contentOffset.y)
    atLatest.current = distance < AT_LATEST_PX
    if (dragging.current) stayAtLatest.current = atLatest.current
    const far = showJumpButton(distance)
    if (far !== farFromEnd) {
      setFarFromEnd(far)
      if (far) setSeenWhenAway(new Set(useMessageStore.getState().messagesFor(key).map((m) => m.id)))
    }
  }
  const newSinceAway = farFromEnd ? unreadSince(messages, seenWhenAway) : 0
  const jumpToLatest = () => { setFarFromEnd(false); scrollEnd() }

  async function send() {
    const value = text.trim()
    if (!value) return
    // Over the size one message can carry: say so BEFORE sending, and offer to send it as a text file.
    if (messageTooLong(value)) {
      if (editing) { Alert.alert(fixNow('fx.long.title'), fixNow('fx.long.editBody')); return }
      Alert.alert(fixNow('fx.long.title'), fixNow('fx.long.body').replace('{n}', value.length.toLocaleString()), [
        { text: fixNow('fx.cancel'), style: 'cancel' },
        { text: fixNow('fx.long.asFile'), onPress: () => {
          setText('')
          const bytes = utf8Bytes(value)
          void sendPicked({ bytes, fileName: `message_${new Date().toISOString().slice(0, 10)}.txt`, mimeType: 'text/plain', size: bytes.length })
        } }
      ])
      return
    }
    // WhatsApp: a message can be edited for 15 minutes only (the window may have closed while typing).
    if (editing && !canEditMessage(editing, Date.now())) {
      Alert.alert(rc('rchat.edit.expiredTitle'), rc('rchat.edit.expired'))
      setEditing(null); setText('')
      return
    }
    // EXI-SIP: a card number, Aadhaar, OTP or password in the text → "Send anyway?" (checked on this phone only).
    if (!editing && !(await confirmSensitive(value))) return
    // 30 Dec: they don't accept my messages right now → say so; nothing is sent and the text stays in the box.
    if (!editing) { const refused = await refusedNow(); if (refused !== null) { showRefused(refused); return } }
    setText('')
    typingSender.stop()
    if (editing) { const target = editing; setEditing(null); await editMessage(key, target.id, value).catch((e) => { setText(value); setEditing(target); Alert.alert(fx('fxc.editFailed'), errorMessage(e, tr('common.tryAgainLater'))) }); return }
    const reply = replyingTo
    setReplyingTo(null)
    const mentions = isGroup ? mentionsInText(value, mentionPicked) : []
    const labels = mentions.map((uid) => mentionPicked.find((p) => p.userId === uid)?.name ?? '')
    const link = await linkToSend(value)
    setMentionPicked([]); setLinkPv(null); setLinkDismissed(null)
    const opts = {
      ...(reply ? { replyTo: { id: reply.id, text: quoteSnippet(replyQuoteText(replyPreview(reply.body, rc23, previewOf(tr, reply)))), author: reply.fromMe ? tr('common.you') : (isGroup ? nameOfUser(reply.senderId) : name), ...((reply.fromMe ? myId : reply.senderId) ? { authorId: (reply.fromMe ? myId : reply.senderId)! } : {}) } } : {}),
      ...(mentions.length ? { mentions, mentionLabels: labels } : {}),
      ...(isGroup && mentionsAll(value) ? { mentionAll: true } : {}),
      ...(link ? { link } : {})
    }
    try {
      if (isGroup) await sendGroup(id!, value, opts)
      else await sendDirect(id!, value, opts)
      playSentTone()
      scrollEnd()
    } catch (e) {
      // No internet (TC-09 F): the message shows the failed (red) state — never a tick — and goes out on its
      // own when the connection is back. Explain that once per offline spell, not for every message.
      // 30 Dec: any connection failure — the message waits with a clock and goes out by itself; no "Not delivered".
      if (isNetworkFailure(e)) {
        if (isOfflineNow() && explainOfflineOnce()) Alert.alert(netNow('net.title'), netNow('net.msg.offline'))
        return
      }
      // 30 Dec: refused by their privacy settings → no "failed" bubble left behind; the text goes back in the box.
      const refusal = privacyRefusal(e)
      if (refusal !== null) {
        const st = useMessageStore.getState()
        const mineFailed = [...(st.byConversation[key] ?? [])].reverse().find((m) => m.fromMe && m.state === 'failed' && m.body.text === value)
        if (mineFailed) st.deleteForMe(key, mineFailed.id)
        setText(value)
        qc.setQueryData(['can-message', id], refusal)
        showRefused(refusal)
        return
      }
      // Message shows a failed (red) state, never a tick; also explain why so "not delivered" isn't a mystery —
      // including which privacy setting of theirs refused it (row 117).
      // 30 Dec (owner mockup): the "Not delivered" popup (paper plane with "!"), in every language.
      showDialog(tr('chat.notDelivered'), refusalText(e) ?? errorMessage(e, tr('chat.notDeliveredHint')), undefined, undefined, 'undelivered')
    }
  }

  /** Hold Send: schedule this text instead of sending it now. */
  function openSchedule() {
    const value = text.trim()
    if (!value) return
    if (editing) { Alert.alert(sm('sm.title'), sm('sm.editing')); return }
    if (messageTooLong(value)) { Alert.alert(fixNow('fx.long.title'), fixNow('fx.long.editBody')); return }
    setScheduleOpen(true)
  }

  async function scheduleAt(at: Date) {
    setScheduleOpen(false)
    const value = text.trim()
    if (!value) return
    const reply = replyingTo
    const mentions = isGroup ? mentionsInText(value, mentionPicked) : []
    const labels = mentions.map((uid) => mentionPicked.find((p) => p.userId === uid)?.name ?? '')
    const link = await linkToSend(value)
    const opts = {
      ...(reply ? { replyTo: { id: reply.id, text: quoteSnippet(replyQuoteText(replyPreview(reply.body, rc23, previewOf(tr, reply)))), author: reply.fromMe ? tr('common.you') : (isGroup ? nameOfUser(reply.senderId) : name), ...((reply.fromMe ? myId : reply.senderId) ? { authorId: (reply.fromMe ? myId : reply.senderId)! } : {}) } } : {}),
      ...(mentions.length ? { mentions, mentionLabels: labels } : {}),
      ...(isGroup && mentionsAll(value) ? { mentionAll: true } : {}),
      ...(link ? { link } : {})
    }
    try {
      const local = await useMessageStore.getState().scheduleMessage(key, value, at, opts)
      // Only cleared once the server has it, so nothing typed is lost if scheduling fails.
      setText(''); setReplyingTo(null); setMentionPicked([]); setLinkPv(null); setLinkDismissed(null)
      typingSender.stop()
      ToastAndroid.show(sm('sm.done', { when: formatWhen(local.sendAt, locale) }), ToastAndroid.SHORT)
    } catch (e) {
      Alert.alert(sm('sm.failed'), refusalText(e) ?? errorMessage(e, tr('common.tryAgainLater')))
    }
  }

  function onReact(emoji: string) {
    if (sheetFor) void addReaction(key, sheetFor.id, emoji).catch((e) => Alert.alert(fx('fxc.reactFailed'), errorMessage(e, tr('common.tryAgainLater'))))
    setSheetFor(null)
  }

  async function sendPicked(input: AttachmentInput) {
    if (!fileAllowed(input.fileName)) return
    { const refused = await refusedNow(); if (refused !== null) { showRefused(refused); return } }
    try { await sendAttachment(key, input); playSentTone(); scrollEnd() }
    catch (e) { Alert.alert(tr('chat.notSent'), refusalText(e) ?? tr('chat.attachFailed')) }
  }

  function pickImage(fromCamera: boolean) {
    setAttachOpen(false)
    // Camera: ExiWave's own camera, no other app (it asks for the camera itself); the shot goes to the same preview.
    if (fromCamera) { setCameraFor('image'); return }
    // 2 Dec: Gallery = ExiWave's own grid first; Android's picker only from its "All photos" button.
    setGalleryOpen(true)
  }
  /** Android's own photo picker ("All photos" in the gallery): several photos/videos at once, no permission needed. */
  async function pickWithSystem() {
    setGalleryOpen(false)
    try {
      // Pickers are our own screens: marked so the app lock doesn't re-lock on return.
      const r = await withSystemDialog(() => ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images', 'videos'], quality: 1, videoMaxDuration: 180, allowsMultipleSelection: true, selectionLimit: MAX_MEDIA_PER_SEND, orderedSelection: true }))
      if (r.canceled || !r.assets?.length) return
      // 5 Dec (owner): 10 at a time (some phones' pickers ignore the limit) — and say so.
      const { kept, dropped } = capMedia(r.assets)
      if (dropped > 0) Alert.alert(r5('r5.lim.title'), r5('r5.lim.body', { max: MAX_MEDIA_PER_SEND, n: dropped }))
      setPendingMedia(kept.map((a) => ({ uri: a.uri, type: a.type === 'video' ? 'video' : 'image', mimeType: a.mimeType, fileName: a.fileName, width: a.width, height: a.height, duration: a.duration })))
    } catch { Alert.alert(tr('chat.couldNotOpen'), tr('chat.selectImageFailed')) }
  }

  /** Send what the preview holds: photos shrunk to the chosen quality, videos as they are; caption on the first. */
  async function sendPendingMedia(opts: { caption: string; quality: PhotoQuality; viewOnce: boolean }) {
    const items = pendingMedia
    setPendingMedia([])
    for (const [i, a] of items.entries()) {
      const caption = i === 0 && opts.caption ? opts.caption : undefined
      try {
        if (a.type === 'video') {
          await sendVideoAsset({ uri: a.uri, mimeType: a.mimeType ?? undefined, fileName: a.fileName ?? undefined, width: a.width ?? 0, height: a.height ?? 0, duration: a.duration ?? undefined } as ImagePicker.ImagePickerAsset, { caption, viewOnce: opts.viewOnce })
          continue
        }
        const ph = await preparePhoto(a, opts.quality)
        if (ph.bytes.length > MAX_ATTACHMENT_BYTES) { Alert.alert(tr('common.tooLarge'), tr('chat.imageTooLarge')); continue }
        const mime = ALLOWED_MIME.has(ph.mime) ? ph.mime : 'image/jpeg'
        await sendPicked({ bytes: ph.bytes, fileName: readableMediaName(mime, null, new Date(), i), mimeType: mime, size: ph.bytes.length, localUri: ph.uri, width: ph.width, height: ph.height, caption, viewOnce: opts.viewOnce })
      } catch { Alert.alert(tr('chat.notSent'), tr('chat.attachFailed')) }
    }
  }

  /** Video message: size-checked, then sent like any attachment (encrypted, relayed, kept on both phones). */
  async function sendVideoAsset(a: ImagePicker.ImagePickerAsset, extra?: { caption?: string; viewOnce?: boolean }) {
    // 21 Dec: a large video is sent from disk too (see pickDocument).
    const src = readForSend(a.uri, a.fileSize)
    if (src.size > MAX_ATTACHMENT_BYTES) { Alert.alert(tr('common.tooLarge'), w8('w8.video.tooLarge')); return }
    const vbytes = src.bytes ?? (await new File(a.uri).bytes())
    const vmime = a.mimeType && ALLOWED_MIME.has(a.mimeType) ? a.mimeType : 'video/mp4'
    const ext = vmime === 'video/3gpp' ? '3gp' : 'mp4'
    await sendPicked({ bytes: vbytes, ...(src.fileUri ? { fileUri: src.fileUri } : {}), fileName: a.fileName || `video_${Date.now()}.${ext}`, mimeType: vmime, size: src.size, localUri: a.uri, width: a.width, height: a.height, durationMs: a.duration ?? undefined, ...(extra?.caption ? { caption: extra.caption } : {}), ...(extra?.viewOnce ? { viewOnce: true } : {}) })
  }

  /** Video: recorded in ExiWave's own camera, then the same preview as gallery videos (trim, HD, caption). */
  function recordVideo() {
    setAttachOpen(false)
    setCameraFor('video')
  }
  function onCaptured(c: CapturedMedia) {
    setCameraFor(null)
    setPendingMedia([{ uri: c.uri, type: c.kind === 'video' ? 'video' : 'image', mimeType: c.mimeType, width: c.width, height: c.height, duration: c.durationMs ?? null }])
  }

  async function sendEmojiSticker(emoji: string) {
    setStickersOpen(false)
    try { if (isGroup) await sendGroup(id!, emoji, { sticker: true }); else await sendDirect(id!, emoji, { sticker: true }); playSentTone(); scrollEnd() }
    catch (e) { Alert.alert(tr('chat.notSent'), errorMessage(e, tr('common.tryAgainLater'))) }
  }
  async function sendWebSticker(st: NetSticker) {
    setStickersOpen(false)
    try {
      const bytes = await downloadSticker(st)
      await sendPicked({ bytes, fileName: `sticker_${st.id}.${st.mime === 'image/gif' ? 'gif' : 'webp'}`, mimeType: st.mime, size: bytes.length, width: st.w, height: st.h, sticker: true })
    } catch { Alert.alert(tr('chat.notSent'), tr('chat.attachFailed')) }
  }
  async function sendWebGif(g: NetSticker) {
    setStickersOpen(false)
    try {
      const bytes = await downloadSticker(g)
      await sendPicked({ bytes, fileName: `gif_${g.id}.${g.mime === 'image/gif' ? 'gif' : 'webp'}`, mimeType: g.mime, size: bytes.length, width: g.w, height: g.h })
    } catch { Alert.alert(tr('chat.notSent'), tr('chat.attachFailed')) }
  }
  async function sendSavedSticker(st: SavedSticker) {
    setStickersOpen(false)
    if (st.emoji) { await sendEmojiSticker(st.emoji); return }
    try {
      const bytes = await new File(st.uri).bytes()
      const mime = st.uri.endsWith('.gif') ? 'image/gif' : st.uri.endsWith('.png') ? 'image/png' : 'image/webp'
      await sendPicked({ bytes, fileName: `sticker_${st.id}.${mime.split('/')[1]}`, mimeType: mime, size: bytes.length, localUri: st.uri, width: st.width, height: st.height, sticker: true })
    } catch { Alert.alert(tr('chat.notSent'), tr('chat.attachFailed')) }
  }
  async function pickImageSticker() {
    setStickersOpen(false)
    try {
      const perm = await withSystemDialog(() => ImagePicker.requestMediaLibraryPermissionsAsync())
      if (!perm.granted) { Alert.alert(tr('common.permissionNeeded'), tr('chat.permSticker')); return }
      const r = await withSystemDialog(() => ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], base64: true, quality: 0.8, allowsEditing: true, aspect: [1, 1] }))
      if (r.canceled || !r.assets?.[0]?.base64) return
      const a = r.assets[0]
      const bytes = base64ToBytes(a.base64!)
      if (bytes.length > 2 * 1024 * 1024) { Alert.alert(tr('common.tooLarge'), tr('chat.stickerTooLarge')); return }
      const mime = a.mimeType && ALLOWED_MIME.has(a.mimeType) ? a.mimeType : 'image/png'
      await sendPicked({ bytes, fileName: `sticker_${Date.now()}.png`, mimeType: mime, size: bytes.length, localUri: a.uri, width: a.width, height: a.height, sticker: true })
    } catch { Alert.alert(tr('chat.couldNotOpen'), tr('chat.selectImageFailed')) }
  }

  /**
   * Mic pressed. Bumped by cancel/send, so a hold that ended while the recorder was still getting ready
   * doesn't leave a recording running that nobody is holding.
   */
  const recStart = useRef(0)
  async function startRecording(): Promise<boolean> {
    const token = ++recStart.current
    // Reset before any await: a quick tap (released while we prepare) sets "locked" and must win.
    setRecLocked(false)
    try {
      // Ask only when needed. The system prompt pauses the app on Android: it's marked as ours so the
      // app lock doesn't ask for the fingerprint, and the hold gesture ends under the prompt, so after
      // "Allow" the recording starts hands-free (tap send when done) instead of waiting for a finger.
      let perm = await getRecordingPermissionsAsync()
      let asked = false
      if (!perm.granted) {
        if (!perm.canAskAgain) {
          Alert.alert(tr('common.permissionNeeded'), q('qchat.mic.denied'), [
            { text: q('qchat.cancel'), style: 'cancel' },
            { text: q('qchat.mic.openSettings'), onPress: () => { void Linking.openSettings().catch(() => {}) } }
          ])
          return false
        }
        asked = true
        perm = await withSystemDialog(() => requestRecordingPermissionsAsync())
      }
      if (micStartPlan(perm.granted, asked, token === recStart.current) === 'denied') { Alert.alert(tr('common.permissionNeeded'), tr('chat.permMic')); return false }
      if (micStartPlan(true, asked, token === recStart.current) === 'abort') return false
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true })
      await recorder.prepareToRecordAsync()
      const plan = micStartPlan(true, asked, token === recStart.current)
      if (plan === 'abort') { void playbackMode(); return false }
      recorder.record()
      typingSender.recording()
      setRecording(true)
      setRecPaused(false); setVoicePreview(null); setVoiceOnce(false)
      if (plan === 'handsFree') { setRecLocked(true); toastShort(q('qchat.mic.handsFree')) }
      levelsRef.current = []; setRecLevels([])
      setRecordSecs(0)
      recordTimer.current = setInterval(() => {
        let st: ReturnType<typeof recorder.getStatus> | null = null
        try { st = recorder.getStatus() } catch { st = null }
        if (!st || !st.isRecording) return
        setRecordSecs(Math.floor(st.durationMillis / 1000))
        levelsRef.current.push(dbToLevel(st.metering))
        if (levelsRef.current.length > 6000) levelsRef.current = levelsRef.current.slice(-6000)
        setRecLevels(levelsRef.current.slice(-40))
      }, 100)
      return true
    } catch { Alert.alert(tr('chat.couldNotRecord'), tr('chat.recordFailed')); return false }
  }

  function stopTimer() {
    if (recordTimer.current) { clearInterval(recordTimer.current); recordTimer.current = null }
  }
  // Recording leaves iOS in play-and-record mode, which routes all audio (voice notes too) to the
  // earpiece: switch back to normal playback as soon as the recorder is done.
  const playbackMode = () => setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true }).catch(() => {})
  // Leaving the chat mid-recording: stop the recorder, the seconds counter and the "recording…" signal.
  const recordingRef = useRef(false)
  useEffect(() => { recordingRef.current = recording }, [recording])
  useEffect(() => () => {
    stopTimer()
    if (recordingRef.current) { try { void recorder.stop() } catch { /* ignore */ } void playbackMode() }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  async function cancelRecording() {
    recStart.current++
    stopTimer()
    typingSender.stop()
    setRecording(false); setRecLocked(false); setVoicePreview(null)
    try { await recorder.stop() } catch { /* ignore */ }
    void playbackMode()
  }

  /** Stop the recorder and hand back the file, its length and its waveform. */
  async function finishRecording(): Promise<{ uri: string; durationMs: number; wave: number[] } | null> {
    stopTimer()
    typingSender.stop()
    let durationMs = recordSecs * 1000
    try { durationMs = recorder.getStatus().durationMillis || durationMs } catch { /* keep the timer's value */ }
    await recorder.stop()
    void playbackMode()
    const uri = recorder.uri
    if (!uri) return null
    return { uri, durationMs, wave: packWaveform(levelsRef.current) }
  }
  async function sendVoiceFile(v: { uri: string; durationMs: number; wave: number[] }, once: boolean) {
    const bytes = await new File(v.uri).bytes()
    if (bytes.length === 0) return
    if (bytes.length > MAX_ATTACHMENT_BYTES) { Alert.alert(tr('chat.tooLong'), tr('chat.voiceTooLarge')); return }
    await sendPicked({ bytes, fileName: `voice_${Date.now()}.m4a`, mimeType: 'audio/mp4', size: bytes.length, localUri: v.uri, durationMs: v.durationMs, waveform: v.wave, ...(once ? { viewOnce: true } : {}) })
  }
  async function sendRecording() {
    recStart.current++
    const preview = voicePreview
    const once = voiceOnce
    setRecording(false); setRecLocked(false); setVoicePreview(null); setVoiceOnce(false)
    try {
      const v = preview ?? (await finishRecording())
      if (v) await sendVoiceFile(v, once)
    } catch { Alert.alert(tr('chat.notSent'), tr('chat.voiceNotSent')) }
  }
  async function stopToPreview() {
    try { const v = await finishRecording(); if (v) setVoicePreview(v); else void cancelRecording() } catch { void cancelRecording() }
  }
  function togglePauseRecording() {
    try { if (recPaused) { recorder.record(); setRecPaused(false) } else { recorder.pause(); setRecPaused(true) } } catch { /* ignore */ }
  }
  /** Hold released: very short = it was a tap → keep recording hands-free; otherwise send. */
  function onMicRelease(heldMs: number) {
    if (heldMs < 450) { setRecLocked(true); return }
    // Let go before the recorder had even started (slow phone): nothing to send.
    if (!recordingRef.current) { recStart.current++; typingSender.stop(); return }
    if (recordSecs < 1 && heldMs < 1000) { void cancelRecording(); toastShort(par('par.vn.hold')); return }
    void sendRecording()
  }
  const toastShort = (m: string) => { if (Platform.OS === 'android') ToastAndroid.show(m, ToastAndroid.SHORT) }

  /** 5 Dec (owner icon set): "Audio" in the attach menu — a song or recording from the phone, sent as audio. */
  async function pickDocument(type: string | string[] = '*/*') {
    setAttachOpen(false)
    try {
      const r = await withSystemDialog(() => DocumentPicker.getDocumentAsync({ type, copyToCacheDirectory: true }))
      if (r.canceled || !r.assets?.[0]) return
      const a = r.assets[0]
      // 21 Dec (file/PDF crash: out of memory): a large file is checked from its first 1 MB and sent from disk,
      // never read into memory whole.
      const src = readForSend(a.uri, a.size)
      if (src.size > MAX_ATTACHMENT_BYTES) { Alert.alert(tr('common.tooLarge'), tr('chat.fileTooLarge')); return }
      const unsafe = blockedReason(a.name, a.mimeType, src.head)
      if (unsafe) { Alert.alert(tr('chat.fileBlocked'), unsafe); return }
      const mime = a.mimeType && ALLOWED_MIME.has(a.mimeType) ? a.mimeType : 'application/octet-stream'
      await sendPicked({ bytes: src.bytes ?? (await new File(a.uri).bytes()), ...(src.fileUri ? { fileUri: src.fileUri } : {}), fileName: a.name || `file_${Date.now()}`, mimeType: mime, size: src.size, localUri: a.uri })
    } catch { Alert.alert(tr('chat.couldNotOpen'), tr('chat.selectFileFailed')) }
  }

  // Rich kinds: each sheet closes itself on success; a failure keeps the sheet so the user can retry.
  async function onSendLocation(loc: LocationPayload) {
    try { await sendLocation(key, loc); setLocationOpen(false); scrollEnd() }
    catch (e) { Alert.alert(tr('chat.notSent'), errorMessage(e, tr('common.tryAgainLater'))) }
  }
  async function onSendContactCard(card: ContactPayload) {
    setContactOpen(false)
    try { await sendContactCard(key, card); scrollEnd() }
    catch (e) { Alert.alert(tr('chat.notSent'), errorMessage(e, tr('common.tryAgainLater'))) }
  }
  async function onSendPoll(poll: PollPayload) {
    try { await sendPoll(key, poll); setPollOpen(false); scrollEnd() }
    catch (e) { Alert.alert(tr('chat.notSent'), errorMessage(e, tr('common.tryAgainLater'))) }
  }
  // ---- round 8 actions ----
  /** New event (groups/communities) or the creator's edit of one. */
  async function onEventSubmit(ev: EventBody) {
    const editingMsg = eventForm?.editing
    if (editingMsg?.body.event) {
      const patch = eventPatch(editingMsg.body.event, ev)
      if (Object.keys(patch).length) await useMessageStore.getState().updateEvent(key, editingMsg.id, patch)
      return
    }
    await useMessageStore.getState().sendEvent(key, ev)
    scrollEnd()
  }
  async function onRemindAt(m: ChatMessage, at: Date) {
    setReminderFor(null)
    try {
      await remindAboutMessage(key, m.id, at, name, previewOf(tr, m))
      toast(r8('r8.rem.set', { when: at.toLocaleString(locale, { weekday: 'short', hour: 'numeric', minute: '2-digit' }) }))
    } catch (e) { Alert.alert(r8('r8.rem.action'), errorMessage(e, r8('r8.rem.failed'))) }
  }
  /** Voice note → text, on this phone. */
  async function startTranscribe(m: ChatMessage) {
    if (transcriptionBusy()) { toast(r8('r8.tx.busy')); if (Platform.OS !== 'android') Alert.alert(r8('r8.tx.busy')); return }
    try {
      const tid = m.body.transferId
      const uri = m.localUri ?? (tid ? localUriIfExists(tid, m.body.fileName) ?? await fetchAndKeep(tid, m.body.fileName, m.body.mimeType) : null)
      if (!uri) throw new Error('gone')
      await transcribeVoiceNote(m.id, uri)
    } catch { Alert.alert(r8('r8.tx.failed')) }
  }
  /** A recorded round video → encrypted attachment with videoNote=true (contract §7). */
  async function sendVideoNote(v: { uri: string; durationMs: number }) {
    setVideoNoteOpen(false)
    try {
      const bytes = await new File(v.uri).bytes()
      if (bytes.length === 0) return
      if (bytes.length > MAX_ATTACHMENT_BYTES) { Alert.alert(tr('common.tooLarge'), w8('w8.video.tooLarge')); return }
      await sendPicked({ bytes, fileName: `videonote_${v.durationMs}_${bytes.length}.mp4`, mimeType: 'video/mp4', size: bytes.length, localUri: v.uri, durationMs: v.durationMs, width: 480, height: 480, videoNote: true })
    } catch { Alert.alert(tr('chat.notSent'), r8('r8.vn.failed')) }
  }
  /** Search by date: jump to the first message on or after that day. */
  function jumpToDate(d: Date) {
    const target = firstOnOrAfter(messages, d)
    if (!target) { toast(r8('r8.sd.none')); if (Platform.OS !== 'android') Alert.alert(r8('r8.sd.none')); return }
    jumpTo(target)
  }
  const unreadForSummary = useMemo(() => messages.filter((m) => unreadAtOpen.has(m.id)), [messages, unreadAtOpen])
  const showSummary = !summaryHidden && !business && shouldOfferSummary(unreadAtOpen.size, privacyOn)
  const openChatWith = (userId: string) => router.push({ pathname: '/chat/[id]', params: { id: userId, kind: 'direct' } })

  /** Forward one message to one chat, keeping its kind (a file forwards as the file itself). */
  async function forwardOne(msg: ChatMessage, target: ForwardTarget) {
    const to = target.kind === 'group' ? groupKey(target.id) : directKey(target.id)
    const hops = nextForwardScore(msg.body)
    // 3 Dec: record who started it (server-side, admins only) and carry the origin id inside the message.
    const forwardOrigin = await traceForward(msg, myId, target, hops)
    const fw = { forwarded: true, forwardScore: hops, ...(forwardOrigin ? { forwardOrigin } : {}) }
    const rich = richKindOf(msg.body)
    if (rich === 'location') await sendLocation(to, msg.body.location!, fw)
    else if (rich === 'contact') await sendContactCard(to, msg.body.contact!, fw)
    else if (rich === 'poll') await sendPoll(to, msg.body.poll!, fw)
    else if (msg.body.transferId) {
      // Take the copy kept on this phone (fetching it once if needed) and send it as a new attachment.
      const tid = msg.body.transferId
      const uri = msg.localUri ?? localUriIfExists(tid, msg.body.fileName) ?? await fetchAndKeep(tid, msg.body.fileName, msg.body.mimeType)
      const bytes = await new File(uri).bytes()
      await sendAttachment(to, { bytes, fileName: msg.body.fileName ?? 'file', mimeType: msg.body.mimeType ?? 'application/octet-stream', size: bytes.length, caption: msg.body.text, localUri: uri, width: msg.body.width, height: msg.body.height, durationMs: msg.body.durationMs, sticker: msg.body.sticker, ...fw })
    }
    else if (target.kind === 'group') await sendGroup(target.id, msg.body.text ?? previewOf(tr, msg), fw)
    else await sendDirect(target.id, msg.body.text ?? previewOf(tr, msg), fw)
  }

  async function onForwardTargets(targets: ForwardTarget[]) {
    const msgs = [...(forwarding ?? [])].sort((a, b) => a.sentAt.localeCompare(b.sentAt))
    setForwarding(null)
    setSelected([])
    if (!msgs.length || !targets.length) return
    // 4 Dec (EXI-SIP): "Check before you forward" for widely spread texts, unsafe links or scam wording.
    if (!(await confirmForward(msgs.map((m) => m.body.text)))) return
    try {
      for (const target of targets) for (const m of msgs) await forwardOne(m, target)
    } catch (e) { Alert.alert(tr('chat.notSent'), forwardRefusalText(e) ?? errorMessage(e, fx('fxc.forwardFailed'))); return }
    if (targets.length === 1) router.replace({ pathname: '/chat/[id]', params: { id: targets[0].id, kind: targets[0].kind } })
    else toast(par('par.send'))
  }

  // ---- WhatsApp parity: copy, star, pin, select, jump, search, drafts, mentions, link previews ----
  const toast = (msg: string) => { if (Platform.OS === 'android') ToastAndroid.show(msg, ToastAndroid.SHORT) }
  const starredIds = extras.starred[key] ?? []
  const byTime = (ids: string[]) => messages.filter((m) => ids.includes(m.id))
  function copyMessages(ms: ChatMessage[]) {
    const withText = ms.filter((m) => !!m.body.text && !m.deleted)
    if (!withText.length) return
    const out = withText.length === 1 ? withText[0].body.text! : withText.map((m) => `[${clockTime(m.sentAt)}] ${m.fromMe ? tr('common.you') : (isGroup ? nameOfUser(m.senderId) : name)}: ${m.body.text}`).join('\n')
    void Clipboard.setStringAsync(out).then(() => toast(par('par.copied')))
  }
  function toggleStars(ids: string[]) {
    const all = ids.every((x) => starredIds.includes(x))
    if (all) extras.unstarAll(key, ids)
    else for (const x of ids) if (!starredIds.includes(x)) extras.toggleStar(key, x)
  }
  const pinned = useMemo(() => messages.filter((m) => m.pinnedAt && !m.deleted).sort((a, b) => (b.pinnedAt ?? '').localeCompare(a.pinnedAt ?? '')).slice(0, 3), [messages])
  function togglePin(m: ChatMessage) {
    const on = !m.pinnedAt
    const run = () => { void useMessageStore.getState().pinMessage(key, m.id, on).catch((e) => Alert.alert(tr('chat.failed'), errorMessage(e, tr('common.tryAgainLater')))) }
    if (on && pinned.length >= 3) {
      const oldest = pinned[pinned.length - 1]
      void useMessageStore.getState().pinMessage(key, oldest.id, false).catch(() => {})
      toast(par('par.pinLimit'))
    }
    run()
  }
  function confirmDeleteMany(ids: string[]) {
    const ms = byTime(ids)
    if (!ms.length) { setSelected([]); return }
    const { everyone } = deleteChoices(ms, Date.now())
    // One at a time (each is its own encrypted "delete" to every device), and say if any didn't go through -
    // they stay visible rather than silently coming back.
    const deleteAllForEveryone = async () => {
      setSelected([])
      let failed = 0
      for (const m of ms) { try { await deleteMessage(key, m.id) } catch { failed++ } }
      if (failed) Alert.alert(fx('fxc.deleteFailed'), s12('sel12.someFailed').replace('{n}', String(failed)))
    }
    Alert.alert(ms.length === 1 ? s12('sel12.deleteOne') : par('par.deleteSelected', { n: ms.length }), undefined, [
      ...(everyone ? [{ text: u('ui.deleteForEveryone'), style: 'destructive' as const, onPress: () => { void deleteAllForEveryone() } }] : []),
      { text: par('par.deleteForMe'), style: 'destructive' as const, onPress: () => { setSelected([]); hideForMe(key, ms.map((m) => m.id)) } },
      { text: u('ui.cancel'), style: 'cancel' as const }
    ], { cancelable: true })
  }
  /** Scroll to a message and flash it (reply quotes, pinned bar, search, starred list). */
  function jumpTo(mid: string) {
    if (mid.startsWith('status:')) return // a reply to a status quotes it; the status itself isn't in the chat
    mid = albums.headOf.get(mid) ?? mid // an item inside an album: go to the album
    const idx = listData.findIndex((m) => m.id === mid)
    if (idx === -1) { toast(par('par.messageGone')); if (Platform.OS !== 'android') Alert.alert(par('par.messageGone')); return }
    atLatest.current = false
    stayAtLatest.current = false
    listRef.current?.scrollToIndex({ index: idx, animated: true, viewPosition: 0.4 })
    setHighlightId(mid)
    setTimeout(() => setHighlightId((h) => (h === mid ? null : h)), 1600)
  }
  // Opened from the starred list / a notification with ?msg=<id>: jump there once the list is drawn.
  const { msg: jumpParam } = useLocalSearchParams<{ msg?: string }>()
  // 4 Dec (owner): unread messages → open at the first one, under "N unread messages" (WhatsApp). Decided once,
  // from what was unread when the chat opened; nothing unread → the latest message as before.
  const o4 = useO4T()
  const [unreadStart] = useState(() => firstUnread(listData, unreadAtOpen))
  const unreadJumped = useRef(false)
  useEffect(() => {
    if (unreadJumped.current || !unlocked) return
    unreadJumped.current = true
    if (!shouldJumpToUnread(unreadStart, !!jumpParam)) return
    atLatest.current = false
    stayAtLatest.current = false
    const h = setTimeout(() => {
      const idx = listData.findIndex((m) => m.id === unreadStart!.id)
      if (idx >= 0) listRef.current?.scrollToIndex({ index: idx, animated: false, viewPosition: 0.9 })
    }, 350)
    return () => clearTimeout(h)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [unlocked])
  useEffect(() => {
    if (!jumpParam || !unlocked) return
    const h = setTimeout(() => jumpTo(jumpParam), 400)
    return () => clearTimeout(h)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [jumpParam, unlocked])
  const matches = useMemo(() => (searchOpen ? searchMessages(messages, searchQ) : []), [searchOpen, searchQ, messages])
  // Typing a search jumps to the newest match (WhatsApp searches upwards from the bottom).
  function onSearchQuery(q: string) {
    setSearchQ(q)
    const found = searchMessages(messages, q)
    if (found.length) { setSearchIdx(found.length - 1); jumpTo(found[found.length - 1]) }
  }
  const stepSearch = (d: number) => { if (!matches.length) return; const n = Math.max(0, Math.min(matches.length - 1, searchIdx + d)); setSearchIdx(n); jumpTo(matches[n]) }
  // Android back: leave selection / search first.
  useEffect(() => {
    if (!selectMode && !searchOpen) return
    const sub = BackHandler.addEventListener('hardwareBackPress', () => { if (selectMode) setSelected([]); else setSearchOpen(false); return true })
    return () => sub.remove()
  }, [selectMode, searchOpen])
  // Save the draft as you type (not while editing an old message); sending clears it.
  useEffect(() => {
    if (editing) return
    const h = setTimeout(() => useChatExtras.getState().setDraft(key, text), 350)
    return () => clearTimeout(h)
  }, [text, editing, key])
  // Group @mentions
  const memberList = useQuery({ queryKey: ['group', id, 'members'], queryFn: () => groupsApi.members(id!), enabled: isGroup && !!id, staleTime: 60_000 })
  // "Anil, Ravi, +91…, You" under the group name (saved names first), like WhatsApp.
  const memberLine = useGroupMemberLine(isGroup ? id : null)
  const mentionable = useMemo(() => (memberList.data ?? []).filter((m) => m.userId !== myId).map((m) => ({ userId: m.userId, name: contactsById.get(m.userId)?.alias || pbNames[m.userId] || m.displayName || tr('common.exiUser') })), [memberList.data, myId, contactsById, pbNames, tr])
  const mentionQ = isGroup && !editing ? activeMentionQuery(text, caret) : null
  function pickMention(m: { userId: string; name: string }) {
    if (!mentionQ) return
    const r = insertMention(text, mentionQ.start, caret, m.name)
    setText(r.text); selection.current = { start: r.caret, end: r.caret }; setForcedSel({ start: r.caret, end: r.caret }); setCaret(r.caret)
    setMentionPicked((p) => (p.some((x) => x.userId === m.userId) ? p : [...p, m]))
  }
  function pickMentionAll() {
    if (!mentionQ) return
    const r = insertMention(text, mentionQ.start, caret, 'All')
    setText(r.text); selection.current = { start: r.caret, end: r.caret }; setForcedSel({ start: r.caret, end: r.caret }); setCaret(r.caret)
  }
  const me = useMe()
  const myLabel = me.data?.displayName ?? ''
  const mentionNamesFor = (m: ChatMessage): string[] | undefined => {
    if (!m.body.mentions?.length && !m.body.mentionAll) return undefined
    // "@Swetha" and "@All" are highlighted (row 127).
    return highlightNames(m.body.mentionLabels, m.body.mentions, (uid) => (uid === myId ? myLabel : nameOfUser(uid)), !!m.body.mentionAll)
  }
  // 17 Dec (TC24): "@Swetha Exi" (the sender's name for her) reads as this phone's name for her.
  const mentionTextFor = (m: ChatMessage): string | undefined =>
    m.body.text && m.body.mentions?.length && m.body.mentionLabels?.length
      ? localizeMentions(m.body.text, m.body.mentionLabels, m.body.mentions, (uid) => (uid === myId ? myLabel : nameOfUser(uid)))
      : undefined
  /**
   * 22 Dec (owner: link previews not working): the preview to send with this text. A link sent before its
   * preview had loaded used to go out bare; now Send waits for it (briefly). Dismissed previews stay off.
   */
  async function linkToSend(value: string): Promise<LinkMeta | undefined> {
    if (!linkPreviewsOn) return undefined
    const url = findUrls(value)[0]
    if (!url || url === linkDismissed) return undefined
    const meta = linkPv?.url === url && linkPv.meta ? linkPv.meta : await previewForSend(url, 2500)
    return linkForSend(meta, utf8Length(value))
  }
  // Link preview while typing (built on this phone; travels inside the encrypted message).
  const firstUrl = editing || !linkPreviewsOn ? undefined : findUrls(text)[0]
  useEffect(() => {
    if (!firstUrl || firstUrl === linkDismissed) return
    if (linkPv?.url === firstUrl) return
    let alive = true
    const h = setTimeout(() => { void fetchLinkPreview(firstUrl).then((meta) => { if (alive) setLinkPv({ url: firstUrl, meta }) }) }, 600)
    return () => { alive = false; clearTimeout(h) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [firstUrl, linkDismissed])
  // 28 Dec (owner: "it feels like a bug"): only for people who turned on Show security notifications (WhatsApp: off by default).
  const showSecurity = useAppPrefs((s) => s.showSecurityNotices)
  const keyChangedAt = useKeyChangedAt(isGroup || !showSecurity ? null : id)

  return (
    <Screen edges={['top', 'bottom']}>
      {selectMode ? (<>
        <SelectionHeader count={selected.length} allStarred={selected.every((x) => starredIds.includes(x))} canCopy={byTime(selected).some((m) => !!m.body.text && !m.deleted)}
          onClose={() => setSelected([])}
          onStar={() => { toggleStars(selected); setSelected([]) }}
          onCopy={() => { copyMessages(byTime(selected)); setSelected([]) }}
          onForward={() => { const ms = byTime(selected).filter((m) => !m.deleted && !m.undecryptable && !m.body.viewOnce); if (ms.length) setForwarding(ms); else toast(par('par.vo.cantForward')) }}
          onDelete={() => confirmDeleteMany(selected)}
          onReply={() => { const m = byTime(selected)[0]; setSelected([]); if (m && hasActions(m)) startReply(m) }}
          onMore={() => { const m = byTime(selected)[0]; if (m && hasActions(m)) { setSelected([]); setSheetAt(Date.now()); setSheetFor(m) } }}
          moreLabel={s12('sel12.more')} />
        {/* One message selected: the quick reactions, like WhatsApp's bar above a long-pressed message. */}
        {selected.length === 1 && (() => { const m = byTime(selected)[0]; return m && hasActions(m) && !m.undecryptable ? (
          <Row style={{ justifyContent: 'center', gap: 6, paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: t.colors.border, backgroundColor: t.colors.glass }}>
            {QUICK_REACTIONS.map((e) => (
              <Pressable key={e} onPress={() => { setSelected([]); void addReaction(key, m.id, e).catch((err) => Alert.alert(fx('fxc.reactFailed'), errorMessage(err, tr('common.tryAgainLater')))) }}
                accessibilityRole="button" accessibilityLabel={e} hitSlop={4} style={({ pressed }) => [{ width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' }, pressed && { backgroundColor: t.colors.surfaceAlt }]}>
                <Txt style={{ fontSize: 26, lineHeight: 34, textAlign: 'center' }}>{e}</Txt>
              </Pressable>
            ))}
            <Pressable onPress={() => { setSelected([]); setEmojiPickerFor(m) }} accessibilityRole="button" accessibilityLabel={par('par.moreEmoji')}
              style={({ pressed }) => [{ width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: t.colors.surfaceAlt }, pressed && { opacity: 0.7 }]}>
              <Ionicons name="add" size={22} color={t.colors.textMuted} />
            </Pressable>
          </Row>
        ) : null })()}
      </>
      ) : searchOpen ? (
        <ChatSearchHeader query={searchQ} onQuery={onSearchQuery} index={searchIdx} total={matches.length} onPrev={() => stepSearch(-1)} onNext={() => stepSearch(1)} onClose={() => { setSearchOpen(false); setSearchQ('') }} onDate={() => setDatePickOpen(true)} dateLabel={r8('r8.sd.button')} />
      ) : (
      <Row style={{ paddingLeft: 6, paddingRight: t.spacing.md, paddingVertical: t.spacing.sm, gap: 6, backgroundColor: t.colors.glass, borderBottomWidth: 1, borderBottomColor: t.colors.border }}>
        <IconButton name="chevron-back" size={26} onPress={() => router.back()} />
        <Pressable onPress={() => router.push(isGroup ? { pathname: '/group/[id]', params: { id: id! } } : { pathname: '/contact/[id]', params: { id: id! } })} style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          {isGroup
            ? <GroupAvatar groupId={id!} size={40} avatarUpdatedAt={group.data?.avatarUpdatedAt} />
            : <PeerAvatar name={name} id={id!} size={40} />}
          <View style={{ flex: 1 }}>
            <Row gap={4}><Txt weight="700" size="lg" numberOfLines={1} style={{ flexShrink: 1 }}>{name}</Txt>{!isGroup && (business?.verified ? <VerifiedBadge size={BADGE_SIZE.header} /> : <VerifiedMark userId={id} size={BADGE_SIZE.header} />)}</Row>
            {typingText
              ? <Txt size="xs" weight="600" color={t.colors.primary} numberOfLines={1}>{typingText}</Txt>
              : <Txt size="xs" muted numberOfLines={1}>{isGroup ? (onlineMembersLine(groupPresence.data, nameOfUser, px('px.online')) || memberLine || (group.data ? `${group.data.memberCount} ${u('ui.members')}` : tr('chat.groupInfo'))) : (presenceText ?? tr('chat.contactInfo'))}</Txt>}
          </View>
        </Pressable>
        {!!business && business.verified && <IconButton name="storefront-outline" size={22} color={t.colors.primary} label={bizT('biz.shop')} onPress={() => router.push({ pathname: '/shop/[handle]', params: { handle: business.handle } })} />}
        {business || isSelf ? null : !isGroup ? <>
          <IconButton name="call-outline" size={22} color={t.colors.primary} onPress={() => startCall(id!, 'AUDIO')} />
          {FEATURES.videoCalls && <IconButton name="videocam-outline" size={23} color={t.colors.primary} onPress={() => startCall(id!, 'VIDEO')} />}
        </> : <>
          <IconButton name="call-outline" size={22} color={t.colors.primary} onPress={() => startGroupCall(id!, 'AUDIO')} />
          {FEATURES.videoCalls && <IconButton name="videocam-outline" size={23} color={t.colors.primary} onPress={() => startGroupCall(id!, 'VIDEO')} />}
        </>}
        <View ref={menuBtnRef} collapsable={false}><IconButton name="ellipsis-vertical" size={22} onPress={openMenu} /></View>
      </Row>
      )}
      {isGroup && !!ongoingCall.data?.id && ongoingCall.data.state === 'ACTIVE' && callPhase === 'idle' && (
        <Pressable onPress={() => joinGroupCall(ongoingCall.data!.id, id!, ongoingCall.data!.media)} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14, paddingVertical: 10, backgroundColor: FEATURE.calls }}>
          <Ionicons name={ongoingCall.data.media === 'VIDEO' ? 'videocam' : 'call'} size={18} color="#fff" />
          <Txt weight="700" color="#fff" style={{ flex: 1 }}>{tr('chat.groupCallOngoing')} · {ongoingCall.data.presentCount}</Txt>
          <View style={{ backgroundColor: 'rgba(255,255,255,0.25)', borderRadius: 12, paddingHorizontal: 12, paddingVertical: 5 }}><Txt weight="700" color="#fff">{tr('chat.join')}</Txt></View>
        </Pressable>
      )}

      <Modal visible={menuOpen} transparent animationType="fade" statusBarTranslucent onRequestClose={() => setMenuOpen(false)}>
        <Pressable onPress={() => setMenuOpen(false)} style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.08)' }}>
          <View style={{ position: 'absolute', top: menuTop, right: 8, width: 228, maxHeight: Math.round(menuWinH * 0.5), backgroundColor: t.colors.card, borderRadius: 14, borderWidth: 1, borderColor: t.colors.border, paddingVertical: 4, shadowColor: '#000', shadowOpacity: 0.25, shadowRadius: 12, shadowOffset: { width: 0, height: 4 }, elevation: 8, overflow: 'hidden' }}>
            <ScrollView bounces={false} showsVerticalScrollIndicator={menuItems.length > 9}>
              {menuItems.map((it) => (
                <Pressable key={it.label} onPress={() => { setMenuOpen(false); setTimeout(it.onPress, 80) }} style={({ pressed }) => [{ paddingHorizontal: 14, paddingVertical: 9 }, pressed && { backgroundColor: t.colors.surfaceAlt }]}>
                  <Row gap={12}>
                    {it.icon === 'broom' ? <BroomIcon size={18} color={it.color ?? t.colors.text} /> : <Ionicons name={it.icon} size={18} color={it.color ?? t.colors.text} />}
                    <Txt size="sm" weight="600" color={it.color} numberOfLines={1} style={{ flexShrink: 1 }}>{it.label}</Txt>
                  </Row>
                </Pressable>
              ))}
            </ScrollView>
          </View>
        </Pressable>
      </Modal>

      {ttl > 0 && (
        <Pressable onPress={menuDisappearing} style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: 6, backgroundColor: t.colors.surfaceAlt }}>
          <Ionicons name="timer-outline" size={14} color={t.colors.textMuted} />
          <Txt size="xs" muted>{tr('chat.disappearAfter')} {disappearText(ttl).toLowerCase()}</Txt>
        </Pressable>
      )}
      {unlocked && !selectMode && !searchOpen && <PinnedBar pinned={pinned} preview={(m) => previewOf(tr, m)} onJump={(m) => jumpTo(m.id)} onUnpin={togglePin} />}
      {unlocked && !selectMode && !searchOpen && showSummary && <SummaryBanner unread={unreadForSummary} nameOf={(uid) => (isGroup ? nameOfUser(uid) : name)} onDismiss={() => setSummaryHidden(true)} />}
      {!unlocked && (
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12, padding: 32 }}>
          <Ionicons name="lock-closed" size={48} color={t.colors.textFaint} />
          <Txt weight="700">{tr('chat.locked')}</Txt>
          <Txt size="sm" muted style={{ textAlign: 'center' }}>{tr('chat.lockedHint')}</Txt>
          <Pressable onPress={() => authenticateForChat(name).then((ok) => { if (ok) setUnlockedFor(key) })} style={{ borderRadius: 14, overflow: 'hidden' }}>
            <LinearGradient colors={t.colors.accentGradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={{ paddingHorizontal: 20, paddingVertical: 11 }}><Txt weight="700" color="#fff">{tr('chat.unlock')}</Txt></LinearGradient>
          </Pressable>
        </View>
      )}
      {/* iOS: KeyboardAvoidingView. Android: edge-to-edge (Android 15+) no longer resizes the window, so the
          container pads itself by exactly the part the keyboard covers (0 when the window does resize). */}
      {unlocked && <View ref={kbRef} onLayout={kb.onLayout} style={{ flex: 1, paddingBottom: kb.inset }}><KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} enabled={Platform.OS === 'ios'} style={{ flex: 1 }} keyboardVerticalOffset={8}>
        <View style={{ flex: 1 }}>
          {/* Wallpaper sits behind the list only; header and composer keep the theme background. */}
          <WallpaperLayer wallpaper={wallpaper} />
          <FlatList
            ref={listRef}
            data={listData}
            inverted
            keyExtractor={(m) => m.id}
            style={{ flex: 1 }}
            contentContainerStyle={{ padding: t.spacing.md, gap: 6 }}
            onScroll={onListScroll}
            onScrollBeginDrag={() => { dragging.current = true }}
            onScrollEndDrag={onUserScrollEnd}
            onMomentumScrollEnd={onUserScrollEnd}
            onContentSizeChange={onListContentSize}
            scrollEventThrottle={100}
            // A new message keeps the person where they are when they've scrolled up, and comes into view when
            // they're at the latest one. Android crashes natively when this is set on an empty list (a
            // brand-new group/chat), so only enable it once there are messages.
            maintainVisibleContentPosition={messages.length > 0 ? { minIndexForVisible: 0, autoscrollToTopThreshold: AT_LATEST_PX } : undefined}
            onScrollToIndexFailed={(info) => {
              listRef.current?.scrollToOffset({ offset: info.averageItemLength * info.index, animated: false })
              setTimeout(() => listRef.current?.scrollToIndex({ index: info.index, animated: true, viewPosition: 0.4 }), 250)
            }}
            // Taps, long presses and swipes on messages work while the keyboard is up (by default the list
            // swallowed the first touch just to close the keyboard, so long-press / swipe-to-reply did nothing).
            keyboardShouldPersistTaps="handled"
            renderItem={({ item, index }) => (
              <View collapsable={false}>
              {/* Date chip ("Today", "Yesterday", "24 Oct") whenever the calendar day changes. */}
              {dayKey(item.sentAt) !== dayKey(previousOf(listData, index)?.sentAt) && !!dayKey(item.sentAt) && (
                <View style={{ alignSelf: 'center', marginVertical: 8, paddingHorizontal: 12, paddingVertical: 5, borderRadius: 12, backgroundColor: onWallpaper ? pill.bg : t.colors.surface, borderWidth: onWallpaper ? 0 : 1, borderColor: t.colors.border }}>
                  <Txt size="xs" weight="600" color={onWallpaper ? pill.text : t.colors.textMuted}>{dayChipLabel(item.sentAt, u, locale)}</Txt>
                </View>
              )}
              {!!unreadStart && (albums.headOf.get(unreadStart.id) ?? unreadStart.id) === item.id && unreadAtOpen.size > 0 && (
                <View accessibilityRole="header" style={{ alignSelf: 'stretch', alignItems: 'center', marginVertical: 8, paddingVertical: 5, borderRadius: 8, backgroundColor: onWallpaper ? pill.bg : t.colors.surface }}>
                  <Txt size="xs" weight="700" color={onWallpaper ? pill.text : t.colors.primary}>{unreadAtOpen.size === 1 ? o4('o4.unread.one') : o4('o4.unread.many', { n: unreadAtOpen.size })}</Txt>
                </View>
              )}
              {isCallCardId(item.id) ? (callCards.byId.get(item.id) ? <CallCardRow card={callCards.byId.get(item.id)!} onWallpaper={onWallpaper} onPress={() => { const cc = callCards.byId.get(item.id)!; if (isGroup) startGroupCall(id!, cc.media); else if (!business && !isSelf) startCall(id!, cc.media) }}
                onRecord={isGroup || business || isSelf ? undefined : (mode) => { if (mode === 'videonote') setVideoNoteOpen(true); else void startRecording().then((ok) => { if (ok) setRecLocked(true) }) }} /> : null) : isMembershipMessage(item) ? <MembershipLine msg={item} nameOf={nameOfUser} bg={onWallpaper ? pill.bg : undefined} color={onWallpaper ? pill.text : undefined} /> : item.body.kind === 'system' ? (isTimerSystem(item.body.system)
                ? <TimerSystemLine msg={item} nameOf={nameOfUser} bg={onWallpaper ? pill.bg : undefined} color={onWallpaper ? pill.text : undefined} onPress={business ? undefined : menuDisappearing} />
                : <SystemLine msg={item} nameOf={nameOfUser} bg={onWallpaper ? pill.bg : undefined} color={onWallpaper ? pill.text : undefined} />) : (
              <Pressable disabled={!selectMode} onPress={() => (albums.byHead.has(item.id) ? toggleMany(albums.byHead.get(item.id)!) : toggleSelected(item.id))} onLongPress={() => (albums.byHead.has(item.id) ? toggleMany(albums.byHead.get(item.id)!) : toggleSelected(item.id))}
                accessibilityState={selectMode ? { selected: selected.includes(item.id) } : undefined}
                style={{ marginHorizontal: -t.spacing.md, paddingHorizontal: t.spacing.md, backgroundColor: selected.includes(item.id) || highlightId === item.id ? t.colors.accentSoft : undefined, borderRadius: 4 }}>
              <View pointerEvents={selectMode ? 'none' : 'auto'}>
              <SwipeToReply enabled={!item.deleted && !item.undecryptable && !selectMode} onReply={() => startReply(item)}>
              {albums.byHead.has(item.id) ? (
                <AlbumBubble
                  items={albums.byHead.get(item.id)!.map((mid) => rows.find((r) => r.id === mid)).filter((m): m is ChatMessage => !!m)}
                  showSender={isGroup && !item.fromMe}
                  onWallpaper={onWallpaper}
                  who={item.fromMe ? undefined : nameOfUser(item.senderId)}
                  onLongPress={() => { const ids = albums.byHead.get(item.id)!; if (canSelect(item)) { Keyboard.dismiss(); setSelected(ids) } }}
                  onForward={() => setForwarding(albums.byHead.get(item.id)!.map((mid) => rows.find((r) => r.id === mid)).filter((m): m is ChatMessage => !!m && !m.deleted && !m.undecryptable))}
                />
              ) : (
              <Bubble
                msg={item}
                convKey={key}
                fromContact={item.fromMe || contactsById.has(item.senderId) || item.senderId === OFFICIAL_ACCOUNT_ID}
                showSender={isGroup && !item.fromMe}
                onMessageUser={openChatWith}
                starred={starredIds.includes(item.id)}
                mentionNames={mentionNamesFor(item)}
                mentionText={mentionTextFor(item)}
                highlight={searchOpen ? searchQ : undefined}
                onReplyJump={jumpTo}
                // 12 Dec (owner: "multiple messages are not able to delete like WhatsApp"): a long press SELECTS the
                // message, like WhatsApp; tap more messages to add them. Reply / react / edit / info are in the bar.
                onLongPress={() => {
                  if (item.body.sticker && !item.deleted && !item.undecryptable) { void openStickerSheet(item); return }
                  if (canSelect(item)) { Keyboard.dismiss(); setSelected([item.id]) }
                }}
                onToggleReaction={(emoji) => addReaction(key, item.id, emoji)}
                onShowReactions={() => setReactionsFor(item.id)}
                onRetry={() => retryMessage(key, item.id).catch((e) => Alert.alert(tr('chat.stillNotDelivered'), errorMessage(e, tr('common.tryAgainLater'))))}
                myId={myId}
                onWallpaper={onWallpaper}
                pillBg={pill.bg}
                pillText={pill.text}
                nameOf={nameOfUser}
                onEditEvent={(m) => setEventForm({ editing: m })}
                onReport={!business && !isSelf ? () => { if (isGroup && !item.fromMe && item.senderId) setReportMsg(item); else setReportOpen(true) } : undefined}
              />
              )}
              </SwipeToReply>
              </View>
              </Pressable>
              )}
              {isGroup && item.id === lastOwnId && !selectMode && (() => {
                const line = seenByLine(item.receipts, myId, nameOfUser, group.data ? group.data.memberCount - 1 : undefined,
                  { seenBy: t7('t7.seen.by'), everyone: t7('t7.seen.everyone'), more: t7('t7.seen.more') })
                return line ? (
                  <Pressable onPress={() => setInfoFor(item.id)} accessibilityRole="button" hitSlop={6}
                    style={{ alignSelf: 'flex-end', flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 2, paddingHorizontal: 8, paddingVertical: 2, borderRadius: 10, backgroundColor: onWallpaper ? pill.bg : undefined }}>
                    <Ionicons name="eye-outline" size={13} color={onWallpaper ? pill.text : t.colors.textMuted} />
                    <Txt size="xs" weight="600" color={onWallpaper ? pill.text : t.colors.textMuted} numberOfLines={1}>{line}</Txt>
                  </Pressable>
                ) : null
              })()}
              </View>
            )}
            // Inverted list: the header is drawn at the bottom (typing, key change), the footer at the top (banners).
            ListHeaderComponent={<>
              {typingOverlay ? <View style={{ height: TYPING_OVERLAY_SPACE }} /> : null}
              {keyChangedAt ? <SecurityNotice name={name} onVerify={() => router.push({ pathname: '/verify/[id]', params: { id: id! } })} onDismiss={() => useKeyWatch.getState().dismiss(id!)} /> : null}
            </>}
            ListFooterComponent={<>{!isGroup && !isSelf && !business && !isOfficial && !!id && <SenderRiskBanner userId={id} isContact={contactById.has(id) || isOfficial} />}{showUnknownCard && <UnknownSenderCard userId={id!} number={peerPhone} onContinue={() => setUnknownDismissed(true)}
              onAdd={() => router.push({ pathname: '/contact/save', params: { mode: 'add', userId: id!, phones: JSON.stringify(peerPhone ? [peerPhone] : []) } } as never)}
              onBlock={menuBlock} onSafety={() => router.push({ pathname: '/restrict/[id]', params: { id: id! } })} />}{business ? <BusinessNotice name={business.displayName} verified={business.verified} available={business.available} entry={business} /> :
              <Pressable onPress={() => router.push(isGroup ? ('/settings' as never) : ({ pathname: '/verify/[id]', params: { id: id! } } as never))}
                style={{ alignSelf: 'center', maxWidth: '92%', flexDirection: 'row', gap: 8, alignItems: 'flex-start', backgroundColor: onWallpaper ? pill.bg : t.colors.accentSoft, borderRadius: 14, paddingHorizontal: 12, paddingVertical: 8, marginBottom: 8 }}>
                <Ionicons name="lock-closed" size={13} color={onWallpaper ? pill.text : t.colors.primary} style={{ marginTop: 3 }} />
                <Txt size="xs" color={onWallpaper ? pill.text : t.dark ? '#D8CCFF' : '#4C3BB3'} style={{ flexShrink: 1, textAlign: 'center' }}>{tr('chat.e2eBanner')}</Txt>
              </Pressable>
            }</>}
            ListEmptyComponent={
              // 2 Dec: React Native already turns an inverted list's empty view the right way up (our own flip made it upside down).
              // 28 Dec (tester row 11): still loading (e.g. opened from a notification at launch) → a spinner, never a
              // flash of "No messages yet" before the conversation appears.
              <View collapsable={false} style={{ paddingTop: 40, alignItems: 'center' }}>
                {!messagesLoaded
                  ? <ActivityIndicator color={onWallpaper ? pill.text : t.colors.primary}accessibilityRole="progressbar" />
                  : onWallpaper
                  ? <View style={{ backgroundColor: pill.bg, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 6 }}><Txt size="sm" color={pill.text}>{tr('chat.sayHello')}</Txt></View>
                  : <Txt faint>{tr('chat.sayHello')}</Txt>}
              </View>
            }
          />
          <TypingOverlay state={typingOverlay} onWallpaper={onWallpaper} pillBg={pill.bg} pillText={pill.text} />
          <JumpToLatestButton visible={farFromEnd && !selectMode} count={newSinceAway} onPress={jumpToLatest} />
          <UndoSnackbar chatKey={key} />
        </View>

        <ScheduledBanner chatKey={key} onOpen={() => setScheduledListOpen(true)} />
        {isOfficial ? <OfficialOnlyNotice /> : sendLocked ? <AdminsOnlyNotice /> : isBlocked ? <BlockedContactNotice onDeleteChat={deleteThisChat} onUnblock={menuBlock} /> : <>
        {!!replyingTo && !editing && (
          <ReplyComposerBar msg={replyingTo} who={replyingTo.fromMe ? rc23('rc23.reply.yourself') : (isGroup ? nameOfUser(replyingTo.senderId) : name)} fallback={previewOf(tr, replyingTo)} onClose={() => setReplyingTo(null)} />
        )}
        {!!editing && (
          <Row style={{ paddingHorizontal: t.spacing.md, paddingVertical: 8, gap: 8, borderTopWidth: 1, borderTopColor: t.colors.border, backgroundColor: t.colors.surface }}>
            <View style={{ width: 3, alignSelf: 'stretch', borderRadius: 2, backgroundColor: t.colors.primary }} />
            <View style={{ flex: 1 }}>
              <Txt size="xs" weight="700" color={t.colors.primary}>{editing ? tr('chat.editing') : `${tr('chat.replyingTo')} ${replyingTo?.fromMe ? tr('chat.yourself') : name}`}</Txt>
              <Txt size="sm" muted numberOfLines={1}>{previewOf(tr, (editing ?? replyingTo)!)}</Txt>
            </View>
            <IconButton name="close" size={20} onPress={() => { setReplyingTo(null); if (editing) { setEditing(null); setText('') } }} />
          </Row>
        )}

        {!!mentionQ && <MentionSuggestions members={mentionable} query={mentionQ.query} onPick={pickMention} onPickAll={pickMentionAll} />}
        {!!linkPv?.meta && linkDismissed !== linkPv.url && !!firstUrl && (
          <Row style={{ paddingHorizontal: t.spacing.md, paddingVertical: 6, gap: 8, borderTopWidth: 1, borderTopColor: t.colors.border, backgroundColor: t.colors.surface }}>
            <View style={{ flex: 1 }}><LinkCard link={linkPv.meta} mine={false} /></View>
            <IconButton name="close" size={18} onPress={() => setLinkDismissed(linkPv.url)} />
          </Row>
        )}
        {voicePreview ? (
          <PreviewBar uri={voicePreview.uri} durationMs={voicePreview.durationMs} wave={unpackWaveform(voicePreview.wave) ?? []} once={voiceOnce} onToggleOnce={() => setVoiceOnce((v) => !v)} onDelete={() => void cancelRecording()} onSend={() => void sendRecording()} />
        ) : recording && recLocked ? (
          <LockedBar secs={recordSecs} levels={recLevels} paused={recPaused} onDelete={() => void cancelRecording()} onPause={togglePauseRecording} onStop={() => void stopToPreview()} onSend={() => void sendRecording()} />
        ) : (
          /* Composer: one rounded field with emoji + attach inside, and a round violet mic/send button. */
          <Row style={{ paddingHorizontal: t.spacing.md, paddingVertical: t.spacing.sm, gap: t.spacing.sm, borderTopWidth: 1, borderTopColor: t.colors.border, backgroundColor: t.colors.glass, alignItems: 'flex-end' }}>
            {recording ? <HoldStrip secs={recordSecs} /> : <View style={{ flex: 1, flexDirection: 'row', alignItems: 'flex-end', backgroundColor: t.colors.surface, borderRadius: 24, borderWidth: 1, borderColor: t.colors.border, paddingLeft: 16, paddingRight: 6, minHeight: 48 }}>
              <TextInput ref={inputRef} value={text} onChangeText={(v) => { setText(v); if (v.trim()) typingSender.typing(); else typingSender.stop() }}
                onSelectionChange={(e) => { selection.current = e.nativeEvent.selection; setCaret(e.nativeEvent.selection.end); if (forcedSel) setForcedSel(undefined) }}
                selection={forcedSel}
                onFocus={() => setEmojiOpen(false)} placeholder={editing ? tr('chat.editMessage') : tr('chat.message')} placeholderTextColor={t.colors.textFaint} multiline style={{ flex: 1, color: t.colors.text, fontSize: t.font.md, paddingVertical: 12, maxHeight: 120 }} />
              {!editing && (
                <Row gap={0} style={{ height: 46 }}>
                  {text.trim().length >= 3 && !privacyOn && (
                    <Pressable onPress={() => setWritingHelp(true)} hitSlop={6} accessibilityRole="button" accessibilityLabel={par('par.ai.write')} style={({ pressed }) => [{ width: 36, height: 46, alignItems: 'center', justifyContent: 'center' }, pressed && { opacity: 0.6 }]}>
                      <Ionicons name="sparkles-outline" size={21} color={t.colors.primary} />
                    </Pressable>
                  )}
                  {!text.trim() && (
                    // 5 Dec (owner): a camera button like WhatsApp — tap for the camera (photo), hold for a round video message.
                    <Pressable onPress={() => { void pickImage(true) }} onLongPress={() => setVideoNoteOpen(true)} delayLongPress={350} hitSlop={6} accessibilityRole="button"
                      accessibilityLabel={r5('r5.cam.button')} accessibilityHint={r5('r5.cam.hint')} style={({ pressed }) => [{ width: 36, height: 46, alignItems: 'center', justifyContent: 'center' }, pressed && { opacity: 0.6 }]}>
                      <Ionicons name="camera-outline" size={23} color={t.colors.textMuted} />
                    </Pressable>
                  )}
                  <Pressable onPress={() => setAttachOpen(true)} hitSlop={6} accessibilityRole="button" accessibilityLabel={par('par.a11y.attach')} style={({ pressed }) => [{ width: 36, height: 46, alignItems: 'center', justifyContent: 'center' }, pressed && { opacity: 0.6 }]}>
                    <Ionicons name="attach-outline" size={24} color={t.colors.textMuted} />
                  </Pressable>
                  <Pressable onPress={toggleEmoji} hitSlop={6} accessibilityRole="button" accessibilityLabel={emojiOpen ? w8('w8.emoji.keyboard') : w8('w8.emoji.open')} style={({ pressed }) => [{ width: 36, height: 46, alignItems: 'center', justifyContent: 'center' }, pressed && { opacity: 0.6 }]}>
                    <Ionicons name={emojiOpen ? 'keypad-outline' : 'happy-outline'} size={23} color={emojiOpen ? t.colors.primary : t.colors.textMuted} />
                  </Pressable>
                </Row>
              )}
            </View>}
            {(text.trim() || editing) && !recording
              ? <AccentButton name={editing ? 'checkmark' : 'send'} size={48} iconSize={20} onPress={send} onLongPress={editing ? undefined : openSchedule} />
              : <MicHoldButton holding={recording} onStart={() => { if (!recording) void startRecording() }} onRelease={onMicRelease} onLock={() => setRecLocked(true)} onCancel={() => void cancelRecording()} />}
          </Row>
        )}
        {emojiOpen && !recording && (
          <EmojiPanel onEmoji={insertEmoji} onBackspace={emojiBackspace} tab={panelTab} onTab={setPanelTab}
            renderSection={(section, height) => (
              <StickerPicker visible section={section} height={height} onClose={() => setEmojiOpen(false)} onPick={sendEmojiSticker} onPickWeb={sendWebSticker} onPickGif={sendWebGif} onPickSaved={sendSavedSticker} onFromPhoto={pickImageSticker} />
            )} />
        )}
        </>}
      </KeyboardAvoidingView></View>}

      <ActionSheet
        msg={sheetFor}
        canEdit={!!sheetFor && canEditMessage(sheetFor, sheetAt)}
        onClose={() => setSheetFor(null)}
        onReact={onReact}
        onReply={() => { const m = sheetFor; setSheetFor(null); if (m) startReply(m) }}
        onForward={() => { if (sheetFor) setForwarding([sheetFor]); setSheetFor(null) }}
        onCopy={() => { if (sheetFor) copyMessages([sheetFor]); setSheetFor(null) }}
        starred={!!sheetFor && starredIds.includes(sheetFor.id)}
        onStar={() => { if (sheetFor) extras.toggleStar(key, sheetFor.id); setSheetFor(null) }}
        pinned={!!sheetFor?.pinnedAt}
        onPin={() => { if (sheetFor) togglePin(sheetFor); setSheetFor(null) }}
        onSelect={() => { if (sheetFor) setSelected([sheetFor.id]); setSheetFor(null) }}
        onTranslate={() => { if (sheetFor?.body.text) setTranslating(sheetFor.body.text); setSheetFor(null) }}
        onSaveSticker={() => { const m = sheetFor; setSheetFor(null); if (m) void saveSticker(m) }}
        onMoreEmoji={() => { const m = sheetFor; setSheetFor(null); setEmojiPickerFor(m) }}
        onEdit={() => { if (sheetFor) { setEditing(sheetFor); setText(sheetFor.body.text ?? ''); setEmojiOpen(false); setTimeout(() => inputRef.current?.focus(), 60) } setSheetFor(null) }}
        onDelete={() => { const m = sheetFor; setSheetFor(null); if (m) confirmDelete(m) }}
        onInfo={isGroup && sheetFor?.fromMe && !sheetFor.deleted ? () => { setInfoFor(sheetFor.id); setSheetFor(null) } : undefined}
        aiOff={privacyOn}
        kept={!!sheetFor?.kept}
        onKeep={sheetFor && canKeep(sheetFor, ttl) ? () => { const m = sheetFor; setSheetFor(null); void useMessageStore.getState().keepMessage(key, m.id, !m.kept).catch((e) => Alert.alert(r8('r8.keepFailed'), errorMessage(e, tr('common.tryAgainLater')))) } : undefined}
        onRemind={() => { const m = sheetFor; setSheetFor(null); setReminderFor(m) }}
        onTranscribe={sheetFor && !sheetFor.deleted && !sheetFor.body.viewOnce && (sheetFor.body.mimeType ?? '').startsWith('audio/') && !!(sheetFor.body.transferId || sheetFor.localUri) ? () => { const m = sheetFor; setSheetFor(null); void startTranscribe(m) } : undefined}
      />
      <StickerSheet visible={!!stickerFor} uri={stickerUri}
        emoji={stickerFor && !stickerFor.body.transferId && !stickerFor.localUri ? stickerFor.body.text ?? null : null}
        favourite={!!stickerFavId && savedStickerIds.some((x) => x.id === stickerFavId)}
        onClose={() => setStickerFor(null)}
        onFavourite={() => { const m = stickerFor; if (m) void saveSticker(m) }}
        onEdit={stickerUri ? () => { const u = stickerUri; const m = stickerFor; setStickerFor(null); if (u) setMakerSource({ uri: u, width: m?.body.width || 512, height: m?.body.height || 512 }) } : undefined}
        onCreate={() => { setStickerFor(null); void pickStickerPhoto().then((src) => { if (src) setMakerSource(src) }) }}
        onSelect={() => { const m = stickerFor; setStickerFor(null); if (m && canSelect(m)) setSelected([m.id]) }} />
      <StickerMaker source={makerSource} onClose={() => setMakerSource(null)} onSaved={() => setMakerSource(null)} />
      <ReactionsSheet msg={reactionsFor ? (messages.find((m) => m.id === reactionsFor) ?? null) : null} nameOf={isGroup ? nameOfUser : (uid) => (uid === id ? name : nameOfUser(uid))}
        onClose={() => setReactionsFor(null)}
        onRemove={(emoji) => { const mid = reactionsFor; if (mid) void addReaction(key, mid, emoji).catch((e) => Alert.alert(fx('fxc.reactFailed'), errorMessage(e, tr('common.tryAgainLater')))) }} />
      {isGroup && <MessageInfoSheet groupId={id!} myId={myId} msg={infoFor ? (messages.find((m) => m.id === infoFor) ?? null) : null} nameOf={nameOfUser} onClose={() => setInfoFor(null)} />}
      {scheduleOpen && <ScheduleSheet onClose={() => setScheduleOpen(false)} onPick={(at) => void scheduleAt(at)} />}
      {scheduledListOpen && <ScheduledListSheet chatKey={key} onClose={() => setScheduledListOpen(false)} />}
      <MultiForwardPicker visible={!!forwarding} limit={forwarding?.some((m) => isForwardedMany(m.body)) ? 1 : Math.max(1, Math.min(MAX_FORWARD_CHATS, cachedPolicy().maxChatsPerForward || MAX_FORWARD_CHATS))} onClose={() => setForwarding(null)} onSend={(targets) => { void onForwardTargets(targets) }} />
      <EmojiReactionPicker visible={!!emojiPickerFor} onClose={() => setEmojiPickerFor(null)} onPick={(e) => { const m = emojiPickerFor; setEmojiPickerFor(null); if (m) void addReaction(key, m.id, e).catch((err) => Alert.alert(fx('fxc.reactFailed'), errorMessage(err, tr('common.tryAgainLater')))) }} />
      {/* 28 Dec (tester row 15): a message in a group is reported as that message (sender + id); you stay in the group. */}
      <ReportSheet target={reportMsg && isGroup ? { kind: 'message', groupId: id!, senderId: reportMsg.senderId!, messageId: reportMsg.id, name } : reportOpen ? (isGroup ? { kind: 'group', groupId: id!, name } : { kind: 'user', userId: id!, name }) : null} onClose={() => { setReportOpen(false); setReportMsg(null) }}
        evidence={reportOpen && !isGroup ? reportEvidence(messages, id!) : undefined}
        onDone={({ blocked, exited }) => { if (blocked) { void qc.invalidateQueries({ queryKey: ['contacts'] }); void qc.invalidateQueries({ queryKey: ['blocks'] }) } if (exited) { chatPrefs.forget(key); extras.forget(key); router.replace('/(tabs)'); void clearConversation(key) } }} />
      <AttachSheet
        visible={attachOpen}
        showGame={gamesVisible}
        onClose={() => setAttachOpen(false)}
        onGallery={() => pickImage(false)}
        onCamera={() => pickImage(true)}
        onVideo={recordVideo}
        videoLabel={w8('w8.video.label')}
        onDocument={() => { void pickDocument() }}
        onAudio={() => { void pickDocument('audio/*') }}
        onSticker={() => { setAttachOpen(false); openStickerPanel() }}
        onGame={() => { setAttachOpen(false); router.push('/games' as never) }}
        onLocation={() => { setAttachOpen(false); setLocationOpen(true) }}
        onContact={() => { setAttachOpen(false); setContactOpen(true) }}
        onPoll={() => { setAttachOpen(false); setPollOpen(true) }}
        onEvent={isGroup ? () => { setAttachOpen(false); setEventForm({ editing: null }) } : undefined}
        eventLabel={r8('r8.ev.attach')}
      />
      <ChatGallery visible={galleryOpen} onClose={() => setGalleryOpen(false)}
        onPicked={(ms) => {
          setGalleryOpen(false)
          // 17 Dec (TC12): all of them go to the send preview (one big, the rest as thumbnails), at most 10 a time.
          const { kept, dropped } = capMedia(ms)
          if (dropped > 0) Alert.alert(r5('r5.lim.title'), r5('r5.lim.body', { max: MAX_MEDIA_PER_SEND, n: dropped }))
          setPendingMedia(kept)
        }}
        onCamera={() => { setGalleryOpen(false); setCameraFor('image') }}
        onBrowse={() => { void pickWithSystem() }} />
      <InAppCamera visible={cameraFor !== null} initialKind={cameraFor ?? 'image'} maxVideoSeconds={120} onCaptured={onCaptured} onClose={() => setCameraFor(null)}
        onVideoNote={() => { setCameraFor(null); setTimeout(() => setVideoNoteOpen(true), 450) /* after the camera window has closed */ }} />
      <MediaSendSheet items={pendingMedia} onChange={setPendingMedia} onClose={() => setPendingMedia([])} onSend={(o) => { void sendPendingMedia(o) }} />
      <LocationSheet visible={locationOpen} onClose={() => setLocationOpen(false)} onSend={onSendLocation}
        onShareLive={(m) => { setLocationOpen(false); void startLiveShare(key, m).then((r) => { if (r === 'denied') Alert.alert(par('par.live.permDenied')); else if (r === 'failed') Alert.alert(tr('chat.notSent'), tr('common.tryAgainLater')); else scrollEnd() }) }} />
      <ExiContactPicker visible={contactOpen} onClose={() => setContactOpen(false)} onPick={(card) => { setContactOpen(false); void onSendContactCard(card) }} />
      <PollComposer visible={pollOpen} onClose={() => setPollOpen(false)} onSend={onSendPoll} />
      {!isGroup && <ChallengePicker visible={challengeOpen} onClose={() => setChallengeOpen(false)} onSent={(c) => { setChallengeOpen(false); router.push(`/game/challenge/${c.id}` as never) }} presetOpponent={id!} />}
      {translating !== null && <TranslateSheet text={translating} onClose={() => setTranslating(null)} />}
      {writingHelp && <WritingHelpSheet text={text} onClose={() => setWritingHelp(false)} onUse={(v) => { setText(v); selection.current = { start: v.length, end: v.length } }} />}
      {!!eventForm && <EventComposer editing={eventForm.editing?.body.event ?? null} onClose={() => setEventForm(null)} onSubmit={onEventSubmit} />}
      {!!reminderFor && <ReminderSheet onClose={() => setReminderFor(null)} onPick={(at) => { void onRemindAt(reminderFor, at) }} />}
      {remindersOpen && <RemindersListSheet chatKey={key} onJump={jumpTo} onClose={() => setRemindersOpen(false)} />}
      {listsOpen && <AddToListSheet chatKey={key} onClose={() => setListsOpen(false)} />}
      {datePickOpen && <DatePickerSheet onClose={() => setDatePickOpen(false)} onPick={jumpToDate} />}
      {videoNoteOpen && <VideoNoteRecorder onClose={() => setVideoNoteOpen(false)} onRecorded={(v) => { void sendVideoNote(v) }} />}
    </Screen>
  )
}

// 5 Dec (owner): Stickers (in the emoji panel) and Games (Challenge to a game in ⋮) are no longer in the attachment sheet.
function AttachSheet({ visible, onClose, onGallery, onCamera, onVideo, videoLabel, onDocument, onAudio, onLocation, onContact, onPoll, onPay, onEvent, eventLabel }:
  { visible: boolean; showGame: boolean; onClose: () => void; onGallery: () => void; onCamera: () => void; onVideo: () => void; videoLabel: string; onDocument: () => void; onAudio?: () => void; onGame: () => void; onSticker: () => void; onLocation: () => void; onContact: () => void; onPoll: () => void; onPay?: () => void; onEvent?: () => void; eventLabel?: string }) {
  const t = useTheme()
  const tr = useT()
  const r5 = useR5T()
  const options: { icon: keyof typeof Ionicons.glyphMap; label: string; color: string; key: string; onPress: () => void }[] = [
    { icon: 'image', label: tr('chat.attach.gallery'), color: BRAND.purple, key: 'gallery', onPress: onGallery },
    { icon: 'camera', label: tr('chat.attach.camera'), color: '#EC4899', key: 'camera', onPress: onCamera },
    { icon: 'videocam', label: videoLabel, color: '#EF4444', key: 'video', onPress: onVideo },
    { icon: 'document', label: tr('chat.attach.document'), color: BRAND.blue, key: 'document', onPress: onDocument },
    ...(onAudio ? [{ icon: 'musical-notes' as const, label: r5('r5.att.audio'), color: '#A855F7', key: 'audio', onPress: onAudio }] : []),
    { icon: 'location', label: tr('chat.attach.location'), color: '#22C55E', key: 'location', onPress: onLocation },
    { icon: 'person', label: tr('chat.attach.contact'), color: '#06B6D4', key: 'contact', onPress: onContact },
    { icon: 'bar-chart', label: tr('chat.attach.poll'), color: '#F97316', key: 'poll', onPress: onPoll },
    ...(onEvent ? [{ icon: 'calendar' as const, label: eventLabel ?? '', color: '#8B5CF6', key: 'event', onPress: onEvent }] : []),
    ...(onPay ? [{ icon: 'cash' as const, label: tr('chat.attach.pay'), color: '#10B981', key: 'pay', onPress: onPay }] : [])
  ]
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable onPress={onClose} style={{ flex: 1, backgroundColor: t.colors.overlay, justifyContent: 'flex-end' }}>
        <Pressable onPress={() => {}} style={{ backgroundColor: t.colors.surface, borderTopLeftRadius: 24, borderTopRightRadius: 24, borderWidth: 1, borderColor: t.colors.border, paddingBottom: 28, paddingTop: 10, paddingHorizontal: t.spacing.lg }}>
          <View style={{ alignSelf: 'center', width: 36, height: 4, borderRadius: 2, backgroundColor: t.colors.textFaint, opacity: 0.5, marginBottom: 14 }} />
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', rowGap: t.spacing.md, justifyContent: 'space-between' }}>
            {options.map((o) => (
              <Pressable key={o.key} onPress={o.onPress}
                style={({ pressed }) => [{ width: '24%', alignItems: 'center', gap: 6 }, pressed && { opacity: 0.6 }]}>
                {/* 5 Dec (owner icon set): glass tiles — rounded square, soft violet glass, coloured glyph. */}
                <LinearGradient colors={t.dark ? ['rgba(139,92,246,0.42)', 'rgba(59,30,140,0.55)'] : ['rgba(167,139,250,0.30)', 'rgba(124,58,237,0.18)']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }}
                  style={{ width: 60, height: 60, borderRadius: 18, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: t.dark ? 'rgba(196,181,253,0.35)' : 'rgba(124,58,237,0.25)' }}>
                  <Ionicons name={o.icon} size={28} color={t.dark ? '#EDE9FE' : o.color} />
                </LinearGradient>
                <Txt size="xs" weight="600">{o.label}</Txt>
              </Pressable>
            ))}
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  )
}

async function openAttachment(tr: Tr, transferId?: string, fileName?: string, mime?: string) {
  if (!transferId) return
  try {
    // Local-first: use the permanent on-device copy if present, else fetch once and keep it.
    const pre = blockedReason(fileName, mime)
    if (pre) { Alert.alert(tr('chat.fileBlocked'), pre); return }
    let uri = localUriIfExists(transferId, fileName)
    if (!uri) {
      let blocked: string | null = null
      uri = await fetchAndKeep(transferId, fileName, mime, (bytes) => { blocked = blockedReason(fileName, mime, bytes); if (blocked) throw new Error(blocked) })
        .catch((e) => { if (blocked) return null; throw e })
      if (!uri) { Alert.alert(tr('chat.fileBlocked'), blocked ?? ''); return }
    }
    await openInViewer(uri, mime, fileName)
  } catch { Alert.alert(tr('chat.couldNotOpen'), tr('chat.fileOpenFailed')) }
}

const WAVE_BARS = 28

/** Static bar heights (0.25–1) seeded from the clip length, so the same note always draws the same wave. */
function waveformBars(seed: number): number[] {
  let h = (seed >>> 0) || 7
  const out: number[] = []
  for (let i = 0; i < WAVE_BARS; i++) {
    h = (h * 1103515245 + 12345) >>> 0
    const r = ((h >>> 16) & 0x7fff) / 0x7fff
    // Gentle envelope: quieter at the ends, livelier in the middle.
    const env = 0.55 + 0.45 * Math.sin((i / (WAVE_BARS - 1)) * Math.PI)
    out.push(Math.max(0.25, Math.min(1, (0.3 + r * 0.7) * env)))
  }
  return out
}

/** Outside the component: the player is a native object, not React state. */
function setPlaybackRate(player: { playbackRate: number }, rate: number) { try { player.playbackRate = rate } catch { /* older native module */ } }

function VoiceMessage({ msg, mine, onLongPress }: { msg: ChatMessage; mine: boolean; onLongPress?: () => void }) {
  const t = useTheme()
  const par = useParT()
  const { uri } = useTransferFile(msg.body.transferId, msg.body.fileName, msg.localUri)
  const player = useAudioPlayer(uri ?? null)
  const status = useAudioPlayerStatus(player)
  // WhatsApp-style playback speed: 1× → 1.5× → 2×.
  const [speed, setSpeed] = useState(1)
  const cycleSpeed = () => { const next = speed === 1 ? 1.5 : speed === 1.5 ? 2 : 1; setSpeed(next); setPlaybackRate(player, next) }
  const durMs = msg.body.durationMs ?? (status.duration ? status.duration * 1000 : 0)
  const progress = status.duration > 0 ? status.currentTime / status.duration : 0
  const bars = useMemo(() => unpackWaveform(msg.body.waveform) ?? waveformBars(Math.round(durMs) || msg.id.length * 977), [durMs, msg.id, msg.body.waveform])
  const fg = mine ? '#fff' : t.colors.primary
  const track = mine ? 'rgba(255,255,255,0.35)' : t.colors.textFaint
  function toggle() {
    if (!uri) return
    if (status.playing) { player.pause(); return }
    if (status.didJustFinish || (status.duration > 0 && status.currentTime >= status.duration)) player.seekTo(0)
    // Loudspeaker playback even if a recording (or a call) left the audio session in voice mode.
    void setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true }).catch(() => {}).finally(() => { setPlaybackRate(player, speed); player.play() })
  }
  const played = Math.floor(progress * WAVE_BARS)
  return (
    <Row style={{ gap: 10, alignItems: 'center', minWidth: 220, paddingVertical: 2 }}>
      <Pressable onPress={toggle} onLongPress={onLongPress} delayLongPress={250} disabled={!uri} accessibilityRole="button" accessibilityLabel={par(status.playing ? 'par.a11y.pause' : 'par.a11y.play')} style={{ width: 38, height: 38, borderRadius: 19, backgroundColor: mine ? 'rgba(255,255,255,0.22)' : t.colors.accentSoft, alignItems: 'center', justifyContent: 'center' }}>
        <Ionicons name={status.playing ? 'pause' : 'play'} size={18} color={fg} style={status.playing ? undefined : { marginLeft: 2 }} />
      </Pressable>
      <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 2, height: 28 }}>
        {bars.map((b, i) => (
          <View key={i} style={{ flex: 1, height: Math.round(4 + b * 22), borderRadius: 2, backgroundColor: i < played || (status.playing && i === played) ? fg : track, opacity: i < played ? 1 : 0.6 }} />
        ))}
      </View>
      <Txt size="xs" weight="600" color={mine ? 'rgba(255,255,255,0.9)' : t.colors.textMuted}>{status.playing ? formatDuration(status.currentTime * 1000) : formatDuration(durMs)}</Txt>
      {(status.playing || speed !== 1) && (
        <Pressable onPress={cycleSpeed} onLongPress={onLongPress} delayLongPress={250} hitSlop={6} accessibilityRole="button" accessibilityLabel={`${speed}×`} style={{ paddingHorizontal: 7, paddingVertical: 3, borderRadius: 10, backgroundColor: mine ? 'rgba(255,255,255,0.25)' : t.colors.accentSoft }}>
          <Txt size="xs" weight="800" color={fg}>{speed}×</Txt>
        </Pressable>
      )}
    </Row>
  )
}

/**
 * Photos, GIFs, videos and files. Every touchable part also takes the bubble's long press: a Pressable
 * with only onPress still claims the touch, so long-pressing a photo/GIF/video used to show nothing
 * (no reactions, no Delete / Forward / Reply).
 */
function AttachmentBlock({ msg, mine, onLongPress, who }: { msg: ChatMessage; mine: boolean; onLongPress?: () => void; who?: string }) {
  const t = useTheme()
  const tr = useT()
  const b = msg.body
  const { uri, loading, error, needsTap, download } = useTransferMedia(b.transferId, b.mimeType, msg.localUri, b.fileName, msg.conversationKey)
  const router = useRouter()
  const par = useParT()
  // 15 Dec: the viewer gets the message (ck + mid) for its Save / Forward / ⋮ menu (WhatsApp-style).
  const openViewer = () => { if (uri) router.push({ pathname: '/viewer', params: { uri, mime: b.mimeType ?? '', name: b.fileName ?? '', tid: b.transferId ?? '', fname: b.fileName ?? '', ck: msg.conversationKey, mid: msg.id, who: who ?? '' } }); else if (needsTap) download() }
  if (isImageMime(b.mimeType) || (b.mimeType ?? '').startsWith('video/')) {
    const ratio = b.width && b.height ? Math.max(0.5, Math.min(1.6, b.width / b.height)) : 1
    const isVideo = (b.mimeType ?? '').startsWith('video/')
    return (
      <Pressable onPress={openViewer} onLongPress={onLongPress} delayLongPress={250} disabled={!uri && !needsTap} style={{ width: 230, aspectRatio: ratio, borderRadius: 14, overflow: 'hidden', backgroundColor: isVideo ? '#111' : t.colors.surfaceAlt, alignItems: 'center', justifyContent: 'center', marginBottom: b.text ? 6 : 0 }}>
        {uri && !error && !isVideo ? <Image source={{ uri }} style={{ width: '100%', height: '100%' }} resizeMode="cover" /> : null}
        {uri && !error && isVideo ? (
          <View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' }}>
            <View style={{ width: 54, height: 54, borderRadius: 27, backgroundColor: 'rgba(255,255,255,0.9)', alignItems: 'center', justifyContent: 'center' }}><Ionicons name="play" size={28} color="#111" style={{ marginLeft: 3 }} /></View>
            <Row gap={5} style={{ position: 'absolute', bottom: 8, left: 10 }}>
              <Ionicons name="videocam" size={13} color="#fff" />
              <Txt size="xs" weight="600" color="#fff">{b.durationMs ? formatDuration(b.durationMs) : tr('chat.video')}{b.size ? ` · ${humanSize(b.size)}` : ''}</Txt>
            </Row>
          </View>
        ) : null}
        {!uri && loading ? <ActivityIndicator color={t.colors.textMuted} /> : null}
        {needsTap ? (
          <Pressable onPress={download} onLongPress={onLongPress} delayLongPress={250} accessibilityRole="button" style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 14, paddingVertical: 8, borderRadius: 18, backgroundColor: 'rgba(0,0,0,0.55)' }}>
            <Ionicons name="download-outline" size={18} color="#fff" />
            <Txt size="sm" weight="700" color="#fff">{par('par.ad.tapToDownload', { size: humanSize(b.size) })}</Txt>
          </Pressable>
        ) : null}
        {error ? <Ionicons name={isVideo ? 'videocam-off-outline' : 'image-outline'} size={34} color={t.colors.textFaint} /> : null}
        {msg.state === 'sending' && (
          <View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.25)', alignItems: 'center', justifyContent: 'center' }}>
            <ActivityIndicator color="#fff" />
          </View>
        )}
      </Pressable>
    )
  }
  const icon: keyof typeof Ionicons.glyphMap = b.mimeType === 'application/pdf' ? 'document-text' : b.mimeType === 'application/zip' ? 'file-tray-full' : 'document'
  const ext = (b.fileName ?? '').split('.').pop()
  const kind = ext && ext.length <= 5 && ext !== b.fileName ? ext.toUpperCase() : ''
  return (
    <Pressable onPress={() => openAttachment(tr, b.transferId, b.fileName, b.mimeType)} onLongPress={onLongPress} delayLongPress={250}
      style={{ flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: b.text ? 6 : 0, minWidth: 200, paddingVertical: 2 }}>
      <View style={{ width: 42, height: 42, borderRadius: 12, backgroundColor: mine ? 'rgba(255,255,255,0.2)' : t.colors.accentSoft, alignItems: 'center', justifyContent: 'center' }}>
        {msg.state === 'sending' ? <ActivityIndicator size="small" color={mine ? '#fff' : t.colors.textMuted} /> : <Ionicons name={icon} size={22} color={mine ? '#fff' : t.colors.primary} />}
      </View>
      <View style={{ flex: 1 }}>
        <Txt weight="700" numberOfLines={1} color={mine ? t.colors.bubbleOutText : undefined}>{b.fileName || tr('chat.file')}</Txt>
        <Txt size="xs" color={mine ? 'rgba(255,255,255,0.78)' : t.colors.textMuted}>{humanSize(b.size)}{kind ? ` · ${kind}` : ''}{msg.state === 'sending' ? ` · ${tr('chat.sending')}` : ''}</Txt>
      </View>
      {msg.state !== 'sending' && <Ionicons name="download-outline" size={18} color={mine ? 'rgba(255,255,255,0.8)' : t.colors.textMuted} />}
    </Pressable>
  )
}

/**
 * View once (WhatsApp): the receiver can open the photo/video a single time, in a viewer that blocks
 * screenshots and sharing; the copy on this phone is deleted when it's closed. The sender only sees
 * "View once" (and "Opened" once it's been read).
 */
function ViewOnceBlock({ msg, mine, onLongPress }: { msg: ChatMessage; mine: boolean; onLongPress?: () => void }) {
  const t = useTheme()
  const par = useParT()
  const router = useRouter()
  const opened = useChatExtras((s) => s.viewedOnce.includes(msg.id))
  const markViewed = useChatExtras((s) => s.markViewedOnce)
  const [busy, setBusy] = useState(false)
  const b = msg.body
  const isVideo = (b.mimeType ?? '').startsWith('video/')
  const isVoice = (b.mimeType ?? '').startsWith('audio/')
  const [voiceUri, setVoiceUri] = useState<string | null>(null)
  const fg = mine ? '#fff' : t.colors.primary
  const label = isVoice ? par('par.vo.voice') : isVideo ? par('par.vo.video') : par('par.vo.photo')
  async function open() {
    if (mine || opened || busy || !b.transferId) return
    setBusy(true)
    try {
      const uri = await fetchAndKeep(b.transferId, b.fileName, b.mimeType)
      markViewed(msg.id)
      if (isVoice) { setVoiceUri(uri); return }
      router.push({ pathname: '/viewer', params: { uri, mime: b.mimeType ?? '', name: '', once: '1', tid: b.transferId, fname: b.fileName ?? '' } })
    } catch { Alert.alert(par('par.vo.photo'), par('par.messageGone')) } finally { setBusy(false) }
  }
  // 10 Dec (owner reference image): card layout — icon tile with a "1"/checkmark corner badge,
  // a pill below the title reading "View once" (unopened) or "Viewed" (opened), replacing the
  // previous plain row. Same open()/opened/mine/busy logic as before, styling only.
  const sub = mine ? (msg.state === 'read' ? par('par.vo.opened') : par('par.vo.sent')) : opened ? par('par.vo.opened') : par(isVoice ? 'par.vo.tapToPlay' : 'par.vo.tapToView')
  if (voiceUri) return <OnceVoicePlayer uri={voiceUri} durationMs={b.durationMs ?? 0} wave={unpackWaveform(b.waveform)} onDone={() => setVoiceUri(null)} />
  const tileIcon = isVoice ? 'mic' : isVideo ? 'videocam' : 'image'
  const pillDone = mine ? msg.state === 'read' : opened
  return (
    <Pressable onPress={() => { void open() }} onLongPress={onLongPress} delayLongPress={250} disabled={mine || opened} accessibilityRole="button" accessibilityLabel={`${label}. ${sub}`}
      style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minWidth: 200, paddingVertical: 2, opacity: opened && !mine ? 0.75 : 1 }}>
      <View style={{ width: 44, height: 44, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: mine ? 'rgba(255,255,255,0.18)' : t.colors.accentSoft }}>
        {busy ? <ActivityIndicator size="small" color={fg} /> : <Ionicons name={tileIcon} size={22} color={fg} />}
        <View style={{ position: 'absolute', right: -4, bottom: -4, width: 18, height: 18, borderRadius: 9, alignItems: 'center', justifyContent: 'center', backgroundColor: pillDone ? '#22C55E' : fg }}>
          {pillDone ? <Ionicons name="checkmark" size={12} color="#fff" /> : <Txt weight="800" color="#fff" style={{ fontSize: 10 }}>1</Txt>}
        </View>
      </View>
      <View style={{ gap: 3 }}>
        <Txt weight="700" color={mine ? t.colors.bubbleOutText : undefined}>{label}</Txt>
        <Row gap={4} style={{ alignItems: 'center', alignSelf: 'flex-start', paddingHorizontal: 8, paddingVertical: 2, borderRadius: 10, backgroundColor: mine ? 'rgba(255,255,255,0.18)' : t.colors.accentSoft }}>
          {pillDone && <Ionicons name="checkmark" size={10} color={mine ? 'rgba(255,255,255,0.9)' : t.colors.primary} />}
          <Txt size="xs" weight="700" color={mine ? 'rgba(255,255,255,0.9)' : t.colors.primary}>{sub}</Txt>
        </Row>
      </View>
    </Pressable>
  )
}

/**
 * 11 Dec (owner reference image): the view-once pill. Sent: "Photo" until it's opened, then "Opened" with a
 * check badge. Received: tap the pill to open it once (the picture is never shown in the chat itself - that
 * is what keeps it "view once"); afterwards it reads "Opened".
 */
function ViewOncePill({ msg, mine, onLongPress, meta }: { msg: ChatMessage; mine: boolean; onLongPress?: () => void; meta: React.ReactNode }) {
  const t = useTheme()
  const par = useParT()
  const router = useRouter()
  const opened = useChatExtras((s) => s.viewedOnce.includes(msg.id))
  const markViewed = useChatExtras((s) => s.markViewedOnce)
  const [busy, setBusy] = useState(false)
  const b = msg.body
  const isVideo = (b.mimeType ?? '').startsWith('video/')
  const done = mine ? msg.state === 'read' : opened
  const label = done ? par('par.vo.opened') : isVideo ? par('par.vo.video') : par('par.vo.photo')
  async function open() {
    if (mine || opened || busy || !b.transferId) return
    setBusy(true)
    try {
      const uri = await fetchAndKeep(b.transferId, b.fileName, b.mimeType)
      markViewed(msg.id)
      router.push({ pathname: '/viewer', params: { uri, mime: b.mimeType ?? '', name: '', once: '1', tid: b.transferId, fname: b.fileName ?? '' } })
    } catch { Alert.alert(par('par.vo.photo'), par('par.messageGone')) } finally { setBusy(false) }
  }
  const fg = mine ? '#fff' : t.colors.text
  const line = mine ? 'rgba(255,255,255,0.28)' : t.colors.border
  const body = (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingLeft: 14, paddingRight: 14, height: 52 }}>
      <View style={{ width: 32, height: 30, justifyContent: 'center' }}>
        {busy ? <ActivityIndicator size="small" color={fg} /> : <Ionicons name={isVideo ? 'videocam-outline' : 'image-outline'} size={26} color={fg} />}
        {!busy && (
          <View style={{ position: 'absolute', right: -5, bottom: -3, width: 17, height: 17, borderRadius: 9, alignItems: 'center', justifyContent: 'center',
            borderWidth: 1.5, borderColor: fg, backgroundColor: mine ? '#2F1D63' : t.colors.bubbleTheirs }}>
            {done ? <Ionicons name="checkmark" size={11} color={fg} /> : <Txt weight="800" color={fg} style={{ fontSize: 9, lineHeight: 11 }}>1</Txt>}
          </View>
        )}
      </View>
      <View style={{ width: 1, height: 26, backgroundColor: line }} />
      <Txt weight="700" color={fg} style={{ fontSize: 16 }}>{label}</Txt>
      <View style={{ flex: 1, minWidth: 12 }} />
      <Row gap={4} style={{ alignItems: 'center' }}>{meta}</Row>
    </View>
  )
  return (
    <Pressable onPress={() => { void open() }} onLongPress={onLongPress} delayLongPress={250} accessibilityRole="button"
      accessibilityLabel={`${label}. ${mine ? (done ? par('par.vo.opened') : par('par.vo.sent')) : done ? par('par.vo.opened') : par('par.vo.tapToView')}`}
      style={({ pressed }) => [{ minWidth: 220, borderRadius: 26, overflow: 'hidden', borderWidth: 1.5, borderColor: mine ? '#A78BFA' : t.colors.primary, opacity: pressed && !mine && !opened ? 0.8 : 1 }]}>
      {mine
        ? <LinearGradient colors={['#45297F', '#2F1D63']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }}>{body}</LinearGradient>
        : <View style={{ backgroundColor: t.colors.bubbleTheirs }}>{body}</View>}
    </Pressable>
  )
}

/** Plays a view-once voice note one time, then deletes the copy on this phone. */
function OnceVoicePlayer({ uri, durationMs, wave, onDone }: { uri: string; durationMs: number; wave: number[] | null; onDone: () => void }) {
  const t = useTheme()
  const par = useParT()
  const player = useAudioPlayer(uri)
  const st = useAudioPlayerStatus(player)
  const started = useRef(false)
  useEffect(() => {
    if (started.current) return
    started.current = true
    void setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true }).catch(() => {}).finally(() => player.play())
  }, [player])
  useEffect(() => {
    if (!st.didJustFinish) return
    try { new File(uri).delete() } catch { /* already gone */ }
    onDone()
  }, [st.didJustFinish, uri, onDone])
  useEffect(() => () => { try { new File(uri).delete() } catch { /* already gone */ } }, [uri])
  const bars = wave ?? Array.from({ length: 28 }, () => 0.35)
  const progress = st.duration > 0 ? st.currentTime / st.duration : 0
  return (
    <Row style={{ gap: 10, alignItems: 'center', minWidth: 220, paddingVertical: 2 }} >
      <View style={{ width: 36, height: 36, borderRadius: 18, borderWidth: 2, borderColor: t.colors.primary, alignItems: 'center', justifyContent: 'center' }}><Txt weight="800" color={t.colors.primary}>1</Txt></View>
      <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 2, height: 26 }} accessibilityLabel={par('par.vo.voice')}>
        {bars.map((b, i) => <View key={i} style={{ flex: 1, height: Math.round(4 + b * 20), borderRadius: 2, backgroundColor: i / bars.length <= progress ? t.colors.primary : t.colors.textFaint }} />)}
      </View>
      <Txt size="xs" muted>{formatDuration(st.playing ? st.currentTime * 1000 : durationMs)}</Txt>
    </Row>
  )
}

/**
 * WhatsApp-style swipe-to-reply: drag a message to the right past 56 px and it becomes the reply target.
 * Claims the gesture only for clearly horizontal drags, so the list keeps scrolling normally.
 */
function SwipeToReply({ enabled, onReply, children }: { enabled: boolean; onReply: () => void; children: React.ReactNode }) {
  const [x] = useState(() => new Animated.Value(0))
  const fired = useRef(false)
  // The responder is created once; read the latest props through refs (it used to keep the first
  // render's `onReply`/`enabled`, so a recycled row could reply to the wrong message).
  const live = useRef({ enabled, onReply })
  useEffect(() => { live.current = { enabled, onReply } }, [enabled, onReply])
  useEffect(() => () => x.stopAnimation(), [x])
  // eslint-disable-next-line react-hooks/refs -- the refs are read only inside gesture callbacks, never during render
  const pan = useMemo(() => PanResponder.create({
    onMoveShouldSetPanResponder: (_e, g) => live.current.enabled && g.dx > 12 && Math.abs(g.dx) > Math.abs(g.dy) * 1.6,
    onMoveShouldSetPanResponderCapture: (_e, g) => live.current.enabled && g.dx > 18 && Math.abs(g.dx) > Math.abs(g.dy) * 2,
    onPanResponderMove: (_e, g) => {
      const dx = Math.max(0, Math.min(g.dx, 96))
      x.setValue(dx * 0.75)
      if (!fired.current && dx >= 56) { fired.current = true; live.current.onReply() }
    },
    onPanResponderRelease: () => { fired.current = false; Animated.spring(x, { toValue: 0, useNativeDriver: true, bounciness: 6 }).start() },
    onPanResponderTerminate: () => { fired.current = false; Animated.spring(x, { toValue: 0, useNativeDriver: true }).start() }
  }), [x])
  const iconOpacity = x.interpolate({ inputRange: [0, 20, 42], outputRange: [0, 0, 1], extrapolate: 'clamp' })
  return (
    <View {...(enabled ? pan.panHandlers : {})}>
      <Animated.View pointerEvents="none" style={{ position: 'absolute', left: 4, top: 0, bottom: 0, justifyContent: 'center', opacity: iconOpacity }}>
        <View style={{ width: 30, height: 30, borderRadius: 15, backgroundColor: `rgba(${BRAND.accentRgb},0.45)`, alignItems: 'center', justifyContent: 'center' }}>
          <Ionicons name="arrow-undo" size={16} color="#fff" />
        </View>
      </Animated.View>
      <Animated.View style={{ transform: [{ translateX: x }] }}>{children}</Animated.View>
    </View>
  )
}

function Bubble({ msg, convKey, fromContact, showSender, onLongPress, onToggleReaction, onShowReactions, onRetry, onMessageUser, myId, onWallpaper, pillBg, pillText, starred, mentionNames, mentionText, highlight, onReplyJump, nameOf, onEditEvent, onReport }:
  { msg: ChatMessage; convKey: string; fromContact: boolean; showSender: boolean; onLongPress: () => void; onToggleReaction: (emoji: string) => void; onShowReactions: () => void; onRetry: () => void; onMessageUser: (userId: string) => void; myId: string | null; onWallpaper?: boolean; pillBg?: string; pillText?: string; starred?: boolean; mentionNames?: string[]; mentionText?: string; highlight?: string; onReplyJump?: (id: string) => void; nameOf: (userId: string) => string; onEditEvent: (m: ChatMessage) => void; onReport?: () => void }) {
  const previewsOn = useChatPrefs((st) => st.linkPreviews !== false)
  // 29 Dec (two-phone test): with a percentage max width Android measured the text against a narrower box — short
  // messages wrapped early and a wrapped last word could be cut off ("Test 1 delivery" without "check"). A fixed
  // pixel width gives the text a definite box to measure in.
  const { width: winW } = useWindowDimensions()
  const bubbleMax = Math.round(winW * 0.8)
  const t = useTheme()
  const tr = useT()
  const par = useParT()
  const [fwdInfo, setFwdInfo] = useState(false)
  const mine = msg.fromMe
  // 30 Dec: waiting only for the connection → a clock, no "Tap to retry" (it goes out by itself).
  const failed = mine && msg.state === 'failed' && !msg.waitingNet
  const senderName = useDisplayName(showSender ? msg.senderId : null)
  const replyId = msg.body.replyTo?.id
  const replyTarget = useMessageStore((s) => (replyId ? s.messagesFor(convKey).find((x) => x.id === replyId) : undefined))
  const replyAuthor = msg.body.replyTo ? replyAuthorLabel(msg.body.replyTo, replyTarget, myId, tr('common.you'), nameOf) : ''
  const replyThumb = replyThumbOf(replyTarget)
  // 6 Dec: the chat's theme colours my bubbles.
  const mineColors = useBubbleColors(convKey, t.colors.bubbleMine)
  const grouped = groupReactions(msg.reactions)
  const lastTap = useRef(0)
  // Double-tap = ❤️ (toggle), like Instagram/WhatsApp; single tap on a failed message retries.
  const onTap = () => {
    const now = Date.now()
    if (now - lastTap.current < 300 && !msg.deleted && !msg.undecryptable) { lastTap.current = 0; onToggleReaction('❤️'); return }
    lastTap.current = now
    if (failed) onRetry()
  }
  const isSticker = !!msg.body.sticker && !msg.deleted && !msg.undecryptable
  // Video note (contract §7): a round video drawn without a bubble, like a sticker.
  const isVideoNote = !!msg.body.videoNote && (msg.body.mimeType ?? '').startsWith('video/') && !msg.body.viewOnce && !msg.deleted && !msg.undecryptable && !!(msg.body.transferId || msg.localUri)
  const keptBadge = !!msg.kept && !msg.deleted
  const reactionChips = grouped.length > 0 && (
    <Row gap={4} style={{ flexWrap: 'wrap', marginTop: isSticker ? 2 : -6, marginBottom: 2, alignSelf: mine ? 'flex-end' : 'flex-start' }}>
      {grouped.map((g) => (
        <Pressable key={g.emoji} onPress={onShowReactions} accessibilityRole="button" accessibilityLabel={`${g.emoji} ${g.users.length}`}
          style={{ flexDirection: 'row', alignItems: 'center', gap: 3, backgroundColor: t.colors.surface, borderWidth: 1.5, borderColor: !!myId && g.users.includes(myId) ? t.colors.primary : t.colors.border, borderRadius: 14, paddingHorizontal: 7, paddingVertical: 2, minHeight: 26, shadowColor: '#000', shadowOpacity: 0.18, shadowRadius: 3, shadowOffset: { width: 0, height: 1 }, elevation: 2 }}>
          <EmojiGlyph size={17}>{g.emoji}</EmojiGlyph>
          {g.users.length > 1 && <Txt size="xs" weight="700">{g.users.length}</Txt>}
        </Pressable>
      ))}
    </Row>
  )
  if (isVideoNote) {
    return (
      <View style={{ alignSelf: mine ? 'flex-end' : 'flex-start', maxWidth: bubbleMax }}>
        <Pressable onLongPress={onLongPress} delayLongPress={250} style={{ alignItems: mine ? 'flex-end' : 'flex-start' }}>
          {showSender && <Row gap={3} style={{ marginBottom: 2 }}><Txt size="xs" weight="700" color={t.colors.primary} style={{ flexShrink: 1 }} numberOfLines={1}>{senderName}</Txt><VerifiedMark userId={msg.senderId} size={BADGE_SIZE.small} /></Row>}
          <VideoNoteBubble msg={msg} onLongPress={onLongPress} />
          <Row gap={4} style={[{ marginTop: 2 }, onWallpaper && { backgroundColor: pillBg, borderRadius: 8, paddingHorizontal: 6, paddingVertical: 1 }]}>
            {failed && <Pressable onPress={onRetry}><Txt style={{ fontSize: 10, fontWeight: '700' }} color={t.colors.danger}>{tr('chat.tapRetry')}</Txt></Pressable>}
            {keptBadge && <Ionicons name="bookmark" size={10} color={onWallpaper ? pillText : t.colors.textFaint} />}
            <Txt size="xs" color={onWallpaper ? pillText : t.colors.textFaint} style={{ fontSize: 10 }}>{clockTime(msg.sentAt)}</Txt>
            {mine && <Ticks state={selfChatState(msg.conversationKey, useAuthStore.getState().userId, msg.waitingNet ? 'sending' : msg.state)} onDark={onWallpaper || t.dark} />}
          </Row>
        </Pressable>
        {reactionChips}
      </View>
    )
  }
  if (isSticker) {
    return (
      <View style={{ alignSelf: mine ? 'flex-end' : 'flex-start', maxWidth: bubbleMax }}>
        <Pressable onLongPress={onLongPress} delayLongPress={250} onPress={onTap} style={{ alignItems: mine ? 'flex-end' : 'flex-start' }}>
          {showSender && <Row gap={3} style={{ marginBottom: 2 }}><Txt size="xs" weight="700" color={t.colors.primary} style={{ flexShrink: 1 }} numberOfLines={1}>{senderName}</Txt><VerifiedMark userId={msg.senderId} size={BADGE_SIZE.small} /></Row>}
          {msg.body.mimeType && (msg.body.transferId || msg.localUri)
            ? <StickerImage msg={msg} />
            : isSingleEmoji(msg.body.text) ? <AnimatedEmoji emoji={msg.body.text} size={128} /> : <Txt style={{ fontSize: 96, lineHeight: 112 }}>{msg.body.text}</Txt>}
          <Row gap={4} style={[{ marginTop: 2 }, onWallpaper && { backgroundColor: pillBg, borderRadius: 8, paddingHorizontal: 6, paddingVertical: 1 }]}>
            {failed && <Txt style={{ fontSize: 10, fontWeight: '700' }} color={t.colors.danger}>{tr('chat.tapRetry')}</Txt>}
            <Txt size="xs" color={onWallpaper ? pillText : t.colors.textFaint} style={{ fontSize: 10 }}>{clockTime(msg.sentAt)}</Txt>
            {mine && <Ticks state={selfChatState(msg.conversationKey, useAuthStore.getState().userId, msg.waitingNet ? 'sending' : msg.state)} onDark={onWallpaper || t.dark} />}
          </Row>
        </Pressable>
        {reactionChips}
      </View>
    )
  }
  // 11 Dec (owner reference): a view-once photo/video is a slim outlined pill - icon with a "1" badge,
  // divider, "Photo" (or "Opened"), then the time and ticks on the same line. Voice notes, captions and
  // replies keep the full bubble (they need the room).
  const isOncePill = !!msg.body.viewOnce && !msg.deleted && !msg.undecryptable && !!msg.body.mimeType && !msg.body.mimeType.startsWith('audio/')
    && !!(msg.body.transferId || msg.localUri) && !msg.body.text && !msg.body.replyTo
  if (isOncePill) {
    return (
      <View style={{ alignSelf: mine ? 'flex-end' : 'flex-start', maxWidth: bubbleMax }}>
        {showSender && <Row gap={3} style={{ marginBottom: 2 }}><Txt size="xs" weight="700" color={t.colors.primary} style={{ flexShrink: 1 }} numberOfLines={1}>{senderName}</Txt><VerifiedMark userId={msg.senderId} size={BADGE_SIZE.small} /></Row>}
        <ViewOncePill msg={msg} mine={mine} onLongPress={onLongPress}
          meta={<>
            {failed && <Pressable onPress={onRetry}><Txt style={{ fontSize: 10, fontWeight: '700' }} color="#FECACA">{tr('chat.tapRetry')}</Txt></Pressable>}
            <Txt size="xs" color={mine ? 'rgba(255,255,255,0.75)' : t.colors.textFaint} style={{ fontSize: 11 }}>{clockTime(msg.sentAt)}</Txt>
            {mine && <Ticks state={selfChatState(msg.conversationKey, useAuthStore.getState().userId, msg.waitingNet ? 'sending' : msg.state)} onDark />}
          </>} />
        {reactionChips}
      </View>
    )
  }
  // Own bubbles are a violet gradient with white text; incoming ones are a card on the canvas. The
  // 4px corner on the sender's side is the "tail".
  const shape = { borderRadius: 18, borderBottomRightRadius: mine ? 4 : 18, borderBottomLeftRadius: mine ? 18 : 4 }
  const inner = (
    <>
          {showSender && <Row gap={3} style={{ marginBottom: 2 }}><Txt size="xs" weight="700" color={t.colors.primary} style={{ flexShrink: 1 }} numberOfLines={1}>{senderName}</Txt><VerifiedMark userId={msg.senderId} size={BADGE_SIZE.small} /></Row>}
          {msg.body.forwarded && !msg.deleted && (
            // 4 Dec (EXI-SIP): tap "Forwarded" for the forwarding information.
            <Pressable onPress={() => setFwdInfo(true)} accessibilityRole="button" hitSlop={6}>
            <Row gap={4} style={{ marginBottom: 2 }}>
              <Ionicons name="arrow-redo" size={12} color={mine ? 'rgba(255,255,255,0.7)' : t.colors.textFaint} />
              {isForwardedMany(msg.body) && <Ionicons name="arrow-redo" size={12} color={mine ? 'rgba(255,255,255,0.7)' : t.colors.textFaint} style={{ marginLeft: -8 }} />}
              <Txt size="xs" color={mine ? 'rgba(255,255,255,0.7)' : t.colors.textFaint} style={{ fontStyle: 'italic' }}>{isForwardedMany(msg.body) ? par('par.forwardedMany') : tr('chat.forwarded')}</Txt>
            </Row>
            </Pressable>
          )}
          {fwdInfo && <ForwardInfoSheet text={msg.body.text} many={isForwardedMany(msg.body)} onClose={() => setFwdInfo(false)} onReport={mine ? undefined : onReport} />}
          {msg.body.replyTo && !msg.deleted && statusIdOfReply(msg.body.replyTo.id) && convKey.startsWith('direct:') ? (
            // A reply to a status: its picture with "<name> • Status"; tapping opens that status (rows 62, 63).
            <StatusReplyQuote statusId={statusIdOfReply(msg.body.replyTo.id)!} replyFromMe={mine} peerId={convKey.slice('direct:'.length)} myId={myId}
              authorName={nameOf(convKey.slice('direct:'.length))} quoteText={msg.body.replyTo.text} mine={mine} onLongPress={onLongPress} />
          ) : msg.body.replyTo && !msg.deleted && (
            <Pressable onPress={() => onReplyJump?.(msg.body.replyTo!.id)} onLongPress={onLongPress} accessibilityRole="button" style={{ flexDirection: 'row', alignItems: 'center', gap: 8, borderLeftWidth: 3, borderLeftColor: mine ? 'rgba(255,255,255,0.7)' : t.colors.primary, paddingLeft: 8, marginBottom: 4, backgroundColor: mine ? 'rgba(255,255,255,0.12)' : t.colors.accentSoft, borderRadius: 6, paddingVertical: 4, paddingRight: replyThumb ? 4 : 8, overflow: 'hidden' }}>
              <View style={{ flexShrink: 1, flexGrow: 1 }}>
                {!!replyAuthor && <Txt size="xs" weight="700" color={mine ? 'rgba(255,255,255,0.95)' : t.colors.primary}>{replyAuthor}</Txt>}
                <Txt size="xs" numberOfLines={1} color={mine ? 'rgba(255,255,255,0.85)' : t.colors.textMuted}>{msg.body.replyTo.text}</Txt>
              </View>
              {/* 6 Dec: a thumbnail of what was replied to (the photo itself, or an icon for its kind). */}
              {replyThumb?.kind === 'media' && replyTarget && <MediaThumb msg={replyTarget} size={42} video={replyThumb.video} />}
              {replyThumb?.kind === 'icon' && <View style={{ width: 42, height: 42, borderRadius: 6, alignItems: 'center', justifyContent: 'center', backgroundColor: mine ? 'rgba(255,255,255,0.15)' : t.colors.surface }}><Ionicons name={replyThumb.icon} size={20} color={mine ? '#fff' : t.colors.primary} /></View>}
            </Pressable>
          )}
          {msg.deleted
            ? <Row gap={4}><Ionicons name="ban-outline" size={13} color={mine ? 'rgba(255,255,255,0.7)' : t.colors.textFaint} /><Txt color={mine ? 'rgba(255,255,255,0.7)' : t.colors.textFaint} style={{ fontStyle: 'italic' }}>{tr('chat.msgDeleted')}</Txt></Row>
            : msg.undecryptable
            ? <Row gap={6} style={{ alignItems: 'flex-start' }}><Ionicons name="lock-closed" size={14} color={t.colors.textFaint} style={{ marginTop: 2 }} /><Txt color={t.colors.textFaint} style={{ fontStyle: 'italic', flexShrink: 1 }}>{tr('chat.undecryptable')}{msg.body.failCode ? `  (${msg.body.failCode})` : ''}</Txt></Row>
            : <>
                {!mine && (msg.body as { kind?: string }).kind === 'statusMention' && !!(msg.body as { statusId?: string }).statusId && <StatusMentionLink author={msg.senderId} statusId={(msg.body as { statusId?: string }).statusId!} onLongPress={onLongPress} />}
                {isEventBody(msg.body) && <EventCard msg={msg} mine={mine} convKey={convKey} myId={myId} nameOf={nameOf} onEdit={onEditEvent} onLongPress={onLongPress} />}
                {!!richKindOf(msg.body) && <RichBlock msg={msg} mine={mine} convKey={convKey} onLongPress={onLongPress} onMessageUser={onMessageUser} />}
                {/* 10 Dec: official announcement media - plain URL, no transferId/decrypt (see OfficialMediaBlock). */}
                {!!officialMediaUrl(msg.senderId, msg.body.mediaUrl) && !!msg.body.mediaType && <OfficialMediaBlock uri={msg.body.mediaUrl!} kind={msg.body.mediaType} />}
                {!!msg.body.mimeType && (msg.body.transferId || msg.localUri) && (
                  msg.body.viewOnce
                    ? <ViewOnceBlock msg={msg} mine={mine} onLongPress={onLongPress} />
                    : msg.body.mimeType.startsWith('audio/')
                    ? <><VoiceMessage msg={msg} mine={mine} onLongPress={onLongPress} /><TranscriptView messageId={msg.id} mine={mine} /></>
                    : <AttachmentBlock msg={msg} mine={mine} onLongPress={onLongPress} who={mine ? undefined : nameOf?.(msg.senderId)} />
                )}
                {!mine && !!businessKindOf(msg.body) && convKey.startsWith('direct:') && <BusinessBlock msg={msg} convKey={convKey} peerId={convKey.slice('direct:'.length)} />}
                {msg.body.kind === 'bask' && <AskedProduct msg={msg} mine={mine} />}
                {/* 5 Dec: a YouTube link → YouTube card that plays over the chat; other links keep the plain card. */}
                {/* 21 Dec (tester row 25): with Link previews OFF a link is only the tappable URL — no YouTube / Instagram /
                    website card, no thumbnail, title or description (and no thumbnail is downloaded). */}
                {/* 30 Dec (owner): a channel admin invite shows as a card with "View invite" (whatever the Link previews setting). */}
                {!!adminInviteIdOf(msg.body) && <ChannelAdminInviteCard inviteId={adminInviteIdOf(msg.body)!} mine={mine} onLongPress={onLongPress} />}
                {previewsOn && (() => { const yt = youtubeCardOf(msg.body); return yt ? <YouTubeCard info={yt} mine={mine} onLongPress={onLongPress} /> : null })()}
                {/* 6 Dec: Instagram reels / posts → Instagram card that plays over the chat. */}
                {previewsOn && (() => { const ig = youtubeCardOf(msg.body) ? null : instagramCardOf(msg.body); return ig ? <InstagramCard info={ig} mine={mine} onLongPress={onLongPress} /> : null })()}
                {previewsOn && !adminInviteIdOf(msg.body) && !!msg.body.link && !msg.body.transferId && !youtubeCardOf(msg.body) && !instagramCardOf(msg.body) && <LinkCard link={msg.body.link} mine={mine} onLongPress={onLongPress} />}
                {!!msg.body.text && !(!mine && businessKindOf(msg.body) && convKey.startsWith('direct:')) && (adminInviteIdOf(msg.body) ? <FormattedText text={(mentionText ?? msg.body.text).split(adminInviteLink(adminInviteIdOf(msg.body)!)).join('').trim()} color={mine ? t.colors.bubbleOutText : t.colors.bubbleInText} linkColor={mine ? '#FFFFFF' : t.colors.primary} mentionNames={mentionNames} highlight={highlight} onLongPress={onLongPress} /> : <FormattedText text={mentionText ?? msg.body.text} color={mine ? t.colors.bubbleOutText : t.colors.bubbleInText} linkColor={mine ? '#FFFFFF' : t.colors.primary} mentionNames={mentionNames} highlight={highlight} onLongPress={onLongPress} />)}
              </>}
          <Row gap={4} style={{ alignSelf: 'flex-end', marginTop: 3 }}>
            {failed && <Txt style={{ fontSize: 10, fontWeight: '700' }} color="#FECACA">{tr('chat.tapRetry')}</Txt>}
            {!!msg.pinnedAt && !msg.deleted && <Ionicons name="pin" size={10} color={mine ? 'rgba(255,255,255,0.8)' : t.colors.textFaint} />}
            {starred && !msg.deleted && <Ionicons name="star" size={10} color={mine ? 'rgba(255,255,255,0.8)' : t.colors.textFaint} accessibilityLabel={rListNow('rlist.starred')} />}
            {keptBadge && <Ionicons name="bookmark" size={10} color={mine ? 'rgba(255,255,255,0.8)' : t.colors.textFaint} />}
            {msg.edited && !msg.deleted && <Txt color={mine ? 'rgba(255,255,255,0.7)' : t.colors.textFaint} style={{ fontSize: 10 }}>{tr('chat.edited')}</Txt>}
            <Txt size="xs" color={mine ? 'rgba(255,255,255,0.8)' : t.colors.textFaint} style={{ fontSize: 10 }}>{clockTime(msg.sentAt)}</Txt>
            {mine && !msg.deleted && <Ticks state={selfChatState(msg.conversationKey, useAuthStore.getState().userId, msg.waitingNet ? 'sending' : msg.state)} onDark />}
          </Row>
    </>
  )
  return (
    <View style={{ alignSelf: mine ? 'flex-end' : 'flex-start', maxWidth: bubbleMax }}>
      <Pressable onLongPress={onLongPress} delayLongPress={250} onPress={onTap}>
        {mine ? (
          <LinearGradient colors={mineColors} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={[shape, { paddingHorizontal: 14, paddingVertical: 9 }, onWallpaper && bubbleShadow]}>
            {inner}
          </LinearGradient>
        ) : (
          <View style={[shape, { backgroundColor: t.colors.bubbleTheirs, paddingHorizontal: 14, paddingVertical: 9, borderWidth: 1, borderColor: t.colors.border }, onWallpaper && bubbleShadow, onWallpaper && { borderWidth: 0 }]}>
            {inner}
          </View>
        )}
      </Pressable>
      {/* EXI-SIP: dangerous links, much-forwarded messages, scam wording from strangers (checked on this phone). */}
      {!mine && !msg.deleted && !msg.undecryptable && !!msg.body.text && <SipNotes text={msg.body.text} forwarded={!!msg.body.forwarded} fromContact={fromContact} />}
      {reactionChips}
    </View>
  )
}

/**
 * 28 Dec (tester row 31 + owner's mockup): photos / GIFs / videos sent together as ONE message — a 2×2 grid (2 items:
 * one row; 3: two + one wide), "+N" on the fourth tile, "11 photos & GIFs" with the time and ticks underneath, and
 * a round Forward button beside it. A tap opens every item in order (/media/album); a long press selects them all.
 */
function AlbumBubble({ items, showSender, onWallpaper, who, onLongPress, onForward }: {
  items: ChatMessage[]; showSender: boolean; onWallpaper: boolean; who?: string; onLongPress: () => void; onForward: () => void
}) {
  const t = useTheme()
  const t28 = useT28()
  const router = useRouter()
  const head = items[items.length - 1]
  const mine = !!head.fromMe
  const senderName = useDisplayName(showSender ? head.senderId : null)
  const { shown, more } = albumTiles(items)
  const kinds = items.map((m) => albumKindOf(m, true)).filter((k): k is AlbumItemKind => !!k)
  const label = t28(`t28.album.${albumLabelOf(kinds)}` as never, { n: items.length })
  const caption = albumCaption(items)
  const failed = mine && items.some((m) => m.state === 'failed' && !m.waitingNet)
  const W = 252, GAP = 6
  const cell = (W - GAP) / 2
  const open = (index: number) => router.push({ pathname: '/media/album', params: { ck: head.conversationKey, ids: JSON.stringify(items.map((m) => m.id)), index: String(index), who: who ?? '' } } as never)
  const tileStyle = (i: number) => {
    const wide = shown.length === 3 && i === 2
    return { width: wide ? W : cell, height: cell * 0.62 }
  }
  const fwd = (
    <Pressable onPress={onForward} accessibilityRole="button" accessibilityLabel={t28('t28.album.forward')} hitSlop={8}
      style={{ width: 40, height: 40, borderRadius: 20, alignSelf: 'center', alignItems: 'center', justifyContent: 'center', backgroundColor: onWallpaper ? 'rgba(30,20,60,0.85)' : t.colors.surfaceAlt }}>
      <Ionicons name="arrow-redo" size={19} color={t.dark || onWallpaper ? '#fff' : t.colors.text} />
    </Pressable>
  )
  return (
    <View style={{ alignSelf: mine ? 'flex-end' : 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 10 }}>
      {mine && fwd}
      <View collapsable={false}>
        {showSender && <Txt size="xs" weight="700" color={t.colors.primary} numberOfLines={1} style={{ marginBottom: 2, marginLeft: 4 }}>{senderName}</Txt>}
        <Pressable onLongPress={onLongPress} delayLongPress={250} onPress={() => open(0)}
          style={{ padding: GAP, borderRadius: 18, borderWidth: 1.5, borderColor: mine ? '#8B5CF6' : t.colors.border,
            backgroundColor: mine ? (t.dark ? '#2A1758' : '#EDE7FF') : t.colors.bubbleTheirs }}>
          <View collapsable={false} style={{ width: W, flexDirection: 'row', flexWrap: 'wrap', gap: GAP }}>
            {shown.map((m, i) => (
              <AlbumTile key={m.id} msg={m} style={tileStyle(i)} more={i === 3 ? more : 0} onPress={() => open(i)} onLongPress={onLongPress} />
            ))}
          </View>
          <View collapsable={false} style={caption ? { paddingHorizontal: 6, paddingTop: 8, maxWidth: W } : { height: 0, overflow: 'hidden' }}>
            <Txt color={mine && !t.dark ? '#2A1F6E' : t.colors.text}>{caption}</Txt>
          </View>
          <Row gap={6} style={{ paddingHorizontal: 6, paddingTop: 8, paddingBottom: 2 }}>
            <Ionicons name={kinds.every((k) => k === 'video') ? 'videocam-outline' : 'image-outline'} size={17} color={mine && !t.dark ? '#4C3BB3' : t.colors.textMuted} />
            <Txt size="sm" color={mine && !t.dark ? '#4C3BB3' : t.colors.text} style={{ flex: 1 }} numberOfLines={1}>{label}</Txt>
            {failed && <Ionicons name="alert-circle" size={15} color="#F87171" />}
            <Txt size="xs" color={t.colors.textMuted} style={{ fontSize: 11 }}>{clockTime(head.sentAt)}</Txt>
            {mine && <Ticks state={selfChatState(head.conversationKey, useAuthStore.getState().userId, head.waitingNet ? 'sending' : head.state)} onDark={t.dark || onWallpaper} />}
          </Row>
        </Pressable>
      </View>
      {!mine && fwd}
    </View>
  )
}

/** One album tile: the picture (or a dark tile with ▶ for a video, "GIF" for a GIF); "+N" over the fourth. */
function AlbumTile({ msg, style, more, onPress, onLongPress }: { msg: ChatMessage; style: { width: number; height: number }; more: number; onPress: () => void; onLongPress: () => void }) {
  const t = useTheme()
  const b = msg.body
  const { uri, loading, error, needsTap, download } = useTransferMedia(b.transferId, b.mimeType, msg.localUri, b.fileName, msg.conversationKey)
  const isVideo = (b.mimeType ?? '').startsWith('video/')
  const isGif = b.mimeType === 'image/gif'
  return (
    <Pressable collapsable={false} onPress={needsTap && !uri ? download : onPress} onLongPress={onLongPress} delayLongPress={250}
      style={[style, { borderRadius: 12, overflow: 'hidden', backgroundColor: isVideo ? '#111' : t.colors.surfaceAlt, alignItems: 'center', justifyContent: 'center' }]}>
      {uri && !error && !isVideo ? <Image source={{ uri }} style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }} resizeMode="cover" /> : null}
      {isVideo && <View style={{ width: 38, height: 38, borderRadius: 19, backgroundColor: 'rgba(255,255,255,0.9)', alignItems: 'center', justifyContent: 'center' }}><Ionicons name="play" size={20} color="#111" style={{ marginLeft: 2 }} /></View>}
      {isGif && !more && <View style={{ position: 'absolute', left: 6, bottom: 6, paddingHorizontal: 5, borderRadius: 4, backgroundColor: 'rgba(0,0,0,0.55)' }}><Txt size="xs" weight="800" color="#fff">GIF</Txt></View>}
      {!uri && loading && !isVideo ? <ActivityIndicator color={t.colors.textMuted} /> : null}
      {needsTap && !uri ? <Ionicons name="download-outline" size={24} color={t.colors.textMuted} /> : null}
      {error && !isVideo ? <Ionicons name="image-outline" size={26} color={t.colors.textFaint} /> : null}
      {msg.state === 'sending' && <View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.25)', alignItems: 'center', justifyContent: 'center' }}><ActivityIndicator color="#fff" /></View>}
      {/* Always mounted (Fabric: children that come and go crash Android): hidden unless there are more items. */}
      <View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.5)', alignItems: 'center', justifyContent: 'center', opacity: more > 0 ? 1 : 0 }}>
        <Txt weight="800" color="#fff" style={{ fontSize: 30 }}>{`+${more}`}</Txt>
      </View>
    </Pressable>
  )
}

function groupReactions(reactions?: Record<string, string>): { emoji: string; users: string[] }[] {
  if (!reactions) return []
  const map = new Map<string, string[]>()
  for (const [user, emoji] of Object.entries(reactions)) {
    if (!map.has(emoji)) map.set(emoji, [])
    map.get(emoji)!.push(user)
  }
  return [...map.entries()].map(([emoji, users]) => ({ emoji, users }))
}

function ActionSheet({ msg, canEdit, onClose, onReact, onReply, onForward, onEdit, onDelete, onInfo, onCopy, starred, onStar, pinned, onPin, onSelect, onMoreEmoji, onTranslate, onSaveSticker, aiOff, kept, onKeep, onRemind, onTranscribe }:
  { msg: ChatMessage | null; canEdit: boolean; onClose: () => void; onReact: (e: string) => void; onReply: () => void; onForward: () => void; onEdit: () => void; onDelete: () => void; onInfo?: () => void; onCopy: () => void; starred: boolean; onStar: () => void; pinned: boolean; onPin: () => void; onSelect: () => void; onMoreEmoji: () => void; onTranslate: () => void; onSaveSticker: () => void; aiOff?: boolean; kept?: boolean; onKeep?: () => void; onRemind: () => void; onTranscribe?: () => void }) {
  const px = usePxT()
  const r8 = useR8T()
  const par = useParT()
  const ok = !!msg && !msg.deleted && !msg.undecryptable && !msg.body.viewOnce
  const t = useTheme()
  const tr = useT()
  const myId = useAuthStore((s) => s.userId)
  const canDelete = !!msg // delete for me works on any message; "for everyone" is offered only where allowed
  // Phone, 2 Dec: on edge-to-edge Android the sheet ran under the navigation bar and "Delete" (the last row)
  // was hidden there. Keep the sheet above the bar and size the list to the screen.
  const insets = useSafeAreaInsets()
  const { height: winH } = useWindowDimensions()
  const listMax = actionListMaxHeight(winH, insets.top + insets.bottom)
  return (
    <Modal visible={!!msg} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable onPress={onClose} style={{ flex: 1, backgroundColor: t.colors.overlay, justifyContent: 'flex-end' }}>
        <Pressable onPress={() => {}} style={{ backgroundColor: t.colors.surface, borderTopLeftRadius: 24, borderTopRightRadius: 24, borderWidth: 1, borderColor: t.colors.border, paddingBottom: 16 + insets.bottom, paddingTop: 8 }}>
          <View style={{ alignSelf: 'center', width: 36, height: 4, borderRadius: 2, backgroundColor: t.colors.textFaint, opacity: 0.5, marginBottom: 10 }} />
          <Row gap={6} style={{ justifyContent: 'space-around', paddingHorizontal: t.spacing.lg, paddingVertical: t.spacing.sm }}>
            {REACTION_EMOJIS.map((e) => {
              const chosen = !!myId && msg?.reactions?.[myId] === e
              return (
                <Pressable key={e} onPress={() => onReact(e)} hitSlop={6} accessibilityRole="button" accessibilityLabel={e}
                  style={({ pressed }) => [{ width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center', backgroundColor: chosen ? t.colors.accentSoft : t.colors.surfaceAlt, borderWidth: chosen ? 1.5 : 0, borderColor: t.colors.primary }, pressed && { transform: [{ scale: 1.15 }] }]}>
                  <EmojiGlyph size={28}>{e}</EmojiGlyph>
                </Pressable>
              )
            })}
            <Pressable onPress={onMoreEmoji} hitSlop={6} accessibilityRole="button" accessibilityLabel={par('par.moreEmoji')}
              style={({ pressed }) => [{ width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center', backgroundColor: t.colors.surfaceAlt }, pressed && { transform: [{ scale: 1.15 }] }]}>
              <Ionicons name="add" size={26} color={t.colors.textMuted} />
            </Pressable>
          </Row>
          <View style={{ height: 0.5, backgroundColor: t.colors.border, marginVertical: 6 }} />
          <ScrollView style={{ maxHeight: listMax }}>
          <SheetItem icon="arrow-undo" label={tr('chat.reply')} onPress={onReply} />
          {ok && !!msg?.body.text && <SheetItem icon="copy-outline" label={par('par.copy')} onPress={onCopy} />}
          {ok && !aiOff && !!msg?.body.text && !msg.body.sticker && <SheetItem icon="language-outline" label={par('par.ai.translate')} onPress={onTranslate} />}
          {ok && !!onTranscribe && <SheetItem icon="text-outline" label={r8('r8.tx.action')} onPress={onTranscribe} />}
          {ok && !!msg?.body.sticker && <SheetItem icon="heart-outline" label={par('par.st.save')} onPress={onSaveSticker} />}
          {!msg?.body.viewOnce && <SheetItem icon="arrow-redo" label={tr('chat.forward')} onPress={onForward} />}
          {ok && <SheetItem icon={starred ? 'star' : 'star-outline'} label={par(starred ? 'par.unstar' : 'par.star')} onPress={onStar} />}
          {ok && <SheetItem icon={pinned ? 'pin' : 'pin-outline'} label={par(pinned ? 'par.unpin' : 'par.pin')} onPress={onPin} />}
          {!!onKeep && <SheetItem icon={kept ? 'bookmark' : 'bookmark-outline'} label={r8(kept ? 'r8.unkeep' : 'r8.keep')} onPress={onKeep} />}
          {ok && <SheetItem icon="alarm-outline" label={r8('r8.rem.action')} onPress={onRemind} />}
          <SheetItem icon="checkmark-circle-outline" label={par('par.select')} onPress={onSelect} />
          {!!onInfo && <SheetItem icon="information-circle-outline" label={px('px.messageInfo')} onPress={onInfo} />}
          {canEdit && <SheetItem icon="create-outline" label={tr('common.edit')} onPress={onEdit} />}
          </ScrollView>
          {/* Always visible: the list above scrolls, Delete doesn't hide at its end. */}
          {canDelete && <SheetItem icon="trash-outline" label={tr('common.delete')} destructive onPress={onDelete} />}
        </Pressable>
      </Pressable>
    </Modal>
  )
}

/**
 * Message info for your own group message. Shows only what the server reported: reader names only
 * when the group shows them (and each reader allows it), read times only when that's on too,
 * delivery only when the group shows delivery information.
 */
function MessageInfoSheet({ groupId, myId, msg, nameOf, onClose }: { groupId: string; myId: string | null; msg: ChatMessage | null; nameOf: (id: string) => string; onClose: () => void }) {
  const t = useTheme()
  const px = usePxT()
  const settings = useQuery({ queryKey: ['group', groupId, 'settings'], queryFn: () => groupsApi.settings(groupId), enabled: !!msg, staleTime: 30_000 })
  // Members, for "Not delivered" (row 126): everyone who was in the group when it was sent and has no receipt yet.
  const members = useQuery({ queryKey: ['group', groupId, 'members'], queryFn: () => groupsApi.members(groupId), enabled: !!msg, staleTime: 60_000 })
  // Receipts arrive while the sheet is open (the member moves from "Delivered to" to "Read by", row 81): keep syncing.
  useEffect(() => {
    if (!msg) return
    const h = setInterval(() => { void useMessageStore.getState().sync() }, 4000)
    return () => clearInterval(h)
  }, [msg])
  const showReaders = settings.data ? settings.data.showReadReceipts : true
  const showTimes = settings.data ? settings.data.showReadTimestamps : true
  const showDelivery = settings.data ? settings.data.showDeliveryInfo : true
  return (
    <Modal visible={!!msg} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable onPress={onClose} style={{ flex: 1, backgroundColor: t.colors.overlay, justifyContent: 'flex-end' }}>
        <Pressable onPress={() => {}} style={{ maxHeight: '75%', backgroundColor: t.colors.surface, borderTopLeftRadius: 24, borderTopRightRadius: 24, borderWidth: 1, borderColor: t.colors.border, paddingBottom: 28, paddingTop: 8, paddingHorizontal: t.spacing.lg }}>
          <View style={{ alignSelf: 'center', width: 36, height: 4, borderRadius: 2, backgroundColor: t.colors.textFaint, opacity: 0.5, marginBottom: 10 }} />
          <Txt size="lg" weight="800" style={{ marginBottom: 8 }}>{px('px.messageInfo')}</Txt>
          <ScrollView>
            {!!msg && <MessageInfoLists msg={msg} members={members.data} myId={myId} nameOf={nameOf} showReaders={showReaders} showTimes={showTimes} showDelivery={showDelivery} />}
          </ScrollView>
        </Pressable>
      </Pressable>
    </Modal>
  )
}

function SheetItem({ icon, label, onPress, destructive }: { icon: keyof typeof Ionicons.glyphMap; label: string; onPress: () => void; destructive?: boolean }) {
  const t = useTheme()
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [{ paddingHorizontal: t.spacing.lg, paddingVertical: 14 }, pressed && { backgroundColor: t.colors.surfaceAlt }]}>
      <Row gap={14}>
        <Ionicons name={icon} size={22} color={destructive ? t.colors.danger : t.colors.text} />
        <Txt color={destructive ? t.colors.danger : undefined} weight="600">{label}</Txt>
      </Row>
    </Pressable>
  )
}

/** Delivery ticks: sent ✓, delivered ✓✓, read ✓✓ in cyan. `onDark` = drawn on a violet bubble / dark pill. */
function Ticks({ state, onDark = true }: { state: ChatMessage['state']; onDark?: boolean }) {
  const t = useTheme()
  const rl = useRListT()
  const base = onDark ? 'rgba(255,255,255,0.8)' : t.colors.textFaint
  // 3 Dec (phone): screen readers read a bubble as "3:54 pm, " — the tick had no label. Same words as the chat list.
  const label = rl(`rlist.tick.${state === 'sending' || state === 'failed' || state === 'read' || state === 'delivered' ? state : 'sent'}`)
  if (state === 'sending') return <Ionicons name="time-outline" size={12} color={base} accessibilityLabel={label} />
  if (state === 'failed') return <Ionicons name="alert-circle" size={12} color="#FECACA" accessibilityLabel={label} />
  if (state === 'read') return <Ionicons name="checkmark-done" size={16} color={t.colors.tickRead} accessibilityLabel={label} />
  if (state === 'delivered') return <Ionicons name="checkmark-done" size={14} color={base} accessibilityLabel={label} />
  return <Ionicons name="checkmark" size={14} color={base} accessibilityLabel={label} />
}

function StickerImage({ msg }: { msg: ChatMessage }) {
  const b = msg.body
  const { uri, loading } = useTransferMedia(b.transferId, b.mimeType, msg.localUri, b.fileName, msg.conversationKey)
  const t = useTheme()
  return (
    <View style={{ width: 160, height: 160, alignItems: 'center', justifyContent: 'center' }}>
      {uri ? <Image source={{ uri }} style={{ width: 160, height: 160 }} resizeMode="contain" /> : loading ? <ActivityIndicator color={t.colors.textMuted} /> : null}
    </View>
  )
}

/** Online sticker cell: animated WebP thumbnail, falling back to the GIF if this phone can't decode the WebP. */
function StickerThumb({ sticker }: { sticker: NetSticker }) {
  const [useGif, setUseGif] = useState(false)
  const uri = useGif && sticker.thumbGif ? sticker.thumbGif : sticker.thumb
  return <Image key={uri} source={{ uri }} style={{ flex: 1 }} resizeMode="contain" onError={() => { if (!useGif && sticker.thumbGif) setUseGif(true) }} />
}

type StickerSection = 'gifs' | 'stickers' | 'saved'
/** GIF / sticker results for this app run (TC-119: switching sections doesn't ask the server again). */
const pickerCache = new PickerCache<NetSticker[]>()
/** GIFs / stickers / favourites, shown inside the emoji panel (one panel for emoji, GIFs, stickers and favourites). */
function StickerPicker({ visible, section, height, onClose, onPick, onPickWeb, onPickGif, onPickSaved, onFromPhoto }: { visible: boolean; section: StickerSection; height: number; onClose: () => void; onPick: (emoji: string) => void; onPickWeb: (s: NetSticker) => void; onPickGif: (s: NetSticker) => void; onPickSaved: (s: SavedSticker) => void; onFromPhoto: () => void }) {
  const t = useTheme()
  const tr = useT()
  const web = stickerSearchEnabled
  const packFor = (sec: StickerSection) => packForSection(sec, web)
  const [pack, setPack] = useState(() => packFor(section))           // -1 = online stickers, -2 = GIFs, -3 = my stickers
  const [q, setQ] = useState('')
  const [items, setItems] = useState<NetSticker[]>([])
  const [loading, setLoading] = useState(false)
  const [failed, setFailed] = useState<'' | 'offline' | 'unavailable' | 'retry'>('')
  // TC-119: switching sections clears the grid and the search at once (no GIFs left in the stickers grid).
  const [shownSection, setShownSection] = useState(section)
  if (shownSection !== section) { setShownSection(section); setPack(packFor(section)); setItems([]); setQ(''); setFailed(''); setLoading(false) }
  const kind = kindOfPack(pack) ?? 'stickers'
  const saved = useChatExtras((st) => st.savedStickers)
  const par = useParT()
  const r8m = useR8MoreT()
  const stickerRouter = useRouter()
  const p = pack >= 0 ? STICKER_PACKS[pack] : null
  const seq = useRef(0)

  /** Load the grid for the current section + search. Cached for a few minutes; only the newest answer is shown. */
  async function load() {
    const k = kindOfPack(pack)
    if (!k) return
    const term = q.trim()
    const my = ++seq.current
    const cached = pickerCache.get(cacheKey(k, term), Date.now())
    if (cached) { setItems(cached); setFailed(''); setLoading(false); return }
    if (isOfflineNow()) { setItems([]); setFailed('offline'); setLoading(false); return }
    setLoading(true); setFailed('')
    try {
      const r = term ? await searchStickers(term, 0, 30, k) : await trendingStickers(0, 30, k)
      if (!isCurrent(my, seq.current)) return                  // the section or search changed meanwhile
      pickerCache.set(cacheKey(k, term), r, Date.now())
      setItems(r)
    } catch (e) {
      if (!isCurrent(my, seq.current)) return
      setItems([])
      setFailed(failureText(isOfflineNow() || isNetworkFailure(e), e instanceof NotAvailable))
    } finally {
      if (isCurrent(my, seq.current)) setLoading(false)
    }
  }
  // Section / pack open, or the search changed: load (search waits for typing to pause). Leaving cancels.
  useEffect(() => {
    if (!(visible && web && kindOfPack(pack))) { seq.current++; return }
    const h = setTimeout(() => { void load() }, q ? 350 : 0)
    return () => { clearTimeout(h) }
  }, [visible, pack, q]) // eslint-disable-line react-hooks/exhaustive-deps

  const pill = (active: boolean) => ({ paddingHorizontal: 12, paddingVertical: 6, borderRadius: 14, backgroundColor: active ? t.colors.primary : t.colors.surfaceAlt })
  if (!visible) return null
  void onClose
  return (
        <View style={{ height, paddingTop: 8 }}>
          {/* 5 Dec (owner): flexShrink 0 — a tall pack used to squeeze this row of packs to nothing ("the whole top disappears"). */}
          {section === 'stickers' && <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0, flexShrink: 0 }} contentContainerStyle={{ paddingHorizontal: 12, gap: 6 }}>
            {web && (
              <Pressable onPress={() => setPack(-1)} style={[pill(pack === -1), { flexDirection: 'row', alignItems: 'center', gap: 4 }]}>
                <Ionicons name="sparkles" size={13} color={pack === -1 ? '#fff' : t.colors.textMuted} />
                <Txt size="sm" weight="600" color={pack === -1 ? '#fff' : t.colors.textMuted}>{tr('stickers.online')}</Txt>
              </Pressable>
            )}
            {STICKER_PACKS.map((sp, i) => (
              <Pressable key={sp.key} onPress={() => setPack(i)} style={pill(i === pack)}>
                <Txt size="sm" weight="600" color={i === pack ? '#fff' : t.colors.textMuted}>{sp.title}</Txt>
              </Pressable>
            ))}
            <Pressable onPress={onFromPhoto} style={[pill(false), { flexDirection: 'row', alignItems: 'center', gap: 4 }]}>
              <Ionicons name="add" size={14} color={t.colors.primary} /><Txt size="sm" weight="600" color={t.colors.primary}>{tr('chat.fromPhoto')}</Txt>
            </Pressable>
            <Pressable onPress={() => { onClose(); stickerRouter.push('/stickers?create=1') }} style={[pill(false), { flexDirection: 'row', alignItems: 'center', gap: 4 }]} accessibilityRole="button">
              <Ionicons name="color-wand" size={14} color={t.colors.primary} /><Txt size="sm" weight="600" color={t.colors.primary}>{r8m('r8.sk.create')}</Txt>
            </Pressable>
          </ScrollView>}

          {pack === -3 ? (
            <FlatList
              data={saved}
              style={{ flex: 1 }}
              nestedScrollEnabled
              keyExtractor={(x) => x.id}
              numColumns={4}
              initialNumToRender={12} maxToRenderPerBatch={8} windowSize={5} removeClippedSubviews
              contentContainerStyle={{ padding: 8 }}
              ListEmptyComponent={<Txt muted style={{ textAlign: 'center', marginTop: 40, paddingHorizontal: 24 }}>{par('par.st.mineEmpty')}</Txt>}
              renderItem={({ item }) => (
                <Pressable onPress={() => onPickSaved(item)} onLongPress={() => Alert.alert(par('par.st.remove'), undefined, [{ text: tr('common.cancel'), style: 'cancel' }, { text: par('par.st.remove'), style: 'destructive', onPress: () => useChatExtras.getState().removeSticker(item.id) }])}
                  style={({ pressed }) => [{ flex: 1 / 4, aspectRatio: 1, padding: 4 }, pressed && { opacity: 0.6 }]}>
                  {item.emoji ? <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}><AnimatedEmoji emoji={item.emoji} size={52} /></View> : <Image source={{ uri: item.uri }} style={{ flex: 1 }} resizeMode="contain" />}
                </Pressable>
              )}
            />
          ) : pack === -1 || pack === -2 ? (
            <View style={{ flex: 1, paddingTop: 10 }}>
              <View style={{ marginHorizontal: 12, marginBottom: 8, height: 40, borderRadius: 14, backgroundColor: t.colors.surfaceAlt, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, gap: 8 }}>
                <Ionicons name="search" size={16} color={t.colors.textFaint} />
                <TextInput value={q} onChangeText={setQ} placeholder={pack === -2 ? par('par.gif.search') : tr('stickers.search')} placeholderTextColor={t.colors.textFaint} style={{ flex: 1, color: t.colors.text, fontSize: t.font.md, paddingVertical: 0 }} returnKeyType="search" />
              </View>
              {failed && items.length === 0 ? (
                <Pressable onPress={() => void load()} accessibilityRole="button" style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 8, paddingHorizontal: 24 }}>
                  <Ionicons name="cloud-offline-outline" size={30} color={t.colors.textFaint} />
                  {/* Plain words only (no raw error text): offline / no GIF provider / couldn't load — tap to retry. */}
                  <Txt muted style={{ textAlign: 'center' }}>{failed === 'offline' ? netNow('net.err.offline') : failed === 'unavailable' ? par('par.gif.unavailable') : tr('stickers.offline')}</Txt>
                </Pressable>
              ) : (
                <FlatList
                  data={items}
                  style={{ flex: 1 }}
                  nestedScrollEnabled
                  keyExtractor={(x) => x.id}
                  key={kind}
                  numColumns={kind === 'gifs' ? 2 : 3}
                  initialNumToRender={9} maxToRenderPerBatch={6} windowSize={5} removeClippedSubviews
                  contentContainerStyle={{ paddingHorizontal: 8, paddingBottom: 6 }}
                  ListEmptyComponent={loading ? <ActivityIndicator color={t.colors.primary} style={{ marginTop: 40 }} /> : <Txt muted style={{ textAlign: 'center', marginTop: 40 }}>{tr('stickers.none')}</Txt>}
                  ListFooterComponent={<Txt size="xs" faint style={{ textAlign: 'center', paddingVertical: 8 }}>{tr('stickers.powered')}</Txt>}
                  renderItem={({ item }) => (
                    <Pressable onPress={() => (kind === 'gifs' ? onPickGif(item) : onPickWeb(item))} style={({ pressed }) => [{ flex: kind === 'gifs' ? 1 / 2 : 1 / 3, aspectRatio: kind === 'gifs' ? Math.max(0.6, Math.min(1.8, item.w / item.h)) : 1, padding: 4 }, pressed && { opacity: 0.6 }]}>
                      <View style={{ flex: 1, borderRadius: 12, backgroundColor: t.colors.surfaceAlt, overflow: 'hidden' }}>
                        <StickerThumb sticker={item} />
                      </View>
                    </Pressable>
                  )}
                />
              )}
            </View>
          ) : p && (
            // 5 Dec (owner): the pack scrolls up and down inside the panel (it was a fixed block cut off at the bottom).
            // 29 Dec (tester row 55): a virtualised grid (only the rows on screen are drawn and animate), so it scrolls smoothly.
            <FlatList data={p.emojis} key={`pack-${p.key}`} keyExtractor={(e) => e} numColumns={4} style={{ flex: 1 }} nestedScrollEnabled keyboardShouldPersistTaps="always"
              initialNumToRender={12} maxToRenderPerBatch={8} windowSize={5} removeClippedSubviews
              contentContainerStyle={{ padding: 8 }}
              renderItem={({ item: e }) => <PackCell emoji={e} onPick={onPick} bg={t.colors.surfaceAlt} />} />
          )}
        </View>
  )
}

/** One sticker of a pack (row 55): memoised so scrolling never re-draws the cells already on screen. */
const PackCell = memo(function PackCell({ emoji, onPick, bg }: { emoji: string; onPick: (e: string) => void; bg: string }) {
  return (
    <Pressable onPress={() => onPick(emoji)} style={({ pressed }) => [{ flex: 1 / 4, aspectRatio: 1, padding: 4 }, pressed && { opacity: 0.6 }]}>
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', borderRadius: 14, backgroundColor: bg }}>
        <AnimatedEmoji emoji={emoji} size={56} thumb />
      </View>
    </Pressable>
  )
})

/** An emoji at full size: plain Text with a line box that fits the glyph (the themed Txt line height clips large emoji). */
function EmojiGlyph({ children, size }: { children: string; size: number }) {
  return <Text allowFontScaling={false} style={{ fontSize: size, lineHeight: Math.round(size * 1.25), textAlign: 'center', includeFontPadding: false, color: '#000' }}>{children}</Text>
}

/** "View status" under a status-mention message (contract §8). */
function StatusMentionLink({ author, statusId, onLongPress }: { author: string; statusId: string; onLongPress?: () => void }) {
  const t = useTheme()
  const router = useRouter()
  const r8m = useR8MoreT()
  return (
    <Pressable onPress={() => router.push(`/status/view?author=${encodeURIComponent(author)}&statusId=${encodeURIComponent(statusId)}`)} onLongPress={onLongPress} delayLongPress={250} accessibilityRole="link" style={({ pressed }) => [{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 6 }, pressed && { opacity: 0.6 }]}>
      <Ionicons name="aperture" size={16} color={t.colors.primary} />
      <Txt size="sm" weight="700" color={t.colors.primary}>{r8m('r8.sm.view')}</Txt>
    </Pressable>
  )
}

/**
 * 21 Dec (file/PDF crash: out of memory). A picked file at or above LARGE_FILE_BYTES (and on the app's own disk,
 * file://) is not read: `fileUri` sends it from disk and `head` (its first 1 MB) is enough for the safety check.
 * Smaller files are read whole as before (`bytes`). `bytes` null = read it yourself (unknown size / not file://).
 */
function readForSend(uri: string, knownSize?: number | null): { size: number; bytes: Uint8Array | null; fileUri?: string; head: Uint8Array | null } {
  const f = new File(uri)
  const size = f.size ?? knownSize ?? 0
  if (size >= LARGE_FILE_BYTES && uri.startsWith('file://')) {
    try {
      const h = f.open()
      try { return { size, bytes: new Uint8Array(0), fileUri: uri, head: h.readBytes(Math.min(size, 1024 * 1024)) } } finally { h.close() }
    } catch { /* can't read a piece: read it whole as before */ }
  }
  const bytes = f.bytesSync()
  return { size: bytes.length, bytes, head: bytes }
}
