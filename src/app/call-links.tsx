import { useState } from 'react'
import { View, FlatList, Pressable, Modal, Alert, Share, Platform, ToastAndroid, KeyboardAvoidingView, Switch } from 'react-native'
import { useRouter } from 'expo-router'
import { Ionicons } from '@expo/vector-icons'
import * as Clipboard from 'expo-clipboard'
import DateTimePicker from '@react-native-community/datetimepicker'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Screen, Txt, Header, Row, Empty, IconButton, Field, Button, Chip, Loader } from '../ui/components'
import { useTheme } from '../ui/theme'
import { callLinksApi, type CallLink } from '../modules/round5'
import { callLinkUrl, scheduleCallReminders, cancelCallReminders, isPast } from '../features/calls/callLinks'
import { useCallStore } from '../core/calls/callStore'
import { errorMessage } from '../shared/errors'
import { shortDate, clockTime } from '../shared/time'
import { useParT } from '../core/i18n/extra/parity'
import { useT } from '../core/i18n'

/** Calls → Call links & scheduled calls (WhatsApp): make a voice/video link, share it, schedule it, join it. */
export default function CallLinks() {
  const t = useTheme()
  const par = useParT()
  const router = useRouter()
  const q = useQuery({ queryKey: ['call-links'], queryFn: callLinksApi.mine })
  const [creating, setCreating] = useState(false)
  const [acting, setActing] = useState<CallLink | null>(null)
  const items = sortLinks(q.data ?? [])
  return (
    <Screen>
      <Header title={par('par.cl.title')} onBack={() => router.back()} right={<IconButton name="add" label={par('par.cl.create')} onPress={() => setCreating(true)} />} />
      <Txt size="sm" muted style={{ paddingHorizontal: t.spacing.lg, paddingBottom: 8 }}>{par('par.cl.hint')}</Txt>
      {q.isLoading ? <Loader /> : (
        <FlatList
          data={items}
          keyExtractor={(l) => l.id}
          contentContainerStyle={items.length === 0 ? { flex: 1 } : { paddingHorizontal: t.spacing.lg }}
          renderItem={({ item }) => <LinkRow l={item} onPress={() => setActing(item)} />}
          ListEmptyComponent={<Empty icon="link-outline" title={par('par.cl.empty')} actionTitle={par('par.cl.create')} onAction={() => setCreating(true)} />}
        />
      )}
      <CreateLink visible={creating} onClose={() => setCreating(false)} onCreated={(l) => { setCreating(false); setActing(l) }} />
      <LinkActions link={acting} onClose={() => setActing(null)} />
    </Screen>
  )
}

/** Upcoming scheduled calls first (soonest first), then the rest newest first. */
export function sortLinks(ls: CallLink[]): CallLink[] {
  const now = Date.now() - 60 * 60_000
  const upcoming = ls.filter((l) => l.scheduledAt && new Date(l.scheduledAt).getTime() >= now).sort((a, b) => a.scheduledAt!.localeCompare(b.scheduledAt!))
  const rest = ls.filter((l) => !upcoming.includes(l)).sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  return [...upcoming, ...rest]
}

export function LinkRow({ l, onPress }: { l: CallLink; onPress: () => void }) {
  const t = useTheme()
  const par = useParT()
  const name = l.title || par(l.media === 'video' ? 'par.cl.videoCall' : 'par.cl.voiceCall')
  return (
    <Pressable onPress={onPress} accessibilityRole="button" style={({ pressed }) => [{ paddingVertical: 11 }, pressed && { opacity: 0.6 }]}>
      <Row>
        <View style={{ width: 46, height: 46, borderRadius: 23, backgroundColor: t.colors.accentSoft, alignItems: 'center', justifyContent: 'center' }}>
          <Ionicons name={l.scheduledAt ? 'calendar' : l.media === 'video' ? 'videocam' : 'call'} size={21} color={t.colors.primary} />
        </View>
        <View style={{ flex: 1 }}>
          <Txt weight="700" numberOfLines={1}>{name}</Txt>
          <Txt size="sm" muted numberOfLines={1}>
            {l.scheduledAt ? `${shortDate(l.scheduledAt)} ${clockTime(l.scheduledAt)}` : par('par.cl.anytime')}
            {l.inCall > 0 ? ` · ${par('par.cl.inCall', { n: l.inCall })}` : ''}
          </Txt>
        </View>
        <Ionicons name="chevron-forward" size={18} color={t.colors.textFaint} />
      </Row>
    </Pressable>
  )
}

