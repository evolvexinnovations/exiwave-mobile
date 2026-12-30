import { useEffect, useMemo, useRef, useState } from 'react'
import { View, ScrollView, Pressable, Switch, TextInput, ActivityIndicator } from 'react-native'
import { useRouter, useNavigation } from 'expo-router'
import { Ionicons } from '@expo/vector-icons'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Screen, Txt, Header, Card, Button, Field, Avatar } from '../../ui/components'
import { useTheme } from '../../ui/theme'
import { useHpT, type HpKey } from '../../core/i18n/extra/help1223'
import { supportApi, type SupportAbout, type SupportCategory, type MySupportRequest } from '../../modules/support'
import { groupsApi } from '../../modules/groups'
import { circlesApi } from '../../modules/circles'
import { channelsApi } from '../../modules/round5'
import { useMessageStore } from '../../features/chat/messageStore'
import { useDisplayName } from '../../features/chat/names'
import { useAuthStore } from '../../core/auth/authStore'
import { OFFICIAL_ACCOUNT_ID } from '../../hooks/useMe'
import { errorMessage } from '../../shared/errors'
import { emptyDraft, stepOf, back, topics, canSend, toRequest, filterPick, MAX_MESSAGE, type Draft } from '../../features/support/supportModel'

const ABOUT_ICON: Record<SupportAbout, keyof typeof Ionicons.glyphMap> = { CHAT: 'chatbubble-outline', GROUP: 'people-outline', CIRCLE: 'layers-outline', CHANNEL: 'megaphone-outline', OTHER: 'ellipsis-horizontal-circle-outline' }
const CATEGORIES: SupportCategory[] = ['SPAM', 'HARASSMENT', 'ILLEGAL', 'OTHER']

/**
 * 23 Dec (owner): Settings → Help & support → "Report a problem or get help". Asks whether the person wants to report
 * something or needs help, about a chat, group, circle or channel (or something else for help), which one, then the
 * details. ExiWave staff answer from the Admin Console; the answer arrives as a chat from ExiWave and shows under
 * "My requests" here.
 */
