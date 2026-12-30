import { useState } from 'react'
import { View, FlatList, Pressable, Image, Switch, Alert, Modal } from 'react-native'
import { useRouter } from 'expo-router'
import { Ionicons } from '@expo/vector-icons'
import { useQueryClient } from '@tanstack/react-query'
import { useAudioPlayer, setAudioModeAsync } from 'expo-audio'
import { File } from 'expo-file-system'
import { Screen, Txt, Header, Row, Empty, Button } from '../../ui/components'
import { useTheme } from '../../ui/theme'
import { useParT } from '../../core/i18n/extra/parity'
import { useT } from '../../core/i18n'
import { useStatusArchive, type ArchivedStatus } from '../../features/status/statusArchive'
import { useStatusT } from '../../features/status/ui'
import { postTextStatus, postMediaStatus, videoPayload } from '../../features/status/model'
import { unpackWaveform } from '../../features/chat/voiceWave'
import { errorMessage } from '../../shared/errors'
import { shortDate, clockTime } from '../../shared/time'

/** Status archive: your past statuses (kept on this phone after 24 h) — view, post again, delete. */
export default function StatusArchive() {
  const t = useTheme()
  const par = useParT()
  const router = useRouter()
  const items = useStatusArchive((s) => s.items)
  const enabled = useStatusArchive((s) => s.enabled)
  const [open, setOpen] = useState<ArchivedStatus | null>(null)
  return (
    <Screen>
      <Header title={par('par.sa.title')} onBack={() => router.back()} />
      <Row style={{ paddingHorizontal: t.spacing.lg, paddingBottom: 10 }}>
        <View style={{ flex: 1 }}>
          <Txt weight="700">{par('par.sa.keep')}</Txt>
          <Txt size="xs" muted>{par('par.sa.keepHint')}</Txt>
        </View>
        <Switch value={enabled} onValueChange={(v) => useStatusArchive.getState().setEnabled(v)} accessibilityLabel={par('par.sa.keep')} />
      </Row>
      <FlatList
        data={items}
        keyExtractor={(x) => x.id}
        numColumns={3}
        contentContainerStyle={items.length ? { paddingHorizontal: 12, paddingBottom: 24 } : { flex: 1 }}
        renderItem={({ item }) => <Tile a={item} onPress={() => setOpen(item)} />}
        ListEmptyComponent={<Empty icon="archive-outline" title={par('par.sa.empty')} message={par('par.sa.emptyHint')} />}
      />
      {open && <ArchiveViewer a={open} onClose={() => setOpen(null)} />}
    </Screen>
  )
}

function Tile({ a, onPress }: { a: ArchivedStatus; onPress: () => void }) {
  const t = useTheme()
  const k = a.body.kind ?? 'text'
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [{ flex: 1 / 3, aspectRatio: 0.7, padding: 4 }, pressed && { opacity: 0.7 }]} accessibilityRole="button">
      <View style={{ flex: 1, borderRadius: 12, overflow: 'hidden', backgroundColor: k === 'text' || k === 'voice' ? (a.body.bg ?? '#7C3AED') : t.colors.surfaceAlt, alignItems: 'center', justifyContent: 'center', padding: 6 }}>
        {k === 'image' && a.uri ? <Image source={{ uri: a.uri }} style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }} />
          : k === 'video' ? <Ionicons name="videocam" size={28} color={t.colors.textMuted} />
          : k === 'voice' ? <Ionicons name="mic" size={28} color="#fff" />
          : <Txt size="xs" color="#fff" weight="700" numberOfLines={5} style={{ textAlign: 'center' }}>{a.body.text}</Txt>}
        <View style={{ position: 'absolute', left: 4, bottom: 4, paddingHorizontal: 5, borderRadius: 6, backgroundColor: 'rgba(0,0,0,0.5)' }}><Txt style={{ fontSize: 10 }} color="#fff">{shortDate(a.createdAt)}</Txt></View>
      </View>
    </Pressable>
  )
}