function LinkActions({ link, onClose }: { link: CallLink | null; onClose: () => void }) {
  const t = useTheme()
  const par = useParT()
  const tr = useT()
  const qc = useQueryClient()
  const join = useCallStore((s) => s.joinLinkCall)
  if (!link) return null
  const url = callLinkUrl(link.token)
  const name = link.title || par(link.media === 'video' ? 'par.cl.videoCall' : 'par.cl.voiceCall')
  const toast = (m: string) => { if (Platform.OS === 'android') ToastAndroid.show(m, ToastAndroid.SHORT) }
  const when = link.scheduledAt ? `${shortDate(link.scheduledAt)} ${clockTime(link.scheduledAt)}` : ''
  const row = (icon: keyof typeof Ionicons.glyphMap, label: string, onPress: () => void, danger?: boolean) => (
    <Pressable onPress={onPress} accessibilityRole="button" style={({ pressed }) => [{ flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 20, paddingVertical: 14 }, pressed && { backgroundColor: t.colors.surfaceAlt }]}>
      <Ionicons name={icon} size={21} color={danger ? t.colors.danger : t.colors.textMuted} /><Txt color={danger ? t.colors.danger : undefined}>{label}</Txt>
    </Pressable>
  )
  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose}>
      <Pressable onPress={onClose} style={{ flex: 1, backgroundColor: t.colors.overlay, justifyContent: 'flex-end' }}>
        <View style={{ backgroundColor: t.colors.card, borderTopLeftRadius: 22, borderTopRightRadius: 22, paddingTop: 16, paddingBottom: 28 }}>
          <View style={{ paddingHorizontal: 20, paddingBottom: 8 }}>
            <Txt weight="800" size="lg" numberOfLines={1}>{name}</Txt>
            {!!when && <Txt size="sm" color={t.colors.primary}>{when}</Txt>}
            <Txt size="sm" muted selectable numberOfLines={1}>{url}</Txt>
          </View>
          {row(link.media === 'video' ? 'videocam-outline' : 'call-outline', par('par.cl.join'), () => { onClose(); void join(link.token, link.media === 'video' ? 'VIDEO' : 'AUDIO', name) })}
          {row('share-social-outline', par('par.cl.share'), () => { void Share.share({ message: par(when ? 'par.cl.shareScheduled' : 'par.cl.shareText', { name, when, url }) }) })}
          {row('copy-outline', par('par.link.copy'), () => { void Clipboard.setStringAsync(url).then(() => toast(par('par.copied'))) })}
          {link.mine && row('trash-outline', par('par.cl.delete'), () => {
            Alert.alert(par('par.cl.deleteQ'), par('par.cl.deleteHint'), [
              { text: tr('common.cancel'), style: 'cancel' },
              { text: par('par.cl.delete'), style: 'destructive', onPress: async () => {
                try { await callLinksApi.revoke(link.id); await cancelCallReminders(link.id); onClose(); void qc.invalidateQueries({ queryKey: ['call-links'] }) }
                catch (e) { Alert.alert(tr('chat.failed'), errorMessage(e)) }
              } }
            ])
          }, true)}
        </View>
      </Pressable>
    </Modal>
  )
}

function CreateLink({ visible, onClose, onCreated }: { visible: boolean; onClose: () => void; onCreated: (l: CallLink) => void }) {
  const t = useTheme()
  const par = useParT()
  const qc = useQueryClient()
  const [media, setMedia] = useState<'video' | 'voice'>('video')
  const [title, setTitle] = useState('')
  const [scheduled, setScheduled] = useState(false)
  const [when, setWhen] = useState(() => { const d = new Date(Date.now() + 60 * 60_000); d.setMinutes(0, 0, 0); return d })
  const [picker, setPicker] = useState<'date' | 'time' | null>(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  async function create() {
    setBusy(true); setErr(null)
    try {
      const l = await callLinksApi.create(media, title.trim(), scheduled ? when.toISOString() : null)
      if (l.scheduledAt) await scheduleCallReminders(l)
      await qc.invalidateQueries({ queryKey: ['call-links'] })
      setTitle(''); setScheduled(false)
      onCreated(l)
    } catch (e) { setErr(errorMessage(e)) } finally { setBusy(false) }
  }
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1, justifyContent: 'flex-end', backgroundColor: t.colors.overlay }}>
        <View style={{ backgroundColor: t.colors.card, borderTopLeftRadius: 22, borderTopRightRadius: 22, padding: t.spacing.lg, gap: 12 }}>
          <Row><Txt weight="800" size="lg" style={{ flex: 1 }}>{par('par.cl.create')}</Txt><IconButton name="close" onPress={onClose} /></Row>
          <Row gap={8}>
            <Chip label={par('par.cl.video')} active={media === 'video'} onPress={() => setMedia('video')} />
            <Chip label={par('par.cl.voice')} active={media === 'voice'} onPress={() => setMedia('voice')} />
          </Row>
          <Field label={par('par.cl.name')} value={title} onChangeText={setTitle} maxLength={120} placeholder={par('par.cl.namePh')} />
          <Row style={{ justifyContent: 'space-between' }}>
            <Txt style={{ flex: 1 }}>{par('par.cl.schedule')}</Txt>
            <Switch value={scheduled} onValueChange={setScheduled} accessibilityLabel={par('par.cl.schedule')} />
          </Row>
          {scheduled && (
            <Row gap={8}>
              <Button title={shortDate(when.toISOString())} variant="secondary" icon="calendar-outline" style={{ flex: 1 }} onPress={() => setPicker('date')} />
              <Button title={clockTime(when.toISOString())} variant="secondary" icon="time-outline" style={{ flex: 1 }} onPress={() => setPicker('time')} />
            </Row>
          )}
          {picker && <DateTimePicker value={when} mode={picker} minimumDate={picker === 'date' ? new Date() : undefined} display={Platform.OS === 'ios' ? 'spinner' : 'default'}
            onChange={(_, d) => { setPicker(Platform.OS === 'ios' ? picker : null); if (d) setWhen(d) }} />}
          {err && <Txt size="sm" color={t.colors.danger}>{err}</Txt>}
          <Button title={par('par.cl.createBtn')} onPress={create} loading={busy} disabled={scheduled && isPast(when)} />
        </View>
      </KeyboardAvoidingView>
    </Modal>
  )
}