export default function HelpRequestScreen() {
  const t = useTheme()
  const hp = useHpT()
  const router = useRouter()
  const qc = useQueryClient()
  const [d, setD] = useState<Draft>(emptyDraft)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [sent, setSent] = useState<'REPORT' | 'HELP' | null>(null)
  const mine = useQuery({ queryKey: ['support', 'mine'], queryFn: supportApi.mine, staleTime: 30_000 })
  const step = stepOf(d)

  const goBack = () => { if (sent) return router.back(); const prev = back(d); setError(null); if (prev) setD(prev); else router.back() }
  // 30 Dec (tester row 2: Android Back on "Select a chat" left Help altogether): the phone's Back button and the back
  // gesture go one step back inside this flow too, like the ← in the header; only from the first step do they leave.
  const navigation = useNavigation()
  const latest = useRef({ d, sent })
  useEffect(() => { latest.current = { d, sent } }, [d, sent])
  useEffect(() => navigation.addListener('beforeRemove', (e) => {
    const { d: cur, sent: done } = latest.current
    if (done) return
    const prev = back(cur)
    if (!prev) return
    e.preventDefault()
    setError(null)
    setD(prev)
  }), [navigation])
  async function send() {
    if (!canSend(d) || busy) return
    setBusy(true); setError(null)
    try {
      await supportApi.send(toRequest(d))
      setSent(d.kind)
      void qc.invalidateQueries({ queryKey: ['support', 'mine'] })
    } catch (e) { setError(errorMessage(e)) } finally { setBusy(false) }
  }

  return (
    <Screen>
      <Header title={hp('hp.title')} onBack={goBack} />
      <ScrollView contentContainerStyle={{ padding: t.spacing.lg, gap: t.spacing.md, paddingBottom: 40 }} keyboardShouldPersistTaps="handled">
        {sent ? (
          <Card style={{ alignItems: 'center', gap: t.spacing.md, paddingVertical: t.spacing.xl }}>
            <Ionicons name="checkmark-circle" size={52} color={t.colors.success} />
            <Txt size="lg" weight="700" style={{ textAlign: 'center' }}>{hp(sent === 'REPORT' ? 'hp.sentReport' : 'hp.sentHelp')}</Txt>
            <Button title={hp('hp.done')} onPress={() => router.back()} />
          </Card>
        ) : step === 'kind' ? (
          <>
            <Txt size="lg" weight="700">{hp('hp.q.kind')}</Txt>
            <Choice icon="flag-outline" color={t.colors.danger} title={hp('hp.kind.report')} sub={hp('hp.kind.reportSub')} onPress={() => setD({ ...d, kind: 'REPORT' })} />
            <Choice icon="help-buoy-outline" color={t.colors.primary} title={hp('hp.kind.help')} sub={hp('hp.kind.helpSub')} onPress={() => setD({ ...d, kind: 'HELP' })} />
            <MyRequests rows={mine.data ?? []} />
          </>
        ) : step === 'about' ? (
          <>
            <Txt size="lg" weight="700">{hp('hp.q.about')}</Txt>
            {topics(d.kind!).map((a) => <Choice key={a} icon={ABOUT_ICON[a]} color={t.colors.primary} title={hp(`hp.about.${a}` as HpKey)} onPress={() => setD({ ...d, about: a })} />)}
          </>
        ) : step === 'pick' ? (
          <Picker about={d.about!} onPick={(target) => setD({ ...d, target })} />
        ) : (
          <>
            {d.target && (
              <Card style={{ flexDirection: 'row', alignItems: 'center', gap: t.spacing.md, paddingVertical: t.spacing.md }}>
                <Ionicons name={ABOUT_ICON[d.about!]} size={22} color={t.colors.primary} />
                <Txt weight="600" style={{ flex: 1 }} numberOfLines={1}>{d.target.name}</Txt>
                <Txt size="sm" muted>{hp(d.kind === 'REPORT' ? 'hp.report' : 'hp.help')}</Txt>
              </Card>
            )}
            {d.kind === 'REPORT' ? (
              <>
                <Txt size="lg" weight="700">{hp('hp.q.wrong')}</Txt>
                {CATEGORIES.map((c) => (
                  <Pressable key={c} onPress={() => setD({ ...d, category: c })} accessibilityRole="radio" accessibilityState={{ selected: d.category === c }}
                    style={{ flexDirection: 'row', alignItems: 'center', gap: t.spacing.md, paddingVertical: 12, paddingHorizontal: t.spacing.md, borderRadius: t.radius.md,
                      borderWidth: 1, borderColor: d.category === c ? t.colors.primary : t.colors.glassBorder, backgroundColor: t.colors.glassCard }}>
                    <Ionicons name={d.category === c ? 'radio-button-on' : 'radio-button-off'} size={20} color={d.category === c ? t.colors.primary : t.colors.textMuted} />
                    <Txt>{hp(`hp.cat.${c}` as HpKey)}</Txt>
                  </Pressable>
                ))}
                <Field label={hp('hp.more')} value={d.message} onChangeText={(m) => setD({ ...d, message: m })} multiline maxLength={MAX_MESSAGE} style={{ minHeight: 90, textAlignVertical: 'top' }} />
                {d.about === 'CHAT' && (
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.spacing.md }}>
                    <Txt style={{ flex: 1 }}>{hp('hp.block')}</Txt>
                    <Switch value={d.alsoBlock} onValueChange={(v) => setD({ ...d, alsoBlock: v })} accessibilityLabel={hp('hp.block')} />
                  </View>
                )}
                <Txt size="sm" muted>{hp('hp.private')}</Txt>
              </>
            ) : (
              <>
                <Txt size="lg" weight="700">{hp('hp.need')}</Txt>
                <Field placeholder={hp('hp.needHint')} value={d.message} onChangeText={(m) => setD({ ...d, message: m })} multiline maxLength={MAX_MESSAGE} autoFocus style={{ minHeight: 120, textAlignVertical: 'top' }} />
              </>
            )}
            {error && <Txt color={t.colors.danger}>{error}</Txt>}
            <Button title={hp('hp.send')} icon="send" variant="gradient" loading={busy} disabled={!canSend(d)} onPress={() => void send()} />
          </>
        )}
      </ScrollView>
    </Screen>
  )
}

