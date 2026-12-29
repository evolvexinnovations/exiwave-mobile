import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useSec1228T } from '../../core/i18n/extra/sec1228'
import { ringsByAuthor, ringFor } from '../../features/status/statusRingModel'
import { mentionedChats, mentionMessages } from '../../features/home/mentionsModel'
import { ChatSelectBar } from '../../features/home/ChatSelectBar'
import { toggleKey } from '../../features/home/chatSelectModel'
import { r5Now } from '../../core/i18n/extra/r1205'
import { usePhotoUi } from '../../features/contacts/ProfilePhoto'
import { useR5T } from '../../core/i18n/extra/r1205'
import { useChatExtras } from '../../features/chat/chatExtras'
import { PeerLanguageTags } from '../../features/chat/LanguageTags'
import { ListEditor } from '../../features/chat/ListEditor'
import { useParT } from '../../core/i18n/extra/parity'
import { plainText } from '../../features/chat/formatting'
import { useFxhT } from '../../core/i18n/extra/fixesHome'
import { View, Text, FlatList, Pressable, RefreshControl, TextInput, ScrollView, Modal, Alert, Share, ActivityIndicator, Linking, BackHandler, Animated, Easing, PanResponder, useWindowDimensions } from 'react-native'
import { useRouter, useFocusEffect, type Href } from 'expo-router'
import { WithDisappearingBadge } from '../../features/home/DisappearingBadge'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { callsApi } from '../../modules/calls'
import { useRChatT } from '../../core/i18n/extra/r1116Chat'
import { LinearGradient } from 'expo-linear-gradient'
import { Screen, Txt, Row, Empty, Badge, GlassIconButton, Divider } from '../../ui/components'
import { PeerAvatar, GroupAvatar } from '../../ui/PhotoAvatar'
import { useTheme, BRAND } from '../../ui/theme'
import { useMessageStore, describeMessage, previewKindOf, type Conversation } from '../../features/chat/messageStore'
import { useT28 } from '../../core/i18n/extra/tester1228'
import { useDisplayName } from '../../features/chat/names'
import { useContacts, useMe } from '../../hooks/useMe'
import { VerifiedMark, VerifiedBadge, BADGE_SIZE } from '../../features/verified/VerifiedBadge'
import { useAuthStore } from '../../core/auth/authStore'
import { ChatActionsSheet } from '../../features/chat/ChatActionsSheet'
import { useChatPrefs, isMuted } from '../../features/chat/chatPrefs'
import { useGlobalSearch, type PersonResult } from '../../features/chat/search'
import { rConNow } from '../../core/i18n/extra/r1123Contacts'
import { greetingLine, greetingEmoji, firstName, quoteOfTheDay, slotOf } from '../../features/home/greeting'
import { useAppPrefs } from '../../core/prefs/appPrefs'
import { APP_CONFIG } from '../../core/config'
import { contactsApi } from '../../modules/contacts'
import { statusApi } from '../../modules/status'
import { groupsApi } from '../../modules/groups'
import { circlesApi } from '../../modules/circles'
import { useCreateCircle } from '../../features/communities/CreateCircleHost'
import { fromFeed, groupByAuthor } from '../../features/status/model'
import { shortTime, shortDate } from '../../shared/time'
import { r8Now as r8ChatNow } from '../../core/i18n/extra/round8chat'
import { useT, type StringKey } from '../../core/i18n'
import { useUiT } from '../../core/i18n/extra/ui'
import { Ionicons } from '@expo/vector-icons'
import { BrandLogo } from '../../features/calls/BrandLogo'
import { StatusList } from '../../features/status/StatusList'
import { BackupNudge } from '../../features/backup/BackupNudge'
import { ComposeStatus, type ComposeMode } from '../../features/status/ComposeStatus'
import { useW8T } from '../../core/i18n/extra/wave8'
import { useBizT } from '../../core/i18n/extra/business'
import { useHome1202T, home1202Now } from '../../core/i18n/extra/home1202'
import { isUnknownChat } from '../../features/home/unknownChats'
import { businessApi, type BusinessEntry } from '../../modules/business'
import { useBusinessOf } from '../../features/business/useBusiness'
import { useGroupCircles } from '../../features/communities/groupCircles'
import { useBusinessesOn } from '../../features/appFeatures/appFeatures'
import { useSegmentRequest, useHomeTab, fixedFilterFor, mentionBadge } from '../../features/home/homeTab'
import { useHome1214T } from '../../core/i18n/extra/home1214'
import { useGamesVisible } from '../../core/prefs/appPrefs'
import { useR8T } from '../../core/i18n/extra/round8more'
import { useR8Prefs, useLockedReveal } from '../../features/security/r8Prefs'
import { verifySecretCode } from '../../features/security/secretCode'
import { mightBeSecret } from '../../features/security/secretCodeModel'
import { authenticateForChat } from '../../core/chatLock'
import { SEGMENT_ORDER, segmentAfterSwipe, isHorizontalSwipe, swipeOutcome, dragOffset, showsInSegment, type Segment } from '../../features/home/homeTabs'
import { installEpoch } from '../../core/install/installEpoch'
import { hiddenBeforeInstall } from '../../core/install/installEpochModel'
import { useGroupDirectory, hydrateGroupDirectory, installGroupDirectory, lookUpUnknownGroups } from '../../features/home/groupDirectory'
import { groupNameFrom, memberGroups } from '../../features/home/groupDirectoryModel'
import { installCatchUp } from '../../core/realtime/catchUp'
import { useTyping } from '../../features/chat/typing'
import { listTypingText } from '../../features/home/listTyping'
import { TypingDots } from '../../features/home/TypingDots'
import { useQListT } from '../../core/i18n/extra/qa1109List'
import { phonebookName } from '../../features/contacts/phonebook'
import { selfChatState } from '../../features/chat/selfTicks'
import { searchMessages, searchableText, selfSearchWords, searchMeansMe } from '../../features/home/messageSearch'
import { headerLayout, listTickFor, reactionShown, reactionPreview, groupSenderPrefix, type ListTick } from '../../features/home/listModel'
import { useReactionActivity } from '../../features/home/reactionActivity'
import { useGroupMemberLine } from '../../features/home/groupMembersLine'
import { useRListT } from '../../core/i18n/extra/r1116List'
import { BirthdayBanner } from '../../features/reminders/BirthdayBanner'
import { CirclesBanner, CircleListCard, CirclesEmpty, AddCircleFab, CommunityAvatar } from '../../features/communities/CommunityUi'
import { useLkT } from '../../core/i18n/extra/look1221'
import { chatSections, type SectionItem } from '../../features/home/chatSections'
import { tabMenuItems, tabMenuRoute, type TabMenuItem } from '../../features/home/homeMenuItems'
import { useCircleArchive, visibleCircles } from '../../features/communities/circleArchive'
import { useU1222T, type U1222Key } from '../../core/i18n/extra/ui1222'
import { useCircleChatIds } from '../../features/communities/circleChats'
import { withoutCircleChats } from '../../features/communities/circleChatsModel'
import { pageSlideX, resetPageSlide } from '../../features/home/pageSlide'
import { useO4T } from '../../core/i18n/extra/owner1204'
import { useCmT } from '../../core/i18n/extra/community1130'
import type { CircleView } from '../../modules/types'
import { useSpT } from '../../core/i18n/extra/space1223'
import { useSpacePrefs } from '../../features/spaces/spacePrefs'
import { sortGroups, sortCircles } from '../../features/spaces/spaceModel'
import { useT7 } from '../../core/i18n/extra/tester1223'
import { errorMessage } from '../../shared/errors'
import { latestCallsByPeer, byActivity, callPreviewOf } from '../../features/home/callActivityModel'
import { useClearedCalls } from '../../features/chat/clearedCalls'

// Secondary filters (the segmented control above handles Chats / Groups / Circle).
type Filter = 'All' | 'Unread' | 'Favorites' | 'Unknown' | 'Mentions' | `list:${string}`
const FILTER_KEY: Record<'All' | 'Unread' | 'Favorites', StringKey> = { All: 'home.filter.all', Unread: 'home.filter.unread', Favorites: 'home.filter.favorites' }
const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

// Optional date organisation of the chat list. "All" is the normal messaging list (the default).
type DateMode = 'all' | 'year' | 'month'
const DATE_MODES: { mode: DateMode; label: StringKey; icon: keyof typeof Ionicons.glyphMap }[] = [
  { mode: 'all', label: 'home.dateMode.all', icon: 'chatbubbles-outline' },
  { mode: 'year', label: 'home.dateMode.year', icon: 'calendar-outline' },
  { mode: 'month', label: 'home.dateMode.month', icon: 'calendar' }
]

type MonthGroup = { month: number; count: number; convs: Conversation[] }
type YearGroup = { year: number; monthsActive: number; count: number; convs: Conversation[]; months: MonthGroup[] }

/**
 * Group conversations by the year & month of their latest activity (lastMessage.sentAt), newest
 * first. This is a VIEW over the one conversation list — a conversation is never duplicated or moved
 * between records; it simply appears under the year/month of its most recent message. Counts come
 * from the real data. Used only by the optional By-year / By-month modes.
 */
function buildYears(convs: Conversation[], createdAt: (c: Conversation) => string | undefined = () => undefined): YearGroup[] {
  const byYear = new Map<number, Map<number, Conversation[]>>()
  // A group with no messages yet is placed by when it was created (otherwise date views hid it).
  const when = (c: Conversation) => c.lastMessage?.sentAt ?? createdAt(c) ?? ''
  for (const c of convs) {
    const at = when(c)
    const d = at ? new Date(at) : null
    if (!d || isNaN(d.getTime())) continue
    const y = d.getFullYear()
    const m = d.getMonth()
    let months = byYear.get(y)
    if (!months) { months = new Map(); byYear.set(y, months) }
    const arr = months.get(m)
    if (arr) arr.push(c); else months.set(m, [c])
  }
  const byActivityDesc = (a: Conversation, b: Conversation) => when(b).localeCompare(when(a))
  return [...byYear.keys()].sort((a, b) => b - a).map((year) => {
    const monthsMap = byYear.get(year)!
    const months = [...monthsMap.keys()].sort((a, b) => b - a)
      .map((month) => ({ month, count: monthsMap.get(month)!.length, convs: [...monthsMap.get(month)!].sort(byActivityDesc) }))
    const convs = months.flatMap((m) => m.convs)
    return { year, monthsActive: months.length, count: convs.length, convs, months }
  })
}

// Session-persisted view state so switching tabs doesn't reset the user's choices.
const persisted: { mode: DateMode; segment: Segment } = { mode: 'all', segment: 'chats' }
function rememberMode(m: DateMode) { persisted.mode = m }
function rememberSegment(s: Segment) { persisted.segment = s }
const persistedYears = new Set<number>()
const persistedMonths = new Set<string>()
const monthKey = (year: number, month: number) => `${year}-${month}`