function ArchiveViewer({ a, onClose }: { a: ArchivedStatus; onClose: () => void }) {
  const par = useParT()
  const tr = useT()
  const qc = useQueryClient()
  const st = useStatusT()
  const k = a.body.kind ?? 'text'
  const player = useAudioPlayer(k === 'voice' && a.uri ? a.uri : null)
  const [busy, setBusy] = useState(false)
  const exists = !!a.uri && (() => { try { return new File(a.uri!).exists } catch { return false } })()
  async function repost() {
    setBusy(true)
    try {
      if (k === 'text') await postTextStatus(a.body.text ?? '', a.body.bg ?? '#7C3AED')
      else if (a.uri && exists) {
        const payload = k === 'video' ? await videoPayload(a.uri) : { bytes: await new File(a.uri).bytes() }
        await postMediaStatus(k as 'image' | 'video' | 'voice', { ...payload, mimeType: a.body.mimeType ?? 'application/octet-stream', width: a.body.width, height: a.body.height, durationMs: a.body.durationMs, caption: k === 'voice' ? undefined : a.body.text, wave: a.body.wave, bg: a.body.bg })
      }
      void qc.invalidateQueries({ queryKey: ['status'] })
      onClose()
      Alert.alert(par('par.sa.reposted'))
    } catch (e) { Alert.alert(tr('chat.notSent'), errorMessage(e)) } finally { setBusy(false) }
  }
  return (
    <Modal visible animationType="fade" onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: k === 'text' || k === 'voice' ? (a.body.bg ?? '#7C3AED') : '#000', paddingTop: 48 }}>
        <Row style={{ paddingHorizontal: 16 }}>
          <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel={tr('common.cancel')}><Ionicons name="close" size={28} color="#fff" /></Pressable>
          <Txt color="#fff" weight="700" style={{ flex: 1, textAlign: 'right' }}>{shortDate(a.createdAt)} {clockTime(a.createdAt)}</Txt>
        </Row>
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 16 }}>
          {k === 'text' && <Txt color="#fff" weight="800" size="xl" style={{ textAlign: 'center' }}>{a.body.text}</Txt>}
          {k === 'image' && exists && <Image source={{ uri: a.uri }} style={{ width: '100%', height: '80%' }} resizeMode="contain" />}
          {k === 'voice' && (
            <>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 3, height: 70 }}>
                {(unpackWaveform(a.body.wave) ?? Array.from({ length: 28 }, () => 0.35)).map((l, i) => <View key={i} style={{ width: 5, height: Math.round(8 + l * 60), borderRadius: 3, backgroundColor: '#fff' }} />)}
              </View>
              {exists && <Pressable onPress={() => { void setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true }).finally(() => { player.seekTo(0); player.play() }) }} accessibilityRole="button"><Ionicons name="play-circle" size={64} color="#fff" /></Pressable>}
            </>
          )}
          {k === 'video' && <Ionicons name="videocam" size={56} color="#fff" />}
          {(k !== 'text' && !exists) && <Txt color="rgba(255,255,255,0.8)">{par('par.sa.mediaGone')}</Txt>}
          {!!a.body.text && k !== 'text' && <Txt color="#fff">{a.body.text}</Txt>}
        </View>
        <Row style={{ padding: 16, paddingBottom: 32, gap: 12 }}>
          <Button title={par('par.sa.delete')} variant="secondary" style={{ flex: 1 }} onPress={() => {
            // Confirm first: an archived status exists only on this phone, so deleting it is final.
            Alert.alert(st('statusx.deleteArchivedTitle'), st('statusx.deleteArchivedBody'), [
              { text: tr('common.cancel'), style: 'cancel' },
              { text: st('statusx.deleteAction'), style: 'destructive', onPress: () => { useStatusArchive.getState().remove(a.id); onClose() } }
            ])
          }} />
          <Button title={par('par.sa.repost')} variant="gradient" style={{ flex: 1 }} loading={busy} disabled={k !== 'text' && !exists} onPress={() => void repost()} />
        </Row>
      </View>
    </Modal>
  )
}