function Choice({ icon, color, title, sub, onPress }: { icon: keyof typeof Ionicons.glyphMap; color: string; title: string; sub?: string; onPress: () => void }) {
  const t = useTheme()
  return (
    <Card onPress={onPress} style={{ flexDirection: 'row', alignItems: 'center', gap: t.spacing.md, paddingVertical: t.spacing.md }}>
      <View style={{ width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center', backgroundColor: color + '22' }}>
        <Ionicons name={icon} size={22} color={color} />
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        <Txt weight="600">{title}</Txt>
        {sub ? <Txt size="sm" muted>{sub}</Txt> : null}
      </View>
      <Ionicons name="chevron-forward" size={18} color={t.colors.textMuted} />
    </Card>
  )
}

/** Step 3: which chat, group, circle or channel. */
function Picker({ about, onPick }: { about: SupportAbout; onPick: (target: { id: string; name: string }) => void }) {
  const t = useTheme()
  const hp = useHpT()
  const [q, setQ] = useState('')
  const myId = useAuthStore((s) => s.userId)
  const conversations = useMessageStore((s) => s.conversations())
  const chats = useMemo(() => conversations.filter((c) => c.kind === 'direct' && c.peerId !== myId && c.peerId !== OFFICIAL_ACCOUNT_ID).map((c) => c.peerId), [conversations, myId])
  const groups = useQuery({ queryKey: ['groups'], queryFn: async () => (await groupsApi.mine(0, 100)).items, enabled: about === 'GROUP', staleTime: 60_000 })
  const circles = useQuery({ queryKey: ['circles'], queryFn: async () => (await circlesApi.mine('ACTIVE', 0, 100)).items, enabled: about === 'CIRCLE', staleTime: 60_000 })
  const channels = useQuery({ queryKey: ['channels', 'mine'], queryFn: channelsApi.mine, enabled: about === 'CHANNEL', staleTime: 60_000 })
  const dir = useQuery({ queryKey: ['channels', 'dir', q.trim()], queryFn: () => channelsApi.directory(q.trim()), enabled: about === 'CHANNEL' && q.trim().length >= 2 })
  const rows: { id: string; name: string }[] = about === 'GROUP' ? (groups.data ?? []) : about === 'CIRCLE' ? (circles.data ?? [])
    : about === 'CHANNEL' ? (q.trim().length >= 2 ? (dir.data?.items ?? []) : (channels.data ?? [])) : []
  const shown = about === 'CHANNEL' && q.trim().length >= 2 ? rows : filterPick(rows, q)
  const loading = (about === 'GROUP' && groups.isLoading) || (about === 'CIRCLE' && circles.isLoading) || (about === 'CHANNEL' && (channels.isLoading || dir.isFetching))
  return (
    <>
      <Txt size="lg" weight="700">{hp(`hp.q.pick.${about}` as HpKey)}</Txt>
      <TextInput value={q} onChangeText={setQ} placeholder={hp('hp.search')} placeholderTextColor={t.colors.textFaint} accessibilityLabel={hp('hp.search')}
        style={{ color: t.colors.text, backgroundColor: t.colors.glassCard, borderRadius: t.radius.md, borderWidth: 1, borderColor: t.colors.glassBorder, paddingHorizontal: t.spacing.md, height: 42 }} />
      {about === 'CHANNEL' && <Txt size="sm" muted>{hp('hp.channelHint')}</Txt>}
      {loading && <ActivityIndicator color={t.colors.primary} />}
      {about === 'CHAT'
        ? (chats.length ? chats.map((id) => <ChatRow key={id} id={id} q={q} onPick={onPick} />) : <Txt muted>{hp('hp.none')}</Txt>)
        : !loading && (shown.length ? shown.map((r) => <PickRow key={r.id} id={r.id} name={r.name} onPress={() => onPick({ id: r.id, name: r.name })} />) : <Txt muted>{hp('hp.none')}</Txt>)}
    </>
  )
}

function ChatRow({ id, q, onPick }: { id: string; q: string; onPick: (target: { id: string; name: string }) => void }) {
  const name = useDisplayName(id)
  if (q.trim() && !name.toLowerCase().includes(q.trim().toLowerCase())) return null
  return <PickRow id={id} name={name} onPress={() => onPick({ id, name })} />
}

function PickRow({ id, name, onPress }: { id: string; name: string; onPress: () => void }) {
  const t = useTheme()
  return (
    <Pressable onPress={onPress} accessibilityRole="button" style={({ pressed }) => [{ flexDirection: 'row', alignItems: 'center', gap: t.spacing.md, paddingVertical: 8 }, pressed && { opacity: 0.6 }]}>
      <Avatar name={name} id={id} size={40} />
      <Txt weight="500" style={{ flex: 1 }} numberOfLines={1}>{name}</Txt>
      <Ionicons name="chevron-forward" size={16} color={t.colors.textMuted} />
    </Pressable>
  )
}

/** The person's earlier requests and ExiWave's answers. */
function MyRequests({ rows }: { rows: MySupportRequest[] }) {
  const t = useTheme()
  const hp = useHpT()
  if (!rows.length) return null
  return (
    <View style={{ gap: t.spacing.sm, marginTop: t.spacing.md }}>
      <Txt size="md" weight="700">{hp('hp.mine')}</Txt>
      {rows.slice(0, 10).map((r) => (
        <Card key={r.id} style={{ gap: 4, paddingVertical: t.spacing.md }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
            <Txt weight="600" numberOfLines={1} style={{ flex: 1 }}>{hp(r.kind === 'REPORT' ? 'hp.report' : 'hp.help')} · {r.targetName || hp(`hp.about.${r.about}` as HpKey)}</Txt>
            <Txt size="sm" color={r.state === 'ANSWERED' ? t.colors.success : undefined} muted={r.state !== 'ANSWERED'}>{hp(`hp.state.${r.state}` as HpKey)}</Txt>
          </View>
          {r.message ? <Txt size="sm" muted numberOfLines={2}>{r.message}</Txt> : null}
          {r.reply ? <Txt size="sm">{hp('hp.reply', { text: r.reply })}</Txt> : null}
        </Card>
      ))}
    </View>
  )
}