export default function ChatsScreen() {
  const t = useTheme()
  const tr = useT()
  const biz = useBizT()
  const u = useUiT()
  const router = useRouter()
  const sync = useMessageStore((s) => s.sync)
  const hydrate = useMessageStore((s) => s.hydrate)
  const conversations = useMessageStore((s) => s.conversations())
  const { byId, contacts, refetch: refetchContacts } = useContacts()
  const myId = useAuthStore((st) => st.userId)
  const [listsMenu, setListsMenu] = useState(false)
  const t28h = useT28()
  const h12 = useHome1202T()
  const me = useMe()
  const lang = useAppPrefs((st) => st.language)
  const showHomeGreeting = useAppPrefs((st) => st.showHomeGreeting)
  const hiddenGreetingSlots = useAppPrefs((st) => st.hiddenGreetingSlots)
  const pinned = useChatPrefs((st) => st.pinned)
  const favorites = useChatPrefs((st) => st.favorites)
  const mutedUntil = useChatPrefs((st) => st.mutedUntil)
  const archived = useChatExtras((st) => st.archived)
  const markedUnread = useChatExtras((st) => st.markedUnread)
  const lists = useChatExtras((st) => st.lists)
  const [listEditor, setListEditor] = useState<{ id: string | null; name: string } | null>(null)
  function editList(id: string) {
    const l = useChatExtras.getState().lists.find((x) => x.id === id)
    if (!l) return
    Alert.alert(l.name, undefined, [
      { text: par('par.ls.edit'), onPress: () => setListEditor({ id, name: l.name }) },
      { text: par('par.ls.delete'), style: 'destructive', onPress: () => { useChatExtras.getState().deleteList(id); if (filter === `list:${id}`) setFilter('All') } },
      { text: tr('common.cancel'), style: 'cancel' }
    ])
  }
  const [showArchived, setShowArchived] = useState(false)
  // Locked chats live in their own folder (WhatsApp). With a secret code set, the folder's entry is
  // hidden and typing the code in search opens it. Leaving the app closes it again (reveal → 0).
  const r8 = useR8T()
  const s28 = useSec1228T()
  const locked = useChatPrefs((st) => st.locked)
  const hasSecret = useR8Prefs((st) => st.hasSecret)
  const revealUntil = useLockedReveal((st) => st.until)
  const [showLockedWanted, setShowLocked] = useState(false)
  const showLocked = showLockedWanted && revealUntil !== 0
  async function openLockedFolder() {
    if (!(await authenticateForChat(r8('r8.cl.lockedChats')))) return
    useLockedReveal.getState().reveal(Date.now())
    setShowArchived(false); setShowLocked(true)
  }
  function closeLockedFolder() { setShowLocked(false); setSecretMatch(false); useLockedReveal.getState().hide() }
  // 29 Dec (tester row 38 + owner's 10-step mockup): the secret code typed in search shows ONE search result,
  // "Locked chats · N chats found · Tap to unlock". Nothing appears in the chat list itself; tapping the result asks
  // for the fingerprint / phone lock, then opens the Locked chats folder. Leaving the folder hides everything again
  // until the code is typed again.
  const [secretMatch, setSecretMatch] = useState(false)
  function onSearchText(v: string) {
    setQuery(v)
    setSecretMatch(false)
    if (!hasSecret || !mightBeSecret(v)) return
    void verifySecretCode(v).then((ok) => { if (ok) setSecretMatch(true) })
  }
  async function unlockFromSearch() {
    if (!(await authenticateForChat(r8('r8.cl.lockedChats')))) return
    useLockedReveal.getState().reveal(Date.now())
    setSecretMatch(false); setQuery(''); setSearchOpen(false); setShowArchived(false); setShowLocked(true)
  }
  const par = useParT()
  const [chipFilter, setFilter] = useState<Filter>('All')
  // 23 Dec (owner mockups: Group / Circle settings): default view, sort, list / card, member count.
  const sp = useSpT()
  const groupPrefs = useSpacePrefs((st) => st.groups)
  const circlePrefs = useSpacePrefs((st) => st.circles)
  // 14 Dec (owner): Mentions / Unknown are bottom-bar tabs now. On those tabs the screen is just that chat list:
  // the filter is fixed and the Chats section shows (no Status/Groups/Circle tabs, chips or greeting).
  const homeTab = useHomeTab((s) => s.tab)
  const fixed = fixedFilterFor(homeTab)
  const h14 = useHome1214T()
  const gamesVisible = useGamesVisible()
  const filter: Filter = fixed ?? chipFilter
  const [segmentState, setSegment] = useState<Segment>(persisted.segment)
  const segment: Segment = fixed ? 'chats' : segmentState
  useFocusEffect(useCallback(() => {
    if (!fixed) return undefined
    const sub = BackHandler.addEventListener('hardwareBackPress', () => { useHomeTab.getState().setTab('home'); return true })
    return () => sub.remove()
  }, [fixed]))
  const [actionFor, setActionFor] = useState<{ conv: Conversation; title: string } | null>(null)
  // 6 Dec: several chats selected (long-press, then tap others) → the selection bar acts on all of them.
  const [selectedChats, setSelectedChats] = useState<string[]>([])
  const selecting = selectedChats.length > 0
  useEffect(() => {
    if (!selecting) return
    const sub = BackHandler.addEventListener('hardwareBackPress', () => { setSelectedChats([]); return true })
    return () => sub.remove()
  }, [selecting])
  const pressRow = (c: Conversation, open: () => void) => () => { if (selecting) setSelectedChats((sel) => toggleKey(sel, c.key)); else open() }
  const longPressRow = (c: Conversation) => () => setSelectedChats((sel) => (sel.includes(c.key) ? sel : [...sel, c.key]))
  const [query, setQuery] = useState('')
  const [searchOpen, setSearchOpen] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const [menuOpen, setMenuOpen] = useState(false)
  const u22 = useU1222T()
  const [dateMode, setDateMode] = useState<DateMode>(persisted.mode)
  const [dateMenu, setDateMenu] = useState(false)
  const [openYears, setOpenYears] = useState<Set<number>>(() => new Set(persistedYears))
  const [openMonths, setOpenMonths] = useState<Set<string>>(() => new Set(persistedMonths))
  const [didAutoExpand, setDidAutoExpand] = useState(false)

  const myStatus = useQuery({ queryKey: ['status', 'mine'], queryFn: statusApi.mine, staleTime: 60_000 })
  const statusFeed = useQuery({ queryKey: ['status', 'feed'], queryFn: () => statusApi.feed(100), staleTime: 60_000 })
  const groups = useQuery({ queryKey: ['groups'], queryFn: async () => (await groupsApi.mine(0, 100)).items, staleTime: 60_000 })
  const createCircle = useCreateCircle()
  const circles = useQuery({ queryKey: ['circles'], queryFn: async () => (await circlesApi.mine('ACTIVE', 0, 100)).items, staleTime: 60_000, enabled: segment === 'communities' })
  // 17 Dec (owner's Circle UI): search + filter (All / Owned by me / Joined) on the Circle list.
  // 22 Dec (owner mockup): circles archived on this phone live under ⋮ → Archived circles.
  const archivedCircles = useCircleArchive((s) => s.ids)
  const toggleCircleArchive = useCircleArchive((s) => s.toggle)
  const [showArchivedCircles, setShowArchivedCircles] = useState(false)
  const circleLastAt = (c: CircleView) => (c.announcementGroupId ? conversations.find((x) => x.key === `group:${c.announcementGroupId}`)?.lastMessage?.sentAt : null) ?? c.updatedAt
  const circleRows = useMemo(() => sortCircles(visibleCircles(circles.data ?? [], archivedCircles, showArchivedCircles).map((c) => ({ c, name: c.name, lastAt: circleLastAt(c) })), circlePrefs.sort).map((x) => x.c),
    [circles.data, archivedCircles, showArchivedCircles, circlePrefs.sort, conversations]) // eslint-disable-line react-hooks/exhaustive-deps
  // 23 Dec (Circle settings → Default View → All Circles): public circles I haven't joined, under mine.
  // Circles are private (no public directory), so "All Circles" = mine plus the invitations waiting for me.
  const publicCircles = useQuery({ queryKey: ['circles', 'invited'], queryFn: async () => (await circlesApi.mine('INVITED', 0, 50)).items, staleTime: 60_000,
    enabled: segment === 'communities' && circlePrefs.view === 'all' })
  const otherCircles = useMemo(() => (publicCircles.data ?? []).filter((c) => !(circles.data ?? []).some((m) => m.id === c.id)), [publicCircles.data, circles.data])
  // 23 Dec (tester row 3): a circle's ⋮ opens a separate sheet over a dimmed screen (was a system dialog that blended in).
  const [circleSheet, setCircleSheet] = useState<CircleView | null>(null)
  function circleMenu(c: CircleView) { setCircleSheet(c) }
  function leaveCircle(c: CircleView) {
    Alert.alert(cm('cm.leave'), cm('cm.leaveQ', { name: c.name }), [{ text: cm('cm.cancel'), style: 'cancel' }, { text: cm('cm.leave'), style: 'destructive', onPress: async () => {
      try { await circlesApi.leave(c.id); await circles.refetch() } catch (e) { Alert.alert(cm('cm.leave'), errorMessage(e)) }
    } }], { cancelable: true })
  }
  const storyAuthors = useMemo(() => groupByAuthor(fromFeed(statusFeed.data ?? [])), [statusFeed.data])
  const unseenStatuses = storyAuthors.filter((a) => a.unseen > 0).length
  const w8 = useW8T()
  const qc = useQueryClient()
  const [composeStatus, setComposeStatus] = useState(false)
  const [composeMode, setComposeMode] = useState<ComposeMode>('text')

  // Until the phone's own chat history has loaded, "no chats yet" would be a lie: show a loader.
  const [loaded, setLoaded] = useState(false)
  const fx = useFxhT()
  const cm = useCmT()
  const lk = useLkT()
  useEffect(() => {
    // Group names / groups without messages come from the phone's saved copy first (offline, cold start).
    installGroupDirectory()
    void hydrateGroupDirectory()
    // Missed messages arrive on their own: socket (re)connect, network back, app foreground, message push.
    installCatchUp(() => useMessageStore.getState().sync())
    void hydrate().finally(() => setLoaded(true)).then(() => sync())
    const id = setInterval(() => void sync(), 15000)
    return () => clearInterval(id)
  }, [hydrate, sync])

  async function onRefresh() {
    setRefreshing(true)
    await sync().catch(() => {})
    await Promise.all([myStatus.refetch(), statusFeed.refetch(), groups.refetch(), segment === 'communities' ? circles.refetch() : Promise.resolve()])
    setRefreshing(false)
  }

  // Names: the live list first, then the copy saved on this phone (works offline and after a cold start).
  const groupDir = useGroupDirectory((st) => st.groups)
  const groupName = (id: string) => groupNameFrom(id, groups.data, groupDir, tr('group.default'))
  const groupMembers = (id: string) => groups.data?.find((g) => g.id === id)?.memberCount
  const groupCreatedAt = (id: string) => groups.data?.find((g) => g.id === id)?.createdAt ?? groupDir[id]?.createdAt
  const nameFor = (c: Conversation) => c.kind === 'group' ? groupName(c.peerId) : (byId.get(c.peerId)?.alias || byId.get(c.peerId)?.displayName || '')

  const searching = query.trim().length > 0
  // Opening the Groups tab starts on the "Default Group View" (All / Unread / Favorites) — adjusted while rendering.
  const [viewFor, setViewFor] = useState('')
  if (viewFor !== `${segment}:${groupPrefs.view}`) {
    setViewFor(`${segment}:${groupPrefs.view}`)
    if (segment === 'groups' && !fixed) setFilter(groupPrefs.view === 'unread' ? 'Unread' : groupPrefs.view === 'favorites' ? 'Favorites' : 'All')
  }
  // Only while this tab is on screen: the tab stays mounted under an open chat, and these listeners used to
  // answer the back button first — back from a locked chat closed the Locked chats folder (row 52, 23 Nov).
  useFocusEffect(useCallback(() => {
    if (!showArchived) return
    const sub = BackHandler.addEventListener('hardwareBackPress', () => { setShowArchived(false); return true })
    return () => sub.remove()
  }, [showArchived]))
  // Circle settings → Archived circles (22 Dec): open the list here.
  const archiveOpenRequested = useCircleArchive((s) => s.openRequested)
  useEffect(() => {
    if (!archiveOpenRequested) return
    useCircleArchive.getState().requestOpen(false)
    setShowArchivedCircles(true)
  }, [archiveOpenRequested])
  // Back leaves Archived circles (22 Dec).
  useFocusEffect(useCallback(() => {
    if (!showArchivedCircles) return
    const sub = BackHandler.addEventListener('hardwareBackPress', () => { setShowArchivedCircles(false); return true })
    return () => sub.remove()
  }, [showArchivedCircles]))
  useFocusEffect(useCallback(() => {
    if (!showLocked) return
    const sub = BackHandler.addEventListener('hardwareBackPress', () => { setShowLocked(false); useLockedReveal.getState().hide(); return true })
    return () => sub.remove()
  }, [showLocked]))

  // Android back closes the search first instead of leaving the app.
  const showSearchNow = searchOpen || query.trim().length > 0
  useEffect(() => {
    if (!showSearchNow) return
    const sub = BackHandler.addEventListener('hardwareBackPress', () => { setQuery(''); setSearchOpen(false); return true })
    return () => sub.remove()
  }, [showSearchNow])

  // A group you just created (or were added to) has no messages yet, so it isn't a "conversation" in the
  // message store — list it anyway, placed by when the group was created, so it shows up immediately.
  // The groups come from the saved directory merged with the live list, so a failed fetch (offline)
  // never drops them from the list.
  // 21 Dec (tester row 2): a circle's own chat lives in the Circle tab only, not in Chats / Groups.
  const circleChats = useCircleChatIds()
  // 29 Dec (tester row 71): a missed (or any) call moves that person's chat to the top, like a new message.
  const callLog = useQuery({ queryKey: ['calls'], queryFn: async () => (await callsApi.history(0, 100)).items, staleTime: 30_000, retry: false })
  const latestCalls = useMemo(() => latestCallsByPeer(callLog.data, myId), [callLog.data, myId])
  const clearedCalls = useClearedCalls((st) => st.clearedAt)
  const allConversations = useMemo(() => byActivity(withoutCircleChats(listWithEmptyGroups(), circleChats), latestCalls, clearedCalls), [conversations, groups.data, groupDir, circleChats, latestCalls, clearedCalls]) // eslint-disable-line react-hooks/exhaustive-deps
  // 23 Dec (phone test): the Unread chip counts only what this tab lists (Chats = people, Groups = groups).
  const chipUnread = useMemo(() => allConversations.filter((c) => showsInSegment(c.kind, segment, 'All', false) && (c.unread > 0 || markedUnread.includes(c.key)) && !isMuted(c.key) && !archived.includes(c.key)).length, [allConversations, segment, mutedUntil, markedUnread, archived]) // eslint-disable-line react-hooks/exhaustive-deps
  function listWithEmptyGroups(): Conversation[] {
    const have = new Set(conversations.map((c) => c.key))
    const mine = memberGroups(groupDir, groups.data)
    // 18 Dec (owner): after a fresh install without a backup, old groups wait until something new happens in
    // them (like WhatsApp); groups created after the install show at once.
    const empty: Conversation[] = mine.filter((g) => !have.has(`group:${g.id}`) && !hiddenBeforeInstall(g.createdAt, installEpoch()))
      .map((g) => ({ key: `group:${g.id}`, kind: 'group' as const, peerId: g.id, lastMessage: null, unread: 0 }))
    if (empty.length === 0) return conversations
    const created = new Map(mine.map((g) => [g.id, g.createdAt]))
    const at = (c: Conversation) => c.lastMessage?.sentAt ?? (c.kind === 'group' ? created.get(c.peerId) ?? '' : '')
    return [...conversations, ...empty].sort((a, b) => at(b).localeCompare(at(a)))
  }
  // Group chats whose name isn't known anywhere yet (e.g. more than 100 groups): look each up once.
  const groupIdsInList = useMemo(() => conversations.filter((c) => c.kind === 'group').map((c) => c.peerId), [conversations])
  useEffect(() => { if (!groups.isFetching) lookUpUnknownGroups(groupIdsInList, groups.data) }, [groupIdsInList, groups.data, groups.isFetching, groupDir])

  // 3 Dec: search also lists matching messages from every chat (not locked ones).
  const byConversation = useMessageStore((s) => s.byConversation)
  const messageHits = useMemo(() => (searching ? searchMessages(byConversation, query, locked) : []), [searching, byConversation, query, locked])
  // "now" only sets the 30-day window: taken once when the screen opens.
  const [openedAt] = useState(() => Date.now())
  const mentioned = useMemo(() => mentionedChats(byConversation, myId, openedAt), [byConversation, myId, openedAt])
  const mentionKeys = useMemo(() => new Set(mentioned.map((m) => m.key)), [mentioned])
  const unreadMentions = mentioned.reduce((a, m) => a + m.unread, 0)
  // 15 Dec (owner): the Mentions tab shows each message I was mentioned in, not the whole chat.
  const mentionItems = useMemo(() => (fixed === 'Mentions' ? mentionMessages(byConversation, myId, openedAt) : []), [fixed, byConversation, myId, openedAt])
  // Bottom-bar badges for Mentions / Unknown.
  const unreadUnknown = useMemo(() => conversations.filter((c) => c.unread > 0 && !isMuted(c.key) && !archived.includes(c.key) && isUnknownChat(c, myId, (id) => byId.get(id)?.alias)).length, [conversations, archived, myId, byId, mutedUntil]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { useHomeTab.setState({ unreadMentions, unreadUnknown }) }, [unreadMentions, unreadUnknown])
  // 17 Dec (TC17): each chat's unread mentions, for its purple @ badge in the list.
  useEffect(() => { useHomeTab.setState({ mentionsByKey: Object.fromEntries(mentioned.filter((m) => m.unread > 0).map((m) => [m.key, m.unread])) }) }, [mentioned])
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    // Searching looks through ALL chats: the Unread/Favorites chips and the Groups segment are hidden
    // while searching, so applying them made results silently go missing.
    const list = allConversations.filter((c) => {
      // Locked chats only show inside their folder (search doesn't find them either).
      if (locked.includes(c.key) !== showLocked) return false
      if (showLocked) return true
      // Archived chats live in their own list (search still finds them).
      if (!q && archived.includes(c.key) !== showArchived) return false
      if (!q && filter === 'Unread' && c.unread === 0 && !markedUnread.includes(c.key)) return false
      // 22 Dec (owner): Chats = people only, Groups = groups only.
      if (!showsInSegment(c.kind, segment, filter, !!q)) return false
      if (!q && filter === 'Favorites' && !favorites.includes(c.key)) return false
      // 2 Dec: chats with numbers that aren't saved (no contact name / alias).
      if (!q && filter === 'Unknown' && !isUnknownChat(c, myId, (id) => byId.get(id)?.alias)) return false
      // 6 Dec: chats where someone @mentioned me (last 30 days).
      if (!q && filter === 'Mentions' && !mentionKeys.has(c.key)) return false
      if (!q && filter.startsWith('list:') && !(lists.find((l) => `list:${l.id}` === filter)?.keys.includes(c.key))) return false
      if (!q) return true
      const self = c.kind === 'direct' && !!myId && c.peerId === myId ? `${selfSearchWords(tr('common.you'), r8ChatNow('r8.self.hint'))} me ${r5Now('r5.me.label')}`.toLowerCase() : ''
      const hay = `${nameFor(c)} ${self} ${c.lastMessage?.body.text ?? ''}`.toLowerCase()
      return hay.includes(q)
    })
    // 6 Dec: searching "you" / "me" puts my own chat first.
    if (q) return [...list].sort((a, b) => Number(!!myId && b.kind === 'direct' && b.peerId === myId && searchMeansMe(q, ['you', 'me', tr('common.you'), r5Now('r5.me.label')])) - Number(!!myId && a.kind === 'direct' && a.peerId === myId && searchMeansMe(q, ['you', 'me', tr('common.you'), r5Now('r5.me.label')])))
    // 23 Dec: Groups tab — "Sort Groups By" (recently active / newest first / A–Z); pins still come first.
    const base = segment === 'groups' && groupPrefs.sort !== 'recent'
      ? sortGroups(list.map((c) => ({ c, name: nameFor(c), lastAt: c.lastMessage?.sentAt ?? null, createdAt: c.kind === 'group' ? groupCreatedAt(c.peerId) ?? null : null })), groupPrefs.sort).map((x) => x.c)
      : list
    // Pinned chats float to the top, in pin order; the rest stay newest-first.
    if (pinned.length === 0) return base
    const rank = (c: Conversation) => { const i = pinned.indexOf(c.key); return i === -1 ? Number.MAX_SAFE_INTEGER : i }
    return [...base].sort((a, b) => rank(a) - rank(b))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [allConversations, filter, segment, query, groups.data, groupDir, byId, pinned, favorites, archived, showArchived, markedUnread, lists, locked, showLocked, mentionKeys, groupPrefs.sort])
  // 21 Dec (owner's reference): the plain Chats list in parts — Pinned, Recent Chats, Groups.
  const sectionsOn = segment === 'chats' && filter === 'All' && !query.trim() && !showArchived && !fixed
  // 28 Dec (tester row 24 + owner's picture): the Groups tab starts with "Groups (N)".
  const groupsHeading = segment === 'groups' && !query.trim() && !showArchived && !fixed && filtered.length > 0
  const listItems: SectionItem<Conversation>[] = useMemo(() => (sectionsOn ? chatSections(filtered, pinned)
    : [...(groupsHeading ? [{ kind: 'header' as const, key: 'h-groups-n', section: 'groups' as const }] : []), ...filtered.map((c) => ({ kind: 'chat' as const, key: c.key, conv: c }))]), [sectionsOn, filtered, pinned, groupsHeading])
  // …and a group that belongs to a circle says which, above its name ("Evolve X Innovations ›").
  const groupCircles = useGroupCircles(segment === 'groups')
  const archivedConvs = useMemo(() => allConversations.filter((c) => archived.includes(c.key) && !locked.includes(c.key) && showsInSegment(c.kind, segment, 'All', false)), [allConversations, archived, segment, locked])
  const lockedCount = useMemo(() => allConversations.filter((c) => locked.includes(c.key)).length, [allConversations, locked])
  const archivedUnread = archivedConvs.filter((c) => c.unread > 0).length
  // Private group invites waiting for me (people my "who can add me" setting didn't let add me directly).
  const groupInvites = useQuery({ queryKey: ['groupInvites'], queryFn: async () => (await groupsApi.myInvites(0, 50)).items, staleTime: 60_000 })
  const inviteCount = groupInvites.data?.length ?? 0

  const search = useGlobalSearch(query, contacts, myId)
  // Businesses match the same search (name, @handle or phone number), debounced so typing doesn't flood the directory.
  // 13 Dec: hidden everywhere while the super admin's "Businesses in the app" switch is off.
  const bizOn = useBusinessesOn()
  const [bizQ, setBizQ] = useState('')
  useEffect(() => { const h = setTimeout(() => setBizQ(query.trim()), 350); return () => clearTimeout(h) }, [query])
  const bizSearch = useQuery({ queryKey: ['business-directory', bizQ], queryFn: () => businessApi.directory(bizQ), enabled: bizOn && bizQ.length >= 2, staleTime: 60_000 })

  const years = useMemo(() => {
    const created = new Map(memberGroups(groupDir, groups.data).map((g) => [g.id, g.createdAt]))
    return buildYears(filtered, (c) => (c.kind === 'group' ? created.get(c.peerId) ?? groupDir[c.peerId]?.createdAt : undefined))
  }, [filtered, groups.data, groupDir])
  const dateView = !searching && dateMode !== 'all'

  // When first entering a date view, open the most recent year (and, in By-month, its latest month).
  // (Adjusted during render, React's pattern for "state that follows data", not in an effect.)
  if (dateView && !didAutoExpand && years.length > 0) {
    setDidAutoExpand(true)
    if (persistedYears.size === 0) {
      setOpenYears(new Set([years[0].year]))
      if (years[0].months[0]) setOpenMonths(new Set([monthKey(years[0].year, years[0].months[0].month)]))
    }
  }
  // Remember expanded years/months for this session (survives switching tabs).
  useEffect(() => { persistedYears.clear(); openYears.forEach((y) => persistedYears.add(y)) }, [openYears])
  useEffect(() => { persistedMonths.clear(); openMonths.forEach((x) => persistedMonths.add(x)) }, [openMonths])

  function chooseMode(m: DateMode) { rememberMode(m); setDateMode(m); setDateMenu(false) }
  function chooseSegment(s: Segment) { rememberSegment(s); setSegment(s) }
  // 28 Dec (tester row 2): a notification opened a group → when its chat closes, Groups (or Circles) is showing.
  // Followed by subscription (a request can arrive before this screen mounts — a cold start from the notification).
  useEffect(() => {
    const apply = (want: Segment | null) => {
      if (!want) return
      useSegmentRequest.getState().clear()
      if (useHomeTab.getState().tab !== 'home') useHomeTab.getState().setTab('home')
      rememberSegment(want); setSegment(want)
    }
    const unsub = useSegmentRequest.subscribe((st) => apply(st.want))
    const pending = useSegmentRequest.getState().want
    if (pending) queueMicrotask(() => apply(pending))
    return unsub
  }, [])
  function toggleYear(year: number) {
    setOpenYears((prev) => { const n = new Set(prev); n.has(year) ? n.delete(year) : n.add(year); return n })
  }
  function toggleMonth(year: number, month: number) {
    const k = monthKey(year, month)
    setOpenMonths((prev) => { const n = new Set(prev); n.has(k) ? n.delete(k) : n.add(k); return n })
  }

  const openConv = (c: Conversation) => router.push({ pathname: '/chat/[id]', params: { id: c.peerId, kind: c.kind } })

  // Rows for the date views. By-year: year headers → conversations. By-month: year → month → conversations.
  type HRow =
    | { kind: 'year'; y: YearGroup }
    | { kind: 'month'; year: number; m: MonthGroup }
    | { kind: 'conv'; conv: Conversation }
  const dateRows: HRow[] = useMemo(() => {
    const out: HRow[] = []
    for (const y of years) {
      out.push({ kind: 'year', y })
      if (!openYears.has(y.year)) continue
      if (dateMode === 'year') {
        for (const c of y.convs) out.push({ kind: 'conv', conv: c })
      } else {
        for (const m of y.months) {
          out.push({ kind: 'month', year: y.year, m })
          if (openMonths.has(monthKey(y.year, m.month))) for (const c of m.convs) out.push({ kind: 'conv', conv: c })
        }
      }
    }
    return out
  }, [years, openYears, openMonths, dateMode])

  const curMode = DATE_MODES.find((m) => m.mode === dateMode)!
  const showSearch = searchOpen || searching
  // Chats, Status, Groups, Communities (Status right after Chats, like WhatsApp).
  // 23 Nov (row 76): the Communities tab is called "Circle" (same screen, same data).
  const segLabel: Record<Segment, string> = { chats: u('ui.seg.chats'), status: w8('w8.seg.status'), groups: u('ui.seg.groups'), communities: cm('cm.title') }
  const segments: { key: Segment; label: string }[] = SEGMENT_ORDER.map((key) => ({ key, label: segLabel[key] }))
  // Chats with something unread, per tab (archived / locked ones don't count, like the bottom bar).
  const segUnread = useMemo(() => {
    const live = (c: Conversation) => (c.unread > 0 || markedUnread.includes(c.key)) && !archived.includes(c.key) && !locked.includes(c.key)
    return {
      // 23 Dec (tester row 6): Chats counts 1:1 chats only; a group's unread counts on Groups only.
      chats: allConversations.filter((c) => c.kind !== 'group' && live(c) && !isMuted(c.key)).length,
      groups: allConversations.filter((c) => c.kind === 'group' && live(c)).length,
      communities: conversations.filter((c) => c.kind === 'group' && circleChats.has(c.peerId.toLowerCase()) && live(c)).length
    } as Record<string, number>
  }, [allConversations, conversations, circleChats, markedUnread, archived, locked, mutedUntil]) // eslint-disable-line react-hooks/exhaustive-deps

  // Swipe left/right anywhere on the list to move between the top tabs. The content follows the finger,
  // slides out, and the next tab slides in once it has rendered off-screen (no flicker). Plain
  // react-native PanResponder + Animated (native driver): no new dependency.
  const { width: screenW } = useWindowDimensions()
  // The drag moves only the content under the top tabs (3 Dec owner request; TC-222/223 had moved the whole page).
  const dragX = pageSlideX
  useFocusEffect(useCallback(() => () => resetPageSlide(), []))
  // Plain mutable object read by the gesture callbacks (kept in step after each render).
  const swipeRef = useRef({ segment: persisted.segment, enabled: true, width: screenW, chipTouch: false, busy: false })
  useEffect(() => {
    swipeRef.current.segment = segment
    swipeRef.current.enabled = !showSearch && !fixed
    swipeRef.current.width = screenW
  }, [segment, showSearch, screenW, fixed])
  // eslint-disable-next-line react-hooks/refs -- the refs are read only inside gesture callbacks, never during render
  const [pan] = useState(() => PanResponder.create({
    onMoveShouldSetPanResponder: (_, g) => {
      const st = swipeRef.current
      return st.enabled && !st.busy && !st.chipTouch && isHorizontalSwipe(g.dx, g.dy)
    },
    onPanResponderTerminationRequest: () => false,
    onPanResponderMove: (_, g) => { dragX.setValue(dragOffset(g.dx, swipeRef.current.segment)) },
    onPanResponderRelease: (_, g) => {
      const st = swipeRef.current
      const dir = swipeOutcome(g.dx, g.vx, st.width)
      const target = dir === 0 ? null : segmentAfterSwipe(st.segment, dir)
      if (!target) { Animated.spring(dragX, { toValue: 0, useNativeDriver: true, bounciness: 4 }).start(); return }
      st.busy = true
      // Out: the current section leaves completely; in: the next one comes from the other side (adjacent pages).
      Animated.timing(dragX, { toValue: dir * st.width, duration: 160, easing: Easing.in(Easing.quad), useNativeDriver: true }).start(() => {
        rememberSegment(target)
        st.segment = target
        setSegment(target)
        dragX.setValue(-dir * st.width)
        Animated.timing(dragX, { toValue: 0, duration: 220, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start(() => { st.busy = false })
      })
    },
    onPanResponderTerminate: () => { Animated.spring(dragX, { toValue: 0, useNativeDriver: true }).start() }
  }))
  // Narrow phones: smaller icons, Businesses moves into the ⋮ menu, so "ExiWave" never wraps.
  const hl = headerLayout(screenW)

  // 3 Dec (owner): the top tabs stay in place; only the content under them slides between Chats, Status,
  // Groups and Circle (the whole screen used to move, bottom bar included).
  // Segmented pill: Chats | Status | Groups | Circle (status lives in its own tab, not above the chats)
  const segmentPill = (
    <View style={{ marginHorizontal: t.spacing.lg, marginBottom: t.spacing.sm, flexDirection: 'row', alignItems: 'center', backgroundColor: t.colors.glassCard, borderWidth: 1, borderColor: t.colors.glassBorder, borderRadius: 18, padding: 3 }}>
      {segments.map((s, i) => {
        const active = segment === s.key
        const prevActive = segments[i - 1]?.key === segment
        return (
          <View key={s.key} style={{ flex: 1, flexDirection: 'row', alignItems: 'center' }}>
            {i > 0 && <View style={{ width: 1, height: 16, backgroundColor: active || prevActive ? 'transparent' : t.colors.border }} />}
            <Pressable onPress={() => chooseSegment(s.key)} style={({ pressed }) => [{ flex: 1, minHeight: 36, borderRadius: 13, overflow: 'hidden' }, pressed && !active && { opacity: 0.7 }]}>
              {active
                ? <LinearGradient colors={t.colors.accentGradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}><Txt size="sm" weight="800" color="#fff" numberOfLines={1}>{s.label}</Txt></LinearGradient>
                : <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}><Txt size="sm" weight="600" muted numberOfLines={1}>{s.label}</Txt></View>}
              {s.key === 'status' && unseenStatuses > 0 && !active && <View style={{ position: 'absolute', top: 6, right: 8, width: 8, height: 8, borderRadius: 4, backgroundColor: t.colors.primary }} />}
              {/* 22 Dec: groups / circles no longer show in Chats, so their tabs say when something is unread. */}
              {(s.key === 'chats' || s.key === 'groups' || s.key === 'communities') && !active && segUnread[s.key] > 0 && (
                <View style={{ position: 'absolute', top: 3, right: 4, minWidth: 16, minHeight: 16, borderRadius: 8, paddingHorizontal: 4, backgroundColor: t.colors.primary, alignItems: 'center', justifyContent: 'center' }}>
                  <Txt size="xs" weight="800" color="#fff" style={{ fontSize: 9, lineHeight: 12 }}>{segUnread[s.key] > 99 ? '99+' : segUnread[s.key]}</Txt>
                </View>
              )}
            </Pressable>
          </View>
        )
      })}
    </View>
  )

  // 24 Dec: wrappers whose children come and go stay real views (collapsable={false}) — a flattened wrapper with a
  // child inserted later is what crashed Android's renderer ("addViewAt … already has a parent", see profile.tsx).
  const renderHeader = () => (
    <View collapsable={false}>
      {searching && secretMatch && lockedCount > 0 && (
        <Pressable onPress={() => { void unlockFromSearch() }} accessibilityRole="button" accessibilityLabel={`${r8('r8.cl.lockedChats')}, ${(lockedCount === 1 ? s28('lk.found1') : s28('lk.foundN')).replace('{n}', String(lockedCount))}`}
          style={({ pressed }) => [{ marginHorizontal: t.spacing.lg, marginVertical: 8, padding: 14, borderRadius: 16, borderWidth: 1, borderColor: t.colors.glassBorder, backgroundColor: t.colors.glassCard, flexDirection: 'row', alignItems: 'center', gap: 12 }, pressed && { opacity: 0.8 }]}>
          <View style={{ width: 44, height: 44, borderRadius: 14, backgroundColor: t.colors.primary + '1F', alignItems: 'center', justifyContent: 'center' }}><Ionicons name="lock-closed" size={22} color={t.colors.primary} /></View>
          <View style={{ flex: 1 }}>
            <Txt weight="800">{r8('r8.cl.lockedChats')}</Txt>
            <Txt size="xs" muted>{(lockedCount === 1 ? s28('lk.found1') : s28('lk.foundN')).replace('{n}', String(lockedCount))}</Txt>
          </View>
          <Ionicons name="chevron-forward" size={18} color={t.colors.textFaint} />
        </Pressable>
      )}
      {segment === 'chats' && <BackupNudge />}
      {segment !== 'communities' && segment !== 'status' && !searching && !showArchived && inviteCount > 0 && (
        <Pressable onPress={() => router.push('/group-invites' as never)} accessibilityRole="button" style={({ pressed }) => [{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: t.spacing.lg, paddingVertical: 10 }, pressed && { backgroundColor: t.colors.surfaceAlt }]}>
          <View style={{ width: AVATAR, alignItems: 'center' }}><Ionicons name="mail-unread-outline" size={22} color={t.colors.primary} /></View>
          <Txt weight="700" style={{ flex: 1 }}>{par('par.invites.banner', { n: inviteCount })}</Txt>
          <Ionicons name="chevron-forward" size={18} color={t.colors.textFaint} />
        </Pressable>
      )}
      {segment !== 'communities' && segment !== 'status' && !searching && showLocked && (
        <Pressable onPress={closeLockedFolder} accessibilityRole="button" accessibilityLabel={r8('r8.cl.back')} style={({ pressed }) => [{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: t.spacing.lg, paddingVertical: 10 }, pressed && { opacity: 0.6 }]}>
          <Ionicons name="chevron-back" size={22} color={t.colors.text} />
          <View style={{ flex: 1 }}>
            <Txt weight="800" size="lg">{r8('r8.cl.lockedChats')}</Txt>
            <Txt size="xs" muted>{r8('r8.cl.lockedHint')}</Txt>
          </View>
          <Ionicons name="lock-closed" size={18} color={t.colors.textFaint} />
        </Pressable>
      )}
      {segment !== 'communities' && segment !== 'status' && !searching && !showLocked && !showArchived && !hasSecret && lockedCount > 0 && (
        <Pressable onPress={() => { void openLockedFolder() }} accessibilityRole="button" accessibilityLabel={r8('r8.cl.lockedChats')} style={({ pressed }) => [{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: t.spacing.lg, paddingVertical: 10 }, pressed && { backgroundColor: t.colors.surfaceAlt }]}>
          <View style={{ width: AVATAR, alignItems: 'center' }}><Ionicons name="lock-closed-outline" size={22} color={t.colors.primary} /></View>
          <Txt weight="700" style={{ flex: 1 }}>{r8('r8.cl.lockedChats')}</Txt>
          {/* 29 Dec (tester row 33): no count - how many chats are locked is itself private. */}
        </Pressable>
      )}
      {segment !== 'communities' && segment !== 'status' && !searching && !showLocked && (showArchived ? (
        <Pressable onPress={() => setShowArchived(false)} accessibilityRole="button" style={({ pressed }) => [{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: t.spacing.lg, paddingVertical: 10 }, pressed && { opacity: 0.6 }]}>
          <Ionicons name="chevron-back" size={22} color={t.colors.text} />
          <View style={{ flex: 1 }}>
            <Txt weight="800" size="lg">{par('par.archived')}</Txt>
            <Txt size="xs" muted>{par('par.archivedHint')}</Txt>
          </View>
        </Pressable>
      ) : archivedConvs.length > 0 ? (
        // 21 Dec (owner's reference): a glowing card — icon tile, "Archived groups" (Groups tab) / "Archived", count, ›.
        <Pressable onPress={() => setShowArchived(true)} accessibilityRole="button" accessibilityLabel={`${par('par.archived')} ${archivedConvs.length}`} style={({ pressed }) => [{ flexDirection: 'row', alignItems: 'center', gap: 12, marginHorizontal: t.spacing.lg, marginBottom: 6, paddingHorizontal: 14, paddingVertical: 12, borderRadius: 18, backgroundColor: t.colors.glassCard, borderWidth: 1, borderColor: t.colors.glassBorder }, pressed && { opacity: 0.8 }]}>
          <View style={{ width: 38, height: 38, borderRadius: 12, backgroundColor: t.colors.accentSoft, alignItems: 'center', justifyContent: 'center' }}><Ionicons name="archive" size={20} color={BRAND.purple} /></View>
          <Txt weight="700" size="lg" style={{ flex: 1 }}>{segment === 'groups' ? lk('lk.gr.archived') : par('par.archived')}</Txt>
          <View style={{ minWidth: 28, minHeight: 26, borderRadius: 9, paddingHorizontal: 8, backgroundColor: t.colors.surfaceAlt, alignItems: 'center', justifyContent: 'center' }}><Txt size="sm" weight="800" color={archivedUnread ? BRAND.purple : t.colors.text}>{archivedUnread || archivedConvs.length}</Txt></View>
          <Ionicons name="chevron-forward" size={18} color={t.colors.textMuted} />
        </Pressable>
      ) : null)}
    </View>
  )

  // 5 Dec (owner mockup): swiping between Chats / Status / Groups / Circles moves only the list — the brand bar,
  // the greeting / announcement, the tabs and the filter chips stay where they are.
  const fixedGreeting = (
    <View collapsable={false}>
      {/* Settings → Account → "Greeting messages" toggle (7 Dec): the hello + quote strip only, not the birthday banner. */}
      {showHomeGreeting && !hiddenGreetingSlots.includes(slotOf()) && <GreetingStrip greeting={greetingLine(lang, firstName(me.data?.displayName))} emoji={greetingEmoji()} quote={quoteOfTheDay(lang)} />}
      {/* Birthdays / important dates today (row 42, 23 Nov): all day long, under the greeting. */}
      <BirthdayBanner />
    </View>
  )
  const fixedFilters = (
    <View collapsable={false}>
      {segment !== 'communities' && segment !== 'status' && !showArchived && !showLocked && (
        <Row style={{ paddingHorizontal: t.spacing.lg, paddingBottom: t.spacing.sm, gap: 8 }}>
          {/* 29 Dec (tester row 61): compact chips (32 high, 12 side padding, 6 apart) so Lists never slides under the filter button. */}
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6, paddingRight: 4, paddingTop: 2 }} style={{ flex: 1 }}
            onTouchStart={() => { swipeRef.current.chipTouch = true }} onTouchEnd={() => { swipeRef.current.chipTouch = false }} onTouchCancel={() => { swipeRef.current.chipTouch = false }}>
            {/* 28 Dec (owner's mockup): All · Unread (count badge) · ⭐ Favorites · 📁 Lists ▾ — the lists, Unknown and
                New list live in the Lists menu instead of a chip each. */}
            {(['All', 'Unread', 'Favorites'] as Filter[]).map((f) => (
              <Pressable key={f} collapsable={false} onPress={() => setFilter(f)} accessibilityRole="button" accessibilityState={{ selected: filter === f }}
                style={{ paddingHorizontal: 12, minHeight: 32, borderRadius: 16, marginTop: 6, backgroundColor: filter === f ? t.colors.accentSoft : 'transparent', alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 4, borderWidth: 1.5, borderColor: filter === f ? `rgba(${BRAND.accentRgb},0.75)` : t.colors.border }}>
                {f === 'Favorites' && <Ionicons name={filter === f ? 'star' : 'star-outline'} size={14} color={filter === f ? t.colors.text : t.colors.textMuted} />}
                <Txt size="sm" weight="700" color={filter === f ? t.colors.text : t.colors.textMuted}>{tr(FILTER_KEY[f as 'All'])}</Txt>
                {f === 'Unread' && chipUnread > 0 && (
                  <View style={{ position: 'absolute', top: -8, right: -8, minWidth: 20, minHeight: 20, borderRadius: 10, backgroundColor: t.colors.primary, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 5 }}>
                    <Txt style={{ fontSize: 11, lineHeight: 14 }} weight="800" color="#fff">{chipUnread > 99 ? '99+' : chipUnread}</Txt>
                  </View>
                )}
              </Pressable>
            ))}
            {(() => {
              const activeList = filter.startsWith('list:') ? lists.find((l) => `list:${l.id}` === filter) : undefined
              const on = !!activeList || filter === 'Unknown'
              const label = activeList?.name ?? (filter === 'Unknown' ? t28h('t28.chip.unknown') : t28h('t28.chip.lists'))
              const open = () => setListsMenu(true)
              return (
                <Pressable collapsable={false} onPress={open} onLongPress={activeList ? () => editList(activeList.id) : undefined} accessibilityRole="button" accessibilityLabel={label}
                  style={{ paddingHorizontal: 10, minHeight: 32, borderRadius: 16, marginTop: 6, backgroundColor: on ? t.colors.accentSoft : 'transparent', alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 4, borderWidth: 1.5, borderColor: on ? `rgba(${BRAND.accentRgb},0.75)` : t.colors.border }}>
                  <Ionicons name="folder-outline" size={14} color={on ? t.colors.text : t.colors.textMuted} />
                  <Txt size="sm" weight="700" color={on ? t.colors.text : t.colors.textMuted} numberOfLines={1} style={{ maxWidth: 96 }}>{label}</Txt>
                  <Ionicons name="chevron-down" size={13} color={on ? t.colors.text : t.colors.textMuted} />
                  {!on && unreadUnknown > 0 && <View style={{ position: 'absolute', top: -3, right: -1, width: 10, height: 10, borderRadius: 5, backgroundColor: BRAND.pink }} />}
                </Pressable>
              )
            })()}
          </ScrollView>
          {/* Optional date organisation — default is All chats */}
          <Pressable onPress={() => setDateMenu(true)} accessibilityRole="button" accessibilityLabel={tr(curMode.label)} style={{ width: 32, height: 32, borderRadius: 16, marginTop: 8, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: dateMode === 'all' ? t.colors.border : `rgba(${BRAND.accentRgb},0.55)`, backgroundColor: dateMode === 'all' ? 'transparent' : t.colors.accentSoft }}>
            <Ionicons name="options-outline" size={18} color={dateMode === 'all' ? t.colors.textMuted : t.colors.primary} />
          </Pressable>
        </Row>
      )}
      {listsMenu && (() => {
        const activeList = filter.startsWith('list:') ? lists.find((l) => `list:${l.id}` === filter) : undefined
        const on = !!activeList || filter === 'Unknown'
        const pick = (fn: () => void) => () => { setListsMenu(false); fn() }
        return (
          <ListsMenuSheet title={t28h('t28.chip.lists')} cancel={tr('common.cancel')} onClose={() => setListsMenu(false)} rows={[
            ...(on ? [{ icon: 'chatbubbles-outline' as const, label: t28h('t28.chip.allLists'), onPress: pick(() => setFilter('All')) }] : []),
            ...lists.map((l) => ({ icon: 'folder-outline' as const, label: l.name, selected: `list:${l.id}` === filter, onPress: pick(() => setFilter(`list:${l.id}` as Filter)) })),
            ...(segment !== 'groups' ? [{ icon: 'help-circle-outline' as const, label: t28h('t28.chip.unknown'), count: unreadUnknown, selected: filter === 'Unknown', onPress: pick(() => setFilter('Unknown')) }] : []),
            { icon: 'add-circle-outline' as const, label: par('par.ls.new'), onPress: pick(() => setListEditor({ id: null, name: '' })) },
            ...(activeList ? [{ icon: 'create-outline' as const, label: t28h('t28.chip.editList', { name: activeList.name }), onPress: pick(() => editList(activeList.id)) }] : []),
          ]} />
        )
      })()}
    </View>
  )

  const emptyList = !loaded || (segment === 'groups' && groups.isLoading)
    ? <View style={{ paddingTop: 40 }}><ActivityIndicator color={t.colors.primary} /></View>
    : segment === 'groups' && groups.isError && !groups.data
      ? <View style={{ paddingTop: 36 }}><Empty icon="cloud-offline-outline" title={fx('fxh.loadFailed')} message={fx('fxh.loadFailedHint')} actionTitle={fx('fxh.retry')} onAction={() => void groups.refetch()} /></View>
    : segment === 'groups'
    ? <View style={{ paddingTop: 36 }}><Empty icon="people" title={u('ui.noGroups')} message={u('ui.noGroupsHint')} actionTitle={tr('menu.newGroup')} onAction={() => router.push('/new-group')} /></View>
    : filter === 'Unknown'
      ? <View style={{ paddingTop: 36 }}><Empty icon="help-circle-outline" title={h12('h12.noUnknown')} message={h12('h12.noUnknownHint')} /></View>
    : filter === 'Mentions'
      ? <View style={{ paddingTop: 36 }}><Empty icon="at-circle-outline" title={h14('h14.noMentions')} message={h14('h14.noMentionsHint')} /></View>
    : filter !== 'All' && conversations.length > 0
      ? <View style={{ paddingTop: 36 }}><Empty icon={filter === 'Unread' ? 'checkmark-done' : 'star'} title={filter === 'Unread' ? u('ui.allCaughtUp') : u('ui.noFavorites')} message={filter === 'Unread' ? u('ui.allCaughtUpHint') : u('ui.noFavoritesHint')} /></View>
      : <View style={{ paddingTop: 36 }}><Empty icon="chatbubbles" title={tr('home.empty.title')} message={tr('home.empty.hint')} actionTitle={tr('newChat.title')} onAction={() => router.push('/new-chat')} /></View>

  // 3 Dec (phone): matching messages belong in the search results (they were drawn in the normal list, which
  // isn't shown while searching, so they never appeared).
  const messageSection = messageHits.length ? (
        <View style={{ paddingBottom: t.spacing.xl }}>
          <Txt size="sm" weight="800" muted style={{ paddingHorizontal: t.spacing.lg, paddingTop: t.spacing.md, paddingBottom: 6 }}>{h12('h12.messages')}</Txt>
          {messageHits.map(({ key, msg }) => {
            const conv = allConversations.find((c) => c.key === key)
            const [kind, id] = key.split(':')
            const title = conv ? (conv.kind === 'direct' && conv.peerId === myId ? `${nameFor(conv) || tr('common.you')}` : nameFor(conv) || (conv.kind === 'group' ? tr('group.default') : '')) : ''
            return (
              <Pressable key={`${key}/${msg.id}`} accessibilityRole="button" accessibilityLabel={`${title}, ${searchableText(msg)}`}
                onPress={() => router.push({ pathname: '/chat/[id]', params: { id: id!, kind: kind === 'group' ? 'group' : 'direct', msg: msg.id } })}
                style={({ pressed }) => [{ paddingHorizontal: t.spacing.lg, paddingVertical: 10 }, pressed && { backgroundColor: t.colors.surfaceAlt }]}>
                <Row gap={8}>
                  <Txt weight="700" numberOfLines={1} style={{ flex: 1 }}>{title}</Txt>
                  <Txt size="xs" faint>{shortDate(msg.sentAt)}</Txt>
                </Row>
                <Txt size="sm" muted numberOfLines={2}>{msg.fromMe ? `${tr('common.you')}: ` : ''}{plainText(searchableText(msg))}</Txt>
              </Pressable>
            )
          })}
        </View>
  ) : null

  return (
    <Screen glow>
      {/* 11 Dec (owner reference): while chats are selected, the selection bar takes the header's place. */}
      {selecting && (
        <ChatSelectBar selected={selectedChats} myId={myId} onDone={() => setSelectedChats([])}
          onMoreForOne={(key) => { const c = allConversations.find((x) => x.key === key); setSelectedChats([]); if (c) setActionFor({ conv: c, title: nameFor(c) }) }} />
      )}
      {/* Brand bar: logo mark + wordmark, then search / new chat / menu */}
      {!selecting && <Row style={{ paddingHorizontal: t.spacing.lg, paddingTop: t.spacing.sm, paddingBottom: t.spacing.md, gap: hl.gap }}>
        <LogoMark size={hl.logo} />
        <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6} accessibilityRole="header"
          style={{ flex: 1, minWidth: 0, marginLeft: 4, color: t.colors.text, fontSize: hl.title, fontWeight: '800', letterSpacing: -0.6 }}>{fixed ? h14(fixed === 'Mentions' ? 'h14.mentions' : 'h14.unknown') : 'ExiWave'}</Text>
        <GlassIconButton name={showSearch ? 'close' : 'search'} size={hl.button} iconSize={hl.icon} onPress={() => { if (showSearch) { setQuery(''); setSearchOpen(false) } else setSearchOpen(true) }} />
        {/* Businesses: find a shop or service by name, @handle or phone number (in the ⋮ menu on narrow phones) */}
        {hl.showBusiness && bizOn && <GlassIconButton name="storefront-outline" label={biz('biz.find')} size={hl.button} iconSize={hl.icon} onPress={() => router.push('/businesses' as Href)} />}
        {/* 22 Dec (owner mockup): New chat "+" on the Chats tab; Status / Groups / Circle have their own ways to add. */}
        {segment === 'chats' && <GlassIconButton name="add" size={hl.button} iconSize={hl.icon + 4} onPress={() => router.push('/new-chat')} />}
        <GlassIconButton name="ellipsis-vertical" size={hl.button} iconSize={hl.icon - 2} onPress={() => setMenuOpen(true)} />
      </Row>}

      <ChatActionsSheet conv={actionFor?.conv ?? null} title={actionFor?.title ?? ''} onClose={() => setActionFor(null)} />
      {listEditor && <ListEditor initial={listEditor} chats={allConversations.map((c) => ({ key: c.key, kind: c.kind, peerId: c.peerId,
          // 2 Dec: groups without a known name and unsaved numbers were left out of New list (no name to show).
          name: nameFor(c) || (c.kind === 'group' ? tr('group.default') : (qc.getQueryData<{ phoneNumber?: string | null }>(['profile', c.peerId])?.phoneNumber || h12('h12.unknown'))) }))}
        onClose={() => setListEditor(null)} onSaved={(id) => { setListEditor(null); setFilter(`list:${id}`) }} />}
      <HomeMenu visible={menuOpen} segment={segment} onClose={() => setMenuOpen(false)} go={(href) => { setMenuOpen(false); router.push(href) }}
        onTabItem={(item) => {
          setMenuOpen(false)
          const route = tabMenuRoute(item)
          if (route) { router.push(route as Href); return }
          if (item === 'groupArchive') setShowArchived(true)
          if (item === 'circleArchive') setShowArchivedCircles(true)
        }} />
      <CircleSheet circle={circleSheet} archived={!!circleSheet && archivedCircles.includes(circleSheet.id)} onClose={() => setCircleSheet(null)}
        onOpen={(c) => { setCircleSheet(null); router.push({ pathname: '/circle/[id]', params: { id: c.id } }) }}
        onArchive={(c) => { setCircleSheet(null); toggleCircleArchive(c.id) }}
        onLeave={(c) => { setCircleSheet(null); leaveCircle(c) }} />
      <DateModeMenu visible={dateMenu} mode={dateMode} onClose={() => setDateMenu(false)} onChoose={chooseMode} />

      {/* Search (revealed by the search button) */}
      {showSearch && (
        <Row style={{ paddingHorizontal: t.spacing.lg, paddingBottom: t.spacing.sm }}>
          <Row style={{ flex: 1, backgroundColor: t.colors.glassCard, borderRadius: 16, paddingHorizontal: 14, height: 44, gap: 8, borderWidth: 1, borderColor: t.colors.glassBorder }}>
            <Ionicons name="search" size={18} color={t.colors.textFaint} />
            <TextInput value={query} onChangeText={onSearchText} placeholder={tr('home.search')} placeholderTextColor={t.colors.textFaint} autoFocus
              style={{ flex: 1, color: t.colors.text, fontSize: t.font.md }} returnKeyType="search" />
            {query.length > 0 && <Ionicons name="close-circle" size={18} color={t.colors.textFaint} onPress={() => setQuery('')} />}
          </Row>
        </Row>
      )}

      {fixed && !searching && (
        <View style={{ paddingHorizontal: t.spacing.lg, paddingBottom: t.spacing.sm }}>
          <Txt size="sm" muted>{h14(fixed === 'Mentions' ? 'h14.mentionsHint' : 'h14.unknownHint')}</Txt>
        </View>
      )}
      {!fixed && !searching && !selecting && fixedGreeting}
      {!fixed && !searching && segmentPill}
      {!fixed && !searching && fixedFilters}
      <View style={{ flex: 1, overflow: 'hidden' }}>
      <Animated.View style={{ flex: 1, transform: [{ translateX: dragX }] }} {...pan.panHandlers}>
      {searching ? (
        <SearchResults
          messages={messageSection}
          chats={filtered}
          people={search.people}
          resolving={search.resolving}
          phoneBookDenied={search.phoneBookDenied}
          groupName={groupName}
          businesses={bizOn && bizQ.length >= 2 ? (bizSearch.data?.items ?? []) : []}
          onOpenBusiness={(b) => router.push({ pathname: '/chat/[id]', params: { id: b.userId, kind: 'direct' } })}
          onFindBusinesses={bizOn ? () => router.push('/businesses' as Href) : undefined}
          onOpenChat={openConv}
          onOpenPerson={async (p) => {
            if (p.kind !== 'on') return
            if (!p.isContact) { try { await contactsApi.add(p.userId); void refetchContacts() } catch { /* already a contact / offline */ } }
            router.push({ pathname: '/chat/[id]', params: { id: p.userId, kind: 'direct' } })
          }}
          onInvite={(p) => { void Share.share({ message: fx('fxh.invite').replace('{name}', p.name).replace('{url}', APP_CONFIG.inviteUrl) }) }}
        />
      ) : segment === 'status' ? (
        /* Status tab: updates only, independent of the chat list */
        <StatusList header={renderHeader()} menu="none" /* 28 Dec (tester row 26): no "Status" heading / ⋮ — its items are in the top ⋮ */ onCompose={(m) => { setComposeMode(m ?? 'text'); setComposeStatus(true) }} />
      ) : segment === 'communities' ? (
        /* Circle = the user's circles (same data as the Circles screen) */
        // 17 Dec (owner's Circle UI): banner, "Search circles" + a round filter button, white cards (round photo, name,
        // role, members | groups, ⋮) and a round "+" (below). The search and the filter work on this list.
        <FlatList
          data={circleRows}
          keyExtractor={(c) => c.id}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={t.colors.primary} />}
          ListHeaderComponent={showArchivedCircles ? <View collapsable={false}>{renderHeader()}
            <Row style={{ paddingHorizontal: 16, marginBottom: 12, gap: 8 }}>
              <Pressable onPress={() => setShowArchivedCircles(false)} accessibilityRole="button" accessibilityLabel={u22('u22.back')} hitSlop={8}><Ionicons name="arrow-back" size={22} color={t.colors.text} /></Pressable>
              <Txt size="xl" weight="800" style={{ flex: 1 }}>{u22('u22.menu.circleArchive')}</Txt>
            </Row>
            {circleRows.length === 0 && !circles.isLoading && <Txt muted style={{ textAlign: 'center', paddingHorizontal: 32, paddingTop: 24 }}>{u22('u22.ci.archivedEmpty')}</Txt>}
          </View> : <View collapsable={false}>{renderHeader()}<CirclesBanner />
            {circleRows.length > 0 && (
              <Row style={{ paddingHorizontal: 16, marginBottom: 10 }}>
                <Txt size="lg" weight="800" style={{ flex: 1 }}>{lk('lk.ci.yoursN', { n: circleRows.length })}</Txt>
                <Pressable onPress={() => router.push('/circles' as Href)} hitSlop={8} accessibilityRole="button"><Row gap={2}><Txt weight="700" color={BRAND.purple}>{lk('lk.seeAll')}</Txt><Ionicons name="chevron-forward" size={16} color={BRAND.purple} /></Row></Pressable>
              </Row>
            )}</View>}
          // 23 Dec (owner's mockups): with circles — just the list and a floating "+ people" button; none yet — the empty screen.
          ListFooterComponent={circlePrefs.view === 'all' && !showArchivedCircles ? (
            <View style={{ paddingTop: 8 }}>
              <Txt size="lg" weight="800" style={{ paddingHorizontal: 16, marginBottom: 10 }}>{sp('sp.ci.public')}</Txt>
              {otherCircles.length === 0
                ? <Txt muted style={{ paddingHorizontal: 16 }}>{publicCircles.isLoading ? '' : sp('sp.ci.publicNone')}</Txt>
                : otherCircles.map((c) => <CircleListCard key={c.id} circle={c} list={circlePrefs.display === 'list'} onPress={() => router.push('/circle-invitations' as Href)} />)}
            </View>
          ) : null}
          contentContainerStyle={{ paddingBottom: 110 }}
          renderItem={({ item }) => <CircleListCard circle={item} list={circlePrefs.display === 'list'} unread={item.announcementGroupId ? (conversations.find((c) => c.key === `group:${item.announcementGroupId}`)?.unread ?? 0) : 0} onPress={() => router.push({ pathname: '/circle/[id]', params: { id: item.id } })} onMenu={() => circleMenu(item)} />}
          ListEmptyComponent={showArchivedCircles ? null : circles.isLoading
            ? <View style={{ paddingTop: 40 }}><ActivityIndicator color={t.colors.primary} /></View>
            : circles.isError && !circles.data
              ? <View style={{ paddingTop: 36 }}><Empty icon="cloud-offline-outline" title={fx('fxh.loadFailed')} message={fx('fxh.loadFailedHint')} actionTitle={fx('fxh.retry')} onAction={() => void circles.refetch()} /></View>
            : <CirclesEmpty onCreate={(kind) => createCircle.open(kind)} onInvitations={() => router.push('/circles' as Href)} />}
        />
      ) : fixed === 'Mentions' ? (
        /* 15 Dec (owner): one row per message that mentions me — who, in which chat, what they said. Tap = jump to it. */
        <FlatList
          data={mentionItems}
          keyExtractor={(m) => `${m.key}/${m.msg.id}`}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={t.colors.primary} />}
          ItemSeparatorComponent={() => <View style={{ marginLeft: t.spacing.lg + AVATAR + 12 }}><Divider /></View>}
          renderItem={({ item }) => {
            const conv = allConversations.find((c) => c.key === item.key)
            const [kind, id] = item.key.split(':')
            const where = conv ? nameFor(conv) || (conv.kind === 'group' ? tr('group.default') : '') : ''
            const sender = byId.get(item.msg.senderId)?.alias || byId.get(item.msg.senderId)?.displayName
              || qc.getQueryData<{ displayName?: string | null }>(['profile', item.msg.senderId])?.displayName || where
            const text = plainText(searchableText(item.msg))
            return (
              <Pressable accessibilityRole="button" accessibilityLabel={`${sender}${kind === 'group' ? `, ${where}` : ''}: ${text}`}
                onPress={() => router.push({ pathname: '/chat/[id]', params: { id: id!, kind: kind === 'group' ? 'group' : 'direct', msg: item.msg.id } })}
                style={({ pressed }) => [{ flexDirection: 'row', gap: 12, paddingHorizontal: t.spacing.lg, paddingVertical: 10 }, pressed && { backgroundColor: t.colors.surfaceAlt }]}>
                <PeerAvatar name={sender} id={item.msg.senderId} size={AVATAR} />
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Row gap={8}>
                    <Txt weight="800" numberOfLines={1} style={{ flexShrink: 1 }}>{sender}</Txt>
                    {kind === 'group' && !!where && <Txt size="sm" muted numberOfLines={1} style={{ flex: 1 }}>· {where}</Txt>}
                    {kind !== 'group' && <View style={{ flex: 1 }} />}
                    <Txt size="xs" weight={item.unread ? '800' : '400'} color={item.unread ? t.colors.primary : t.colors.textFaint}>{shortDate(item.msg.sentAt)}</Txt>
                  </Row>
                  <Row gap={8} style={{ alignItems: 'flex-start', marginTop: 2 }}>
                    <Txt size="sm" color={item.unread ? t.colors.text : t.colors.textMuted} numberOfLines={3} style={{ flex: 1 }}>
                      {item.msg.body.mentionAll ? <Txt size="sm" weight="800" color={t.colors.primary}>@everyone </Txt> : null}{text}
                    </Txt>
                    {item.unread && <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: t.colors.primary, marginTop: 5 }} />}
                  </Row>
                </View>
              </Pressable>
            )
          }}
          ListEmptyComponent={emptyList}
        />
      ) : segment === 'groups' && groupPrefs.display === 'card' && !fixed && !selecting && !showLocked && !searching ? (
        /* 23 Dec (Group settings → Appearance → Card View): groups as tiles, two per row. */
        <FlatList
          key="group-cards"
          data={filtered}
          numColumns={2}
          keyExtractor={(c) => c.key}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={t.colors.primary} />}
          ListHeaderComponent={renderHeader}
          columnWrapperStyle={{ gap: 10, paddingHorizontal: t.spacing.lg }}
          contentContainerStyle={{ gap: 10, paddingBottom: 120 }}
          renderItem={({ item }) => <GroupCard conv={item} name={groupName(item.peerId)} members={groupPrefs.showMembers ? groupMembers(item.peerId) : undefined}
            onPress={pressRow(item, () => openConv(item))} onLongPress={longPressRow(item)} />}
          ListEmptyComponent={emptyList}
          // 23 Dec (tester row 7): Create Group lives in the ⋮ menu — no button under the list.
          ListFooterComponent={null}
        />
      ) : (!dateView || fixed) ? (
        /* Default: a normal conversation list, newest first */
        <FlatList
          data={listItems}
          keyExtractor={(it) => it.key}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={t.colors.primary} />}
          ListHeaderComponent={renderHeader}
          renderItem={({ item: it }) => it.kind === 'header' ? (
            <Row style={{ paddingHorizontal: t.spacing.lg, paddingTop: 12, paddingBottom: 4 }} gap={8}>
              <Ionicons name={it.section === 'pinned' ? 'pin' : it.section === 'recent' ? 'time-outline' : 'people'} size={18} color={t.colors.textMuted} style={it.section === 'pinned' ? { transform: [{ rotate: '45deg' }] } : undefined} />
              <Txt weight="600" muted size="lg">{lk(it.section === 'pinned' ? 'lk.chats.pinned' : it.section === 'recent' ? 'lk.chats.recent' : 'lk.chats.groups')}{it.key === 'h-groups-n' ? ` (${filtered.length})` : ''}</Txt>
            </Row>
          ) : (
            <ConversationRow conv={it.conv} groupName={it.conv.kind === 'group' ? groupName(it.conv.peerId) : undefined} memberCount={it.conv.kind === 'group' && groupPrefs.showMembers ? groupMembers(it.conv.peerId) : undefined}
              circle={segment === 'groups' && it.conv.kind === 'group' ? groupCircles.get(it.conv.peerId.toLowerCase()) : undefined}
              onCircle={(c) => router.push({ pathname: '/circle/[id]', params: { id: c.id } })}
              pinnedLabel={segment === 'groups' && pinned.includes(it.conv.key)}
              createdAt={it.conv.kind === 'group' && !it.conv.lastMessage ? groupCreatedAt(it.conv.peerId) : undefined} onPress={pressRow(it.conv, () => openConv(it.conv))} onLongPress={longPressRow(it.conv)} selected={selectedChats.includes(it.conv.key)} />
          )}
          ListEmptyComponent={emptyList}
          // 23 Dec (tester row 7): Create Group lives in the Groups ⋮ menu — no button under the list.
          ListFooterComponent={null}
          contentContainerStyle={{ paddingBottom: 120 }}
        />
      ) : (
        /* Optional By-year / By-month accordion */
        <FlatList
          data={dateRows}
          keyExtractor={(r) => r.kind === 'year' ? `y${r.y.year}` : r.kind === 'month' ? `m${r.year}-${r.m.month}` : `c${r.conv.key}`}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={t.colors.primary} />}
          ListHeaderComponent={renderHeader}
          renderItem={({ item }) =>
            item.kind === 'year'
              ? <YearHeaderRow y={item.y} expanded={openYears.has(item.y.year)} onPress={() => toggleYear(item.y.year)} />
              : item.kind === 'month'
                ? <MonthHeaderRow year={item.year} m={item.m} expanded={openMonths.has(monthKey(item.year, item.m.month))} onPress={() => toggleMonth(item.year, item.m.month)} />
                : <ConversationRow conv={item.conv} groupName={item.conv.kind === 'group' ? groupName(item.conv.peerId) : undefined} onPress={pressRow(item.conv, () => openConv(item.conv))} onLongPress={longPressRow(item.conv)} selected={selectedChats.includes(item.conv.key)} indent />
          }
          ListEmptyComponent={emptyList}
        />
      )}
      </Animated.View>
      </View>
      {/* 14 Dec (owner): Games and Exi as small floating buttons in the corner, like Meta AI on WhatsApp. Games
          hides itself in Professional mode / with Games turned off (Settings → General). */}
      {/* 23 Dec (owner's mockup): "+ people" floating button on the Circles tab once there are circles. */}
      {!fixed && !searching && segment === 'communities' && !showArchivedCircles && circleRows.length > 0 && (
        <AddCircleFab bottom={t.spacing.lg} onPress={() => createCircle.open()} />
      )}
      {!fixed && !searching && !selecting && (segment === 'chats' || segment === 'groups') && (
        <View pointerEvents="box-none" style={{ position: 'absolute', right: t.spacing.lg, bottom: t.spacing.lg, gap: 12, alignItems: 'center' }}>
          {gamesVisible && (
            <Pressable onPress={() => router.push('/(tabs)/games' as Href)} accessibilityRole="button" accessibilityLabel={h14('h14.games')}
              style={({ pressed }) => [{ width: 48, height: 48, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: t.colors.card, borderWidth: 1, borderColor: t.colors.glassBorder, elevation: 6, shadowColor: '#000', shadowOpacity: 0.25, shadowRadius: 8, shadowOffset: { width: 0, height: 3 } }, pressed && { opacity: 0.8 }]}>
              <Ionicons name="game-controller" size={24} color={BRAND.pink} />
            </Pressable>
          )}
          <Pressable onPress={() => router.push('/(tabs)/exi' as Href)} accessibilityRole="button" accessibilityLabel={h14('h14.exi')}
            style={({ pressed }) => [{ width: 48, height: 48, borderRadius: 16, overflow: 'hidden', elevation: 6, shadowColor: '#000', shadowOpacity: 0.25, shadowRadius: 8, shadowOffset: { width: 0, height: 3 } }, pressed && { opacity: 0.8 }]}>
            <LinearGradient colors={t.colors.accentGradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
              <Ionicons name="sparkles" size={24} color="#fff" />
            </LinearGradient>
          </Pressable>
        </View>
      )}
      {/* 21 Dec (owner's reference): circles are created from the "Create circle" button under the list. */}
      {createCircle.form}
      <ComposeStatus visible={composeStatus} initialMode={composeMode} onClose={() => setComposeStatus(false)} onPosted={() => { setComposeStatus(false); void qc.invalidateQueries({ queryKey: ['status'] }) }} />
    </Screen>
  )
}

/** The brand mark — the app icon artwork. */
export function LogoMark({ size = 34 }: { size?: number }) {
  return <BrandLogo size={size} />
}

function DateModeMenu({ visible, mode, onClose, onChoose }: { visible: boolean; mode: DateMode; onClose: () => void; onChoose: (m: DateMode) => void }) {
  const t = useTheme()
  const tr = useT()
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable onPress={onClose} style={{ flex: 1, backgroundColor: t.colors.overlay }}>
        <View style={{ position: 'absolute', top: 150, right: t.spacing.lg, minWidth: 190, backgroundColor: t.colors.card, borderRadius: 16, borderWidth: 1, borderColor: t.colors.border, paddingVertical: 6, shadowColor: '#000', shadowOpacity: 0.3, shadowRadius: 16, shadowOffset: { width: 0, height: 6 }, elevation: 8 }}>
          {DATE_MODES.map((d) => (
            <Pressable key={d.mode} onPress={() => onChoose(d.mode)} style={({ pressed }) => [{ paddingHorizontal: 14, paddingVertical: 12 }, pressed && { backgroundColor: t.colors.surfaceAlt }]}>
              <Row gap={12}>
                <Ionicons name={mode === d.mode ? 'checkmark' : d.icon} size={18} color={mode === d.mode ? t.colors.primary : t.colors.textMuted} />
                <Txt weight="600" color={mode === d.mode ? t.colors.primary : t.colors.text}>{tr(d.label)}</Txt>
              </Row>
            </Pressable>
          ))}
        </View>
      </Pressable>
    </Modal>
  )
}

function YearHeaderRow({ y, expanded, onPress }: { y: YearGroup; expanded: boolean; onPress: () => void }) {
  const t = useTheme()
  const tr = useT()
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [{ flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: t.spacing.lg, paddingVertical: 14 }, pressed && { backgroundColor: t.colors.surfaceAlt }]}>
      <View style={{ width: 44, height: 44, borderRadius: 14, backgroundColor: t.colors.accentSoft, alignItems: 'center', justifyContent: 'center' }}>
        <Ionicons name="calendar" size={22} color={t.colors.primary} />
      </View>
      <View style={{ flex: 1 }}>
        <Txt weight="800" size="lg">{y.year}</Txt>
        <Txt size="sm" muted>{y.monthsActive} {tr(y.monthsActive === 1 ? 'home.month' : 'home.months')} · {y.count} {tr(y.count === 1 ? 'home.chat' : 'home.chats')}</Txt>
      </View>
      <Ionicons name={expanded ? 'chevron-up' : 'chevron-down'} size={20} color={t.colors.textFaint} />
    </Pressable>
  )
}

function MonthHeaderRow({ year, m, expanded, onPress }: { year: number; m: MonthGroup; expanded: boolean; onPress: () => void }) {
  const t = useTheme()
  const tr = useT()
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingLeft: t.spacing.lg + 20, paddingRight: t.spacing.lg, paddingVertical: 11, backgroundColor: expanded ? t.colors.surface : 'transparent' }, pressed && { backgroundColor: t.colors.surfaceAlt }]}>
      <Ionicons name="calendar-outline" size={18} color={expanded ? t.colors.primary : t.colors.textMuted} />
      <Txt weight="700" style={{ flex: 1 }} color={expanded ? t.colors.text : t.colors.textMuted}>{MONTHS_SHORT[m.month]} {year}</Txt>
      <Txt size="sm" muted>{m.count} {tr(m.count === 1 ? 'home.chat' : 'home.chats')}</Txt>
      <Ionicons name={expanded ? 'chevron-up' : 'chevron-down'} size={16} color={t.colors.textFaint} />
    </Pressable>
  )
}

const TAB_MENU_ICON: Record<TabMenuItem, keyof typeof Ionicons.glyphMap> = {
  statusPrivacy: 'lock-closed-outline', statusArchive: 'archive-outline', statusSettings: 'settings-outline',
  groupSettings: 'settings-outline', groupArchive: 'archive-outline', createGroup: 'person-add-outline', groupInvites: 'mail-outline', createCircle: 'add-circle-outline', myInvitations: 'mail-outline', circleSettings: 'settings-outline', circleArchive: 'archive-outline'
}

function HomeMenu({ visible, segment, onClose, go, onTabItem }: { visible: boolean; segment: Segment; onClose: () => void; go: (href: Href) => void; onTabItem: (item: TabMenuItem) => void }) {
  const t = useTheme()
  const { height: winH } = useWindowDimensions()
  const tr = useT()
  const par = useParT()
  const o4m = useO4T()
  const u22 = useU1222T()
  const sp = useSpT()
  const t7 = useT7()
  // 22 Dec (owner mockup): Status, Groups and Circle have their own ⋮ menus.
  const tabItems = tabMenuItems(segment)
  const items: { icon: keyof typeof Ionicons.glyphMap; label: string; onPress: () => void }[] = tabItems
    ? tabItems.map((it) => ({ icon: TAB_MENU_ICON[it], label: it === 'createGroup' ? sp('sp.menu.createGroup') : it === 'groupInvites' ? sp('sp.menu.groupInvites') : it === 'createCircle' ? t7('t7.menu.createCircle') : it === 'myInvitations' ? t7('t7.menu.myInvitations') : u22(`u22.menu.${it}` as U1222Key), onPress: () => onTabItem(it) }))
    : [
    // 2 Dec: only the everyday items. Elsewhere already: businesses (shop icon in the header); status (Status tab);
    // group invites (banner on Chats when there are any); join links open directly. ExiScan (/exiscan) is hidden.
    // 3 Dec: the bottom-bar "+" is gone, so Channels, Broadcasts and Call links (only there before) are listed here.
    // 23 Dec (tester row 9): New group left this menu — groups are made from the Groups tab (⋮ → Create Group).
    // 21 Dec (tester row 4): New Circle and Channels left this menu — they have their own Circle tab and Channels tab.
    { icon: 'megaphone-outline', label: par('par.bc.title'), onPress: () => go('/broadcasts' as Href) },
    // 24 Dec (owner): "Create call link" is removed from the app.
    // Contacts moved here from the Settings tab (row 118, 23 Nov).
    { icon: 'person-outline', label: tr('more.contacts'), onPress: () => go('/contacts') },
    { icon: 'phone-portrait-outline', label: tr('menu.linkedDevices'), onPress: () => go('/settings/linked-devices') },
    { icon: 'star-outline', label: tr('menu.starred'), onPress: () => go('/starred' as Href) },
    { icon: 'qr-code-outline', label: o4m('o4.inv.menu'), onPress: () => go('/invite' as Href) },
    // 17 Dec (tester TC22): Settings left this menu — it is a bottom tab now.
    ]
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable onPress={onClose} style={{ flex: 1, backgroundColor: t.colors.overlay }}>
        <View style={{ position: 'absolute', top: 52, right: 10, minWidth: 224, maxHeight: Math.max(240, winH - 52 - 24), backgroundColor: t.colors.card, borderRadius: 16, borderWidth: 1, borderColor: t.colors.border, paddingVertical: 6, shadowColor: '#000', shadowOpacity: 0.3, shadowRadius: 16, shadowOffset: { width: 0, height: 6 }, elevation: 8 }}>
          {/* Scrolls on short phones (the menu grew when Contacts moved here). */}
          <ScrollView bounces={false}>
          {items.map((it) => (
            <Pressable key={it.label} onPress={it.onPress} style={({ pressed }) => [{ paddingHorizontal: 16, paddingVertical: 12 }, pressed && { backgroundColor: t.colors.surfaceAlt }]}>
              <Row gap={14}>
                <Ionicons name={it.icon} size={20} color={t.colors.text} />
                <Txt weight="600">{it.label}</Txt>
              </Row>
            </Pressable>
          ))}
          </ScrollView>
        </View>
      </Pressable>
    </Modal>
  )
}

const AVATAR = 54
/** WhatsApp ticks before MY last message in the list: ✓ sent, ✓✓ delivered, blue ✓✓ read. */
function ListTicks({ state }: { state: ListTick }) {
  const t = useTheme()
  const rl = useRListT()
  const name: keyof typeof Ionicons.glyphMap = state === 'sending' ? 'time-outline' : state === 'failed' ? 'alert-circle-outline' : state === 'sent' ? 'checkmark' : 'checkmark-done'
  const color = state === 'read' ? t.colors.tickRead : state === 'failed' ? t.colors.danger : t.colors.textFaint
  return <Ionicons name={name} size={state === 'sending' || state === 'failed' ? 14 : 17} color={color} style={{ marginRight: 3 }} accessibilityLabel={rl(`rlist.tick.${state}`)} />
}

function ConversationRow({ conv, groupName, createdAt, onPress, onLongPress, indent, selected, memberCount, pinnedLabel, circle, onCircle }: { conv: Conversation; groupName?: string; createdAt?: string; onPress: () => void; onLongPress?: (title: string) => void; indent?: boolean; selected?: boolean; memberCount?: number; pinnedLabel?: boolean
  circle?: { id: string; name: string }; onCircle?: (c: { id: string; name: string }) => void }) {
  // Status rings: the feed is already loaded for the Status tab (same cached query).
  const ringFeed = useQuery({ queryKey: ['status', 'feed'], queryFn: () => statusApi.feed(100), staleTime: 60_000 })
  const ringMap = useMemo(() => ringsByAuthor(groupByAuthor(fromFeed(ringFeed.data ?? []))), [ringFeed.data])
  const ring = ringFor(ringMap, conv, useAuthStore.getState().userId)
  const routerRing = useRouter()
  const t = useTheme()
  const tr = useT()
  const isPinned = useChatPrefs((st) => st.pinned.includes(conv.key))
  const lkRow = useLkT()
  const isLocked = useChatPrefs((st) => st.locked.includes(conv.key))
  const isMutedNow = useChatPrefs((st) => { const u = st.mutedUntil[conv.key]; return u !== undefined && (u === -1 || u > Date.now()) })
  const mention = mentionBadge(useHomeTab((st) => st.mentionsByKey[conv.key]))
  const last = conv.lastMessage
  // 29 Dec (tester row 71 + owner's picture): a call newer than the last message is the preview —
  // "Missed video call · 3:40 pm" in red for a missed one, "Voice call" otherwise.
  const rowCalls = useQuery({ queryKey: ['calls'], queryFn: async () => (await callsApi.history(0, 100)).items, staleTime: 30_000, retry: false, enabled: conv.kind === 'direct' })
  const rowCleared = useClearedCalls((st) => st.clearedAt[conv.key.toLowerCase()])
  const myIdRow = useAuthStore((st) => st.userId)
  const callNow = useMemo(() => (conv.kind === 'direct' ? callPreviewOf(latestCallsByPeer(rowCalls.data, myIdRow).get(conv.peerId), last?.sentAt, rowCleared) : null), [rowCalls.data, myIdRow, conv.kind, conv.peerId, last?.sentAt, rowCleared])
  const rc16 = useRChatT()
  const rl = useRListT()
  const r5 = useR5T()
  const myId = useAuthStore((st) => st.userId)
  // A group with no messages yet shows who is in it ("Ravi, Neetha, +91 98…, You") instead of a count.
  const memberLine = useGroupMemberLine(conv.kind === 'group' && !last ? conv.peerId : null)
  const t28 = useT28()
  const rawPreview = last ? describeMessage(last, { deleted: tr('chat.msgDeleted'), undecryptable: tr('chat.undecryptablePreview'), attachment: tr('chat.attachment'),
    sticker: t28('t28.preview.sticker'), gif: t28('t28.preview.gif'), photo: t28('t28.preview.photo'), video: t28('t28.preview.video'), voice: t28('t28.preview.voice'), document: t28('t28.preview.document') }) : conv.kind === 'group' ? (memberLine || tr('chat.sayHello')) : ''
  // 28 Dec (owner's mockup): an outline icon in front of the preview — Sticker, GIF, Photo, Video, Voice message,
  // Document; a business menu / catalogue gets a document / bag icon instead of the 📋 / 🛍️ emoji.
  const kindOf = last && !last.deleted && !last.undecryptable ? previewKindOf(last.body) : null
  const bizEmoji = !kindOf && /^(📋|🛍️) /u.test(rawPreview) ? (rawPreview.startsWith('📋') ? 'menu' : 'shop') : null
  const preview = bizEmoji ? rawPreview.replace(/^(📋|🛍️) /u, '') : rawPreview
  const previewIcon: keyof typeof Ionicons.glyphMap | null = kindOf === 'sticker' ? 'happy-outline' : kindOf === 'photo' ? 'image-outline' : kindOf === 'video' ? 'videocam-outline'
    : kindOf === 'voice' ? 'mic-outline' : kindOf === 'document' || bizEmoji === 'menu' ? 'document-text-outline' : bizEmoji === 'shop' ? 'bag-handle-outline' : null
  const peerName = useDisplayName(conv.kind === 'group' ? null : conv.peerId)
  // 28 Dec (tester row 1 + owner's mockup): a company account gets a small building badge on its photo (a group gets
  // a people badge), so it never looks like a personal chat. The blue verified tick stays beside the name. (Cached 30 min.)
  const bizOf = useBusinessOf(conv.kind === 'direct' ? conv.peerId : null)
  const biz0 = useBizT()
  // Latest reaction ("You reacted 👍 to “hello”"), shown until a newer message arrives (WhatsApp).
  const activity = useReactionActivity((st) => st.byKey[conv.key])
  const reacted = reactionShown(activity, last?.sentAt) ? activity : undefined
  const reactorName = useDisplayName(reacted && conv.kind === 'group' && reacted.from !== myId ? reacted.from : null)
  const reactionLine = reacted ? reactionPreview(reacted, myId, () => (conv.kind === 'group' ? reactorName : peerName), { you: rl('rlist.you'), youReacted: rl('rlist.youReacted'), nameReacted: rl('rlist.nameReacted') }) : null
  // In groups the preview is prefixed with who sent it ("Varun: Notes shared").
  // Only when there IS another person's (not deleted) last message — useDisplayName(null) answers "Unknown", which
  // put "Unknown: " in front of a new group's member line (seen on a phone, 1 Dec).
  const senderId = conv.kind === 'group' && last && !last.fromMe && !last.deleted ? last.senderId : null
  const senderName = useDisplayName(senderId)
  const name = conv.kind === 'group' ? (groupName ?? tr('group.default')) : peerName
  // My own last message: ✓ / ✓✓ / blue ✓✓ in front of it instead of "You:" (WhatsApp).
  const tick0 = reacted ? null : listTickFor(last)
  // 2 Dec: Message yourself shows blue ✓✓ (you are the reader).
  const tick = tick0 && last ? selfChatState(last.conversationKey, myId, tick0) : tick0
  const prefix = reacted || tick ? '' : last?.fromMe ? `${tr('common.you')}: ` : senderId ? groupSenderPrefix(senderName) : ''
  const marked = useChatExtras((st) => st.markedUnread.includes(conv.key))
  const draft = useChatExtras((st) => st.drafts[conv.key])
  const par = useParT()
  const hasUnread = conv.unread > 0 || marked
  // "typing…" / "recording audio…" with animated dots instead of the last message (not for locked chats).
  const ql = useQListT()
  const { byId } = useContacts()
  const typingEntries = useTyping(conv.key)
  const typingNow = isLocked ? null : listTypingText(typingEntries, conv.kind === 'group', (id) => byId.get(id)?.alias || phonebookName(id) || '', undefined,
    { typing: ql('qlist.typing'), recording: ql('qlist.recording'), nameTyping: ql('qlist.nameTyping'), nameRecording: ql('qlist.nameRecording'), peopleTyping: ql('qlist.peopleTyping') })
  return (
    <Pressable onPress={onPress} onLongPress={onLongPress ? () => onLongPress(name) : undefined} delayLongPress={350} accessibilityState={selected !== undefined ? { selected } : undefined}
      style={({ pressed }) => [{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingLeft: indent ? t.spacing.lg + 20 : t.spacing.lg, paddingRight: t.spacing.lg, paddingVertical: 11 }, selected && { backgroundColor: t.dark ? 'rgba(124,92,255,0.28)' : 'rgba(124,92,255,0.16)' }, pressed && { backgroundColor: t.colors.surfaceAlt }]}>
      {/* 28 Dec (owner's mockup): a thin line under each chat, from the name column to the edge. */}
      <View pointerEvents="none" style={{ position: 'absolute', bottom: 0, left: (indent ? t.spacing.lg + 20 : t.spacing.lg) + (indent ? 46 : AVATAR) + 12, right: t.spacing.lg, height: 1, backgroundColor: t.dark ? 'rgba(139,92,246,0.22)' : t.colors.border }} />
      {selected && <View pointerEvents="none" style={{ position: 'absolute', left: (indent ? t.spacing.lg + 20 : t.spacing.lg) + 30, top: 40, width: 22, height: 22, borderRadius: 11, backgroundColor: '#22C55E', borderWidth: 2, borderColor: t.colors.bg, alignItems: 'center', justifyContent: 'center', zIndex: 2 }}><Ionicons name="checkmark" size={13} color="#fff" /></View>}
      {/* 5 Dec (owner): tapping the photo opens it with Message / Audio / Video / Info (WhatsApp). */}
      {/* 6 Dec: a ring when they have a live status (coloured = not seen yet); tapping the photo then opens it. */}
      <Pressable onPress={() => (ring && !isLocked ? routerRing.push({ pathname: '/status/view', params: { author: conv.peerId } }) : usePhotoUi.getState().openQuick({ kind: conv.kind === 'group' ? 'group' : 'direct', id: conv.peerId, name }))} hitSlop={4}
        accessibilityRole="imagebutton" accessibilityLabel={ring ? r5('r5.ring.view', { name }) : r5('r5.pp.view', { name })} disabled={isLocked}
        style={ring ? { padding: 2, borderRadius: 999, borderWidth: 2.5, borderColor: ring === 'unseen' ? '#22C55E' : t.colors.textFaint } : undefined}>
      <View collapsable={false} style={{ position: 'relative' }}>
      <WithDisappearingBadge chatKey={conv.key} size={(indent ? 46 : AVATAR) - (ring ? 9 : 0)}>{conv.kind === 'group'
        ? <GroupAvatar groupId={conv.peerId} size={indent ? 46 : AVATAR} />
        : <PeerAvatar name={name} id={conv.peerId} size={(indent ? 46 : AVATAR) - (ring ? 9 : 0)} />}</WithDisappearingBadge>
      {/* Always mounted (opacity) — inserting it later is the Fabric "child already has a parent" crash. */}
      <View pointerEvents="none" accessible={!!bizOf} accessibilityLabel={bizOf ? biz0('biz.account') : undefined}
        style={{ position: 'absolute', right: -3, bottom: -3, width: 24, height: 24, borderRadius: 12, backgroundColor: '#DDD6FE', borderWidth: 2.5, borderColor: t.colors.bg, alignItems: 'center', justifyContent: 'center', opacity: bizOf || conv.kind === 'group' ? 1 : 0 }}>
        <Ionicons name={conv.kind === 'group' ? 'people' : 'business'} size={12} color="#5B21B6" />
      </View>
      </View>
      </Pressable>
      <View collapsable={false} style={{ flex: 1 }}>
        {circle && (
          <Pressable onPress={() => onCircle?.(circle)} hitSlop={4} accessibilityRole="link" accessibilityLabel={circle.name} style={{ flexDirection: 'row', alignItems: 'center', gap: 2, alignSelf: 'flex-start' }}>
            <Txt size="sm" muted numberOfLines={1} style={{ maxWidth: 220 }}>{circle.name}</Txt>
            <Ionicons name="chevron-forward" size={13} color={t.colors.textMuted} />
          </Pressable>
        )}
        {pinnedLabel && <Row gap={4}><Ionicons name="pin" size={12} color={BRAND.purple} style={{ transform: [{ rotate: '45deg' }] }} /><Txt size="xs" weight="800" color={BRAND.purple}>{lkRow('lk.gr.pinned')}</Txt></Row>}
        <Row gap={6}>
          {isPinned && !pinnedLabel && <Ionicons name="pin" size={13} color={t.colors.primary} style={{ transform: [{ rotate: '45deg' }] }} />}
          {/* 11 Dec (owner: "tick was far away from the text"): name + tick share the flexible space, so the tick
              sits right after the name and a long name still truncates before it. */}
          <View collapsable={false} style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 4, minWidth: 0 }}>
            <Txt weight={hasUnread ? '800' : '700'} size="lg" style={{ flexShrink: 1, fontSize: 18 }} numberOfLines={1}>{name}</Txt>
            {/* 29 Dec (owner): a verified business gets the blue tick here too. */}
            {conv.kind === 'direct' && (bizOf?.verified ? <VerifiedBadge size={BADGE_SIZE.list} /> : <VerifiedMark userId={conv.peerId} size={BADGE_SIZE.list} />)}
          </View>
          <Txt size="xs" weight={hasUnread ? '700' : '500'} color={hasUnread ? t.colors.primary : t.colors.textFaint} numberOfLines={1} style={{ flexShrink: 0 }}>{shortTime(callNow?.at ?? reacted?.at ?? last?.sentAt ?? createdAt)}</Txt>
        </Row>
        <Row style={{ marginTop: 1 }} gap={8}>
          {typingNow
            ? <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center' }} accessibilityLiveRegion="polite"><Txt size="sm" weight="600" color={t.colors.primary} numberOfLines={1} style={{ flexShrink: 1 }}>{typingNow.text}</Txt><TypingDots color={t.colors.primary} /></View>
            : draft && !isLocked
            ? <Txt size="sm" style={{ flex: 1 }} numberOfLines={1}><Txt size="sm" weight="700" color={t.colors.success ?? '#22C55E'}>{par('par.draft')} </Txt><Txt size="sm" color={t.colors.textMuted}>{draft.replace(/\s+/g, ' ')}</Txt></Txt>
            : callNow && !isLocked
            ? <View collapsable={false} style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                <Ionicons name={callNow.media === 'VIDEO' ? 'videocam' : 'call'} size={16} color={callNow.direction === 'missed' ? '#EF4444' : t.colors.textMuted} />
                <Txt size="sm" weight={callNow.direction === 'missed' ? '700' : '400'} color={callNow.direction === 'missed' ? '#EF4444' : t.colors.textMuted} numberOfLines={1} style={{ flexShrink: 1 }}>
                  {callNow.direction === 'missed'
                    ? `${rc16(callNow.media === 'VIDEO' ? 'rchat.call.missedVideo' : 'rchat.call.missedVoice')} · ${shortTime(callNow.at)}`
                    : `${rc16(callNow.media === 'VIDEO' ? 'rchat.call.video' : 'rchat.call.voice')} · ${rc16(callNow.direction === 'incoming' ? 'rchat.call.incoming' : callNow.direction === 'noAnswer' ? 'rchat.call.noAnswer' : 'rchat.call.outgoing')}`}
                </Txt>
              </View>
            : <View collapsable={false} style={{ flex: 1, flexDirection: 'row', alignItems: 'center' }}>
                {tick && !isLocked && <ListTicks state={tick} />}
                {!isLocked && !reactionLine && kindOf === 'gif' && (
                  <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ borderWidth: 1.5, borderColor: t.colors.textMuted, borderRadius: 4, paddingHorizontal: 3, height: 16, justifyContent: 'center', marginRight: 6 }}>
                    <Txt style={{ fontSize: 9, lineHeight: 11 }} weight="900" color={t.colors.textMuted}>GIF</Txt>
                  </View>
                )}
                {!isLocked && !reactionLine && previewIcon && <Ionicons name={previewIcon} size={17} color={t.colors.textMuted} style={{ marginRight: 5 }} accessibilityElementsHidden importantForAccessibility="no" />}
                <Txt size="sm" weight={hasUnread ? '600' : '400'} color={last?.deleted && !reacted ? t.colors.textFaint : hasUnread ? t.colors.text : t.colors.textMuted} style={{ flexShrink: 1 }} numberOfLines={1}>{isLocked ? '🔒 Locked chat' : reactionLine ?? `${prefix}${plainText(preview)}`}</Txt>
              </View>}
          {isMutedNow && <Ionicons name="volume-mute-outline" size={15} color={t.colors.textFaint} />}
          {/* 17 Dec (tester TC17): someone @mentioned me here — a purple @ with how many, like WhatsApp (shown even when muted). */}
          {mention && (
            <View accessibilityLabel={ql('qlist.mentioned').replace('{n}', mention)} style={{ flexDirection: 'row', alignItems: 'center', gap: 3, height: 22, paddingLeft: 3, paddingRight: 7, borderRadius: 11, backgroundColor: '#8B5CF6' }}>
              <View style={{ width: 16, height: 16, borderRadius: 8, alignItems: 'center', justifyContent: 'center' }}><Txt style={{ fontSize: 13, lineHeight: 16 }} weight="900" color="#fff">@</Txt></View>
              <Txt style={{ fontSize: 11, lineHeight: 14 }} weight="800" color="#fff">{mention}</Txt>
            </View>
          )}
          {marked && conv.unread === 0
            ? <View style={{ width: 14, height: 14, borderRadius: 7, backgroundColor: t.colors.primary }} accessibilityLabel={tr('home.filter.unread')} />
            : hasUnread && !isMutedNow
            ? <LinearGradient colors={t.colors.accentGradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ minWidth: 22, minHeight: 22, borderRadius: 11, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6 }}><Txt style={{ fontSize: 11, lineHeight: 14 }} weight="800" color="#fff">{conv.unread > 99 ? '99+' : conv.unread}</Txt></LinearGradient>
            : <Badge count={conv.unread} color={t.colors.textFaint} />}
        </Row>
        {memberCount !== undefined && memberCount > 0 && (
          <Row gap={5} style={{ marginTop: 2 }}>
            <Ionicons name="people-outline" size={13} color={t.colors.textFaint} />
            <Txt size="sm" color={t.colors.textFaint}>{lkRow('lk.gr.members', { n: memberCount })}</Txt>
          </Row>
        )}
        {conv.kind === 'direct' && !isLocked && <PeerLanguageTags userId={conv.peerId} />}
      </View>
    </Pressable>
  )
}


/** The Gen-Z greeting, now a slim strip: greeting on the left, today's quote trailing in muted text. */
function GreetingStrip({ greeting, emoji, quote }: { greeting: string; emoji: string; quote: string }) {
  const t = useTheme()
  return (
    <View style={{ marginHorizontal: t.spacing.lg, marginBottom: t.spacing.md, gap: 3 }}>
      <Txt size="xl" weight="800" numberOfLines={2} style={{ letterSpacing: -0.4 }}>{greeting} {emoji}</Txt>
      <Txt size="sm" muted numberOfLines={2}>{quote}</Txt>
    </View>
  )
}

/** Search results: matching chats first, then people (on ExiWave → open chat; not on ExiWave → invite). */
function SearchResults({ messages, chats, people, resolving, phoneBookDenied, groupName, businesses, onOpenBusiness, onFindBusinesses, onOpenChat, onOpenPerson, onInvite }: {
  messages: React.ReactNode; chats: Conversation[]; people: PersonResult[]; resolving: boolean; phoneBookDenied: boolean
  groupName: (id: string) => string; businesses: BusinessEntry[]; onOpenBusiness: (b: BusinessEntry) => void; onFindBusinesses?: () => void
  onOpenChat: (c: Conversation) => void; onOpenPerson: (p: PersonResult) => void; onInvite: (p: PersonResult) => void
}) {
  const t = useTheme()
  const tr = useT()
  const biz = useBizT()
  type SRow = { kind: 'header'; label: string } | { kind: 'chat'; conv: Conversation } | { kind: 'person'; p: PersonResult } | { kind: 'biz'; b: BusinessEntry } | { kind: 'note'; text: string; action?: () => void }
  const rows: SRow[] = []
  if (chats.length) { rows.push({ kind: 'header', label: tr('home.search.chats') }); chats.forEach((c) => rows.push({ kind: 'chat', conv: c })) }
  if (businesses.length) { rows.push({ kind: 'header', label: biz('biz.title') }); businesses.slice(0, 5).forEach((b) => rows.push({ kind: 'biz', b })) }
  const onExi = people.filter((p) => p.kind === 'on'); const invites = people.filter((p) => p.kind === 'invite')
  if (onExi.length) { rows.push({ kind: 'header', label: tr('home.search.onExiWave') }); onExi.forEach((p) => rows.push({ kind: 'person', p })) }
  if (invites.length) { rows.push({ kind: 'header', label: tr('home.search.invite') }); invites.forEach((p) => rows.push({ kind: 'person', p })) }
  if (resolving) rows.push({ kind: 'note', text: tr('home.search.looking') })
  if (phoneBookDenied) rows.push({ kind: 'note', text: tr('home.search.allowContacts'), action: () => Linking.openSettings() })
  // 3 Dec (phone): nothing found → say so (the screen was blank apart from "Message a business").
  const nothing = !chats.length && !businesses.length && !people.length && !resolving && !messages
  if (onFindBusinesses) rows.push({ kind: 'note', text: `${biz('biz.find')} →`, action: onFindBusinesses })
  return (
    <FlatList
      data={rows}
      keyboardShouldPersistTaps="handled"
      keyExtractor={(r, i) => r.kind === 'chat' ? `c:${r.conv.key}` : r.kind === 'biz' ? `b:${r.b.id}` : r.kind === 'person' ? `p:${r.p.kind === 'on' ? r.p.userId : r.p.phone}` : `${r.kind}:${i}`}
      renderItem={({ item }) => {
        if (item.kind === 'header') return <Txt weight="700" muted size="xs" style={{ paddingHorizontal: t.spacing.lg, paddingTop: 12, paddingBottom: 4 }}>{item.label}</Txt>
        if (item.kind === 'chat') return <ConversationRow conv={item.conv} groupName={item.conv.kind === 'group' ? groupName(item.conv.peerId) : undefined} onPress={() => onOpenChat(item.conv)} />
        if (item.kind === 'note') return (
          <Pressable onPress={item.action} disabled={!item.action} style={{ paddingHorizontal: t.spacing.lg, paddingVertical: 12, flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            {!item.action && <ActivityIndicator size="small" color={t.colors.primary} />}
            <Txt size="sm" muted={!item.action} color={item.action ? t.colors.primary : undefined} weight={item.action ? '600' : '400'}>{item.text}</Txt>
          </Pressable>
        )
        if (item.kind === 'biz') {
          const b = item.b
          return (
            <Pressable onPress={() => onOpenBusiness(b)} accessibilityRole="button" accessibilityLabel={`${biz('biz.message')} ${b.displayName}`}
              style={({ pressed }) => [{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: t.spacing.lg, paddingVertical: 10 }, pressed && { backgroundColor: t.colors.surfaceAlt }]}>
              <View style={{ width: 48, height: 48, borderRadius: 24, backgroundColor: t.colors.surface, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: t.colors.border }}>
                <Ionicons name="storefront-outline" size={22} color={t.colors.primary} />
              </View>
              <View style={{ flex: 1 }}>
                <Row gap={6}>
                  <Txt weight="700" numberOfLines={1}>{b.displayName}</Txt>
                  {b.verified && <VerifiedBadge size={16} />}
                </Row>
                <Txt size="sm" muted numberOfLines={1}>@{b.handle}{b.categoryLabel ? ` · ${b.categoryLabel}` : ''}</Txt>
              </View>
              <Ionicons name="chatbubble-ellipses" size={22} color={t.colors.primary} />
            </Pressable>
          )
        }
        const p = item.p
        return (
          <Pressable onPress={() => (p.kind === 'on' ? onOpenPerson(p) : onInvite(p))} style={({ pressed }) => [{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: t.spacing.lg, paddingVertical: 10 }, pressed && { backgroundColor: t.colors.surfaceAlt }]}>
            {p.kind === 'on'
              ? <PeerAvatar name={p.name} id={p.userId} size={48} />
              : <View style={{ width: 48, height: 48, borderRadius: 24, backgroundColor: t.colors.surface, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: t.colors.border }}><Ionicons name="person-outline" size={22} color={t.colors.textFaint} /></View>}
            <View style={{ flex: 1 }}>
              <Txt weight="700" numberOfLines={1}>{p.name}</Txt>
              {/* TC-324: your own number is "Me · Your ExiWave account" (Message yourself), never an invitation. */}
              <Txt size="sm" muted numberOfLines={1}>{p.kind === 'on' ? (p.self ? `${rConNow('rcon.self.sub')}${p.phone ? ` · ${p.phone}` : ''}` : (p.phone ?? tr('home.search.onExiWave'))) : `${p.phone} · ${tr('home.search.notOn')}`}</Txt>
            </View>
            {p.kind === 'on'
              ? <Ionicons name="chatbubble-ellipses" size={22} color={t.colors.primary} />
              : <View style={{ paddingHorizontal: 12, paddingVertical: 6, borderRadius: 14, backgroundColor: t.colors.primary }}><Txt size="xs" weight="700" color="#fff">{tr('home.search.invite').split(' ')[0]}</Txt></View>}
          </Pressable>
        )
      }}
      ListHeaderComponent={nothing ? <View style={{ paddingTop: 24 }}><Empty icon="search-outline" title={home1202Now('h12.noResults')} message={tr('home.tryName')} /></View> : null}
      ListFooterComponent={messages ? <>{messages}</> : null}
    />
  )
}

/** 23 Dec (Group settings → Appearance → Card View): one group as a tile — photo, name, members, unread count. */
function GroupCard({ conv, name, members, onPress, onLongPress }: { conv: Conversation; name: string; members?: number; onPress: () => void; onLongPress: () => void }) {
  const t = useTheme()
  const sp = useSpT()
  return (
    <Pressable onPress={onPress} onLongPress={onLongPress} accessibilityRole="button" accessibilityLabel={conv.unread > 0 ? `${name}, ${conv.unread}` : name}
      style={({ pressed }) => [{ flex: 1, alignItems: 'center', gap: 6, paddingVertical: 14, paddingHorizontal: 10, borderRadius: 16, borderWidth: 1, borderColor: t.colors.glassBorder, backgroundColor: t.colors.glassCard }, pressed && { opacity: 0.75 }]}>
      <View collapsable={false}>
        <GroupAvatar groupId={conv.peerId} size={58} />
        {conv.unread > 0 && <View style={{ position: 'absolute', top: -4, right: -6, minWidth: 22, minHeight: 22, borderRadius: 11, paddingHorizontal: 5, backgroundColor: t.colors.primary, alignItems: 'center', justifyContent: 'center' }}><Txt size="xs" weight="800" color="#fff">{conv.unread > 99 ? '99+' : conv.unread}</Txt></View>}
      </View>
      <Txt weight="800" numberOfLines={1} style={{ maxWidth: '100%' }}>{name}</Txt>
      {members !== undefined && members > 0 && <Txt size="xs" muted>{members === 1 ? sp('sp.gr.member1') : sp('sp.gr.membersN', { n: members })}</Txt>}
    </Pressable>
  )
}

/** 23 Dec (tester row 3): the circle ⋮ popup — a bottom sheet on its own card, with the screen behind dimmed. */
/** 28 Dec (owner's mockup): the Lists ▾ chip's menu — my lists, Unknown, New list — in the app's own sheet. */
function ListsMenuSheet({ title, cancel, rows, onClose }: { title: string; cancel: string; onClose: () => void
  rows: { icon: keyof typeof Ionicons.glyphMap; label: string; selected?: boolean; count?: number; onPress: () => void }[] }) {
  const t = useTheme()
  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel={cancel} style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.72)', justifyContent: 'flex-end' }}>
        <Pressable onPress={() => {}} style={{ margin: 12, marginBottom: 24, borderRadius: 22, backgroundColor: (t.dark ? '#1C1238' : t.colors.surface), borderWidth: 1, borderColor: '#7C3AED', padding: 8, elevation: 16 }}>
          <View style={{ alignSelf: 'center', width: 40, height: 4, borderRadius: 2, backgroundColor: t.dark ? '#5B4C85' : t.colors.border, marginTop: 4, marginBottom: 10 }} />
          <Txt weight="800" size="lg" style={{ paddingHorizontal: 12, paddingBottom: 8 }}>{title}</Txt>
          {rows.map((r) => (
            <Pressable key={r.label} onPress={r.onPress} accessibilityRole="button" accessibilityState={r.selected !== undefined ? { selected: r.selected } : undefined}
              style={({ pressed }) => [{ flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 12, paddingVertical: 14, borderRadius: 14 }, (pressed || r.selected) && { backgroundColor: (t.dark ? '#2A1C52' : t.colors.surfaceAlt) }]}>
              <Ionicons name={r.icon} size={22} color="#C4B5FD" />
              <Txt weight="700" style={{ flex: 1 }} numberOfLines={1}>{r.label}</Txt>
              {!!r.count && r.count > 0 && <View style={{ minWidth: 20, minHeight: 20, borderRadius: 10, backgroundColor: BRAND.pink, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 5 }}><Txt style={{ fontSize: 11, lineHeight: 14 }} weight="800" color="#fff">{r.count}</Txt></View>}
              {r.selected && <Ionicons name="checkmark" size={20} color={t.colors.primary} />}
            </Pressable>
          ))}
          <Pressable onPress={onClose} accessibilityRole="button"
            style={({ pressed }) => [{ marginTop: 6, minHeight: 48, borderRadius: 24, backgroundColor: (t.dark ? '#2A1C52' : t.colors.surfaceAlt), alignItems: 'center', justifyContent: 'center' }, pressed && { opacity: 0.8 }]}>
            <Txt weight="800">{cancel}</Txt>
          </Pressable>
        </Pressable>
      </Pressable>
    </Modal>
  )
}

export function CircleSheet({ circle, archived, onClose, onOpen, onArchive, onLeave }: { circle: CircleView | null; archived: boolean; onClose: () => void
  onOpen: (c: CircleView) => void; onArchive: (c: CircleView) => void; onLeave: (c: CircleView) => void }) {
  const t = useTheme()
  const t7 = useT7()
  const lk = useLkT()
  if (!circle) return null
  const rows: { icon: keyof typeof Ionicons.glyphMap; label: string; danger?: boolean; onPress: () => void }[] = [
    { icon: 'open-outline', label: t7('t7.sheet.open'), onPress: () => onOpen(circle) },
    { icon: archived ? 'arrow-undo-outline' : 'archive-outline', label: t7(archived ? 't7.sheet.unarchive' : 't7.sheet.archive'), onPress: () => onArchive(circle) },
    ...(circle.myRole && circle.myRole !== 'OWNER' ? [{ icon: 'exit-outline' as const, label: t7('t7.sheet.leave'), danger: true, onPress: () => onLeave(circle) }] : [])
  ]
  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel={t7('t7.sheet.cancel')} style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.72)', justifyContent: 'flex-end' }}>
        <Pressable onPress={() => {}} style={{ margin: 12, marginBottom: 24, borderRadius: 22, backgroundColor: (t.dark ? '#1C1238' : t.colors.surface), borderWidth: 1, borderColor: '#7C3AED', padding: 8, shadowColor: '#000', shadowOpacity: 0.6, shadowRadius: 20, elevation: 16 }}>
          <View style={{ alignSelf: 'center', width: 40, height: 4, borderRadius: 2, backgroundColor: t.dark ? '#5B4C85' : t.colors.border, marginTop: 4, marginBottom: 10 }} />
          <Row gap={12} style={{ paddingHorizontal: 10, paddingBottom: 12, borderBottomWidth: 1, borderBottomColor: t.dark ? '#3B2A66' : t.colors.border }}>
            <CommunityAvatar circle={circle} size={44} round />
            <View style={{ flex: 1 }}>
              <Txt weight="800" size="lg" numberOfLines={1}>{circle.name}</Txt>
              <Txt size="sm" muted>{circle.memberCount === 1 ? lk('lk.ci.member1') : lk('lk.ci.members', { n: circle.memberCount })}</Txt>
            </View>
          </Row>
          {rows.map((r) => (
            <Pressable key={r.label} onPress={r.onPress} accessibilityRole="button"
              style={({ pressed }) => [{ flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 12, paddingVertical: 14, borderRadius: 14 }, pressed && { backgroundColor: (t.dark ? '#2A1C52' : t.colors.surfaceAlt) }]}>
              <Ionicons name={r.icon} size={22} color={r.danger ? t.colors.danger : '#C4B5FD'} />
              <Txt weight="700" color={r.danger ? t.colors.danger : t.colors.text}>{r.label}</Txt>
            </Pressable>
          ))}
          <Pressable onPress={onClose} accessibilityRole="button"
            style={({ pressed }) => [{ marginTop: 6, minHeight: 48, borderRadius: 24, backgroundColor: (t.dark ? '#2A1C52' : t.colors.surfaceAlt), alignItems: 'center', justifyContent: 'center' }, pressed && { opacity: 0.8 }]}>
            <Txt weight="800">{t7('t7.sheet.cancel')}</Txt>
          </Pressable>
        </Pressable>
      </Pressable>
    </Modal>
  )
}
