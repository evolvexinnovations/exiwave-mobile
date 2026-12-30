import { useState } from 'react'
import { View, ScrollView, Platform, PermissionsAndroid, Linking } from 'react-native'
import { useRouter } from 'expo-router'
import * as Notifications from 'expo-notifications'
import { Ionicons } from '@expo/vector-icons'
import { Screen, Txt, Row, Card, Header, Button, Divider } from '../../ui/components'
import { useTheme, FEATURE } from '../../ui/theme'
import { callsApi } from '../../modules/calls'
import { apiGet } from '../../core/http/client'
import { CHANNELS, pushStatus } from '../../core/push/push'
import { callAudio } from '../../core/calls/callAudio'
import { livekit } from '../../core/calls/livekitSession'
import { useT } from '../../core/i18n'

/**
 * Settings → Calls: a one-tap test that walks the exact path a real call takes and reports each step
 * in plain words — microphone permission, ring channel + sound, push registration, server transport,
 * LiveKit token, and a real connection to a private LiveKit room with the microphone published.
 * Screenshot-able, so a user can show exactly where their phone's calls fail.
 */
type Step = { key: string; label: string; state: 'idle' | 'running' | 'ok' | 'warn' | 'fail'; detail?: string; fix?: () => void }

export default function CallDiagnostics() {
  const t = useTheme()
  const tr = useT()
  const router = useRouter()
  const [steps, setSteps] = useState<Step[]>([])
  const [running, setRunning] = useState(false)
  const [rang, setRang] = useState(false)

  const upd = (key: string, patch: Partial<Step>) => setSteps((s) => s.map((x) => (x.key === key ? { ...x, ...patch } : x)))

  async function run() {
    setRunning(true)
    const init: Step[] = [
      { key: 'mic', label: tr('calldiag.mic'), state: 'running' },
      { key: 'notif', label: tr('calldiag.notif'), state: 'idle' },
      { key: 'channel', label: tr('calldiag.channel'), state: 'idle' },
      { key: 'push', label: tr('calldiag.push'), state: 'idle' },
      { key: 'server', label: tr('calldiag.server'), state: 'idle' },
      { key: 'token', label: tr('calldiag.token'), state: 'idle' },
      { key: 'media', label: tr('calldiag.media'), state: 'idle' }
    ]
    setSteps(init)
    // 1. microphone
    try {
      if (Platform.OS === 'android') {
        const has = await PermissionsAndroid.check(PermissionsAndroid.PERMISSIONS.RECORD_AUDIO)
        const granted = has || (await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.RECORD_AUDIO)) === PermissionsAndroid.RESULTS.GRANTED
        upd('mic', granted ? { state: 'ok', detail: tr('calldiag.granted') } : { state: 'fail', detail: tr('calldiag.micDenied'), fix: () => void Linking.openSettings() })
      } else upd('mic', { state: 'ok' })
    } catch (e) { upd('mic', { state: 'fail', detail: String(e) }) }
    // 2. notifications permission
    upd('notif', { state: 'running' })
    const p = await Notifications.getPermissionsAsync()
    upd('notif', p.granted ? { state: 'ok', detail: tr('calldiag.granted') } : { state: 'fail', detail: tr('calldiag.notifDenied'), fix: () => void Linking.openSettings() })
    // 3. ring channel
    upd('channel', { state: 'running' })
    try {
      const ch = Platform.OS === 'android' ? await Notifications.getNotificationChannelAsync(CHANNELS.calls) : null
      if (Platform.OS !== 'android') upd('channel', { state: 'ok' })
      else if (!ch) upd('channel', { state: 'fail', detail: tr('calldiag.channelMissing') })
      else if (ch.importance < 4) upd('channel', { state: 'warn', detail: tr('calldiag.channelLow'), fix: () => void Linking.openSettings() })
      else upd('channel', { state: 'ok', detail: `${tr('calldiag.sound')}: ${ch.sound ?? 'default'}` })
    } catch (e) { upd('channel', { state: 'warn', detail: String(e) }) }
    // 4. push token
    upd('push', { state: 'running' })
    const ps = await pushStatus()
    upd('push', ps.token ? { state: 'ok', detail: tr('calldiag.pushOk') } : { state: 'fail', detail: ps.error ?? tr('calldiag.pushMissing') })
    // 5. server transport
    upd('server', { state: 'running' })
    let transport = 'p2p'
    try { const ice = await callsApi.ice(); transport = ice.transport ?? 'p2p'; upd('server', transport === 'livekit' ? { state: 'ok', detail: tr('calldiag.secureServer') } : { state: 'warn', detail: tr('calldiag.p2p') }) }
    catch (e) { upd('server', { state: 'fail', detail: e instanceof Error ? e.message : String(e) }) }
    // 6. token
    upd('token', { state: 'running' })
    let access: { url: string; token: string } | null = null
    try { access = await apiGet<{ url: string; token: string }>('/calls/livekit/selftest'); upd('token', { state: 'ok', detail: tr('calldiag.granted') }) }
    catch (e) { upd('token', { state: 'fail', detail: e instanceof Error ? e.message : String(e) }) }
    // 7. real media connection
    upd('media', { state: 'running' })
    if (access) {
      // Whatever happens, leave the test room and give the phone its normal audio back (a failed
      // connect used to leave audio in call mode: quiet media, earpiece routing).
      let room: import('livekit-client').Room | null = null
      const { rn, client } = livekit()
      try {
        await rn.AudioSession.startAudioSession().catch(() => {})
        room = new client.Room()
        const started = Date.now()
        await room.connect(access.url, access.token)
        await room.localParticipant.setMicrophoneEnabled(true)
        const published = room.localParticipant.audioTrackPublications.size
        const ms = Date.now() - started
        upd('media', published > 0 ? { state: 'ok', detail: tr('calldiag.mediaOk').replace('{ms}', String(ms)) } : { state: 'fail', detail: tr('calldiag.noAudioTrack') })
      } catch (e) { upd('media', { state: 'fail', detail: e instanceof Error ? e.message : String(e) }) }
      finally {
        try { await room?.disconnect() } catch { /* ignore */ }
        await rn.AudioSession.stopAudioSession().catch(() => {})
      }
    } else upd('media', { state: 'fail', detail: tr('calldiag.skipped') })
    setRunning(false)
  }

  function ringTest() {
    setRang(true)
    callAudio.previewRingtone(true)
    setTimeout(() => { callAudio.previewRingtone(false); setRang(false) }, 3000)
  }

  const icon = (s: Step['state']) => s === 'ok' ? 'checkmark-circle' : s === 'fail' ? 'close-circle' : s === 'warn' ? 'warning' : s === 'running' ? 'ellipsis-horizontal-circle' : 'ellipse-outline'
  const color = (s: Step['state']) => s === 'ok' ? '#22C55E' : s === 'fail' ? t.colors.danger : s === 'warn' ? '#F59E0B' : t.colors.textFaint

  return (
    <Screen>
      <Header title={tr('calldiag.title')} onBack={() => router.back()} />
      <ScrollView contentContainerStyle={{ padding: t.spacing.lg, gap: t.spacing.md }}>
        <Txt muted size="sm">{tr('calldiag.intro')}</Txt>
        <Button title={running ? tr('calldiag.running') : tr('calldiag.run')} variant="gradient" loading={running} onPress={run} />
        {steps.length > 0 && (
          <Card style={{ padding: 0, overflow: 'hidden' }}>
            {steps.map((s, i) => (
              <View key={s.key}>
                {i > 0 && <Divider />}
                <Row gap={12} style={{ padding: t.spacing.md, alignItems: 'flex-start' }}>
                  <Ionicons name={icon(s.state)} size={22} color={color(s.state)} />
                  <View style={{ flex: 1 }}>
                    <Txt weight="600">{s.label}</Txt>
                    {s.detail ? <Txt size="xs" muted>{s.detail}</Txt> : null}
                  </View>
                  {s.fix && <Button title={tr('calldiag.fix')} variant="secondary" onPress={s.fix} style={{ height: 34, paddingHorizontal: 12 }} />}
                </Row>
              </View>
            ))}
          </Card>
        )}
        <Card style={{ gap: 10 }}>
          <Row gap={10}><Ionicons name="volume-high" size={20} color={FEATURE.calls} /><Txt weight="700" style={{ flex: 1 }}>{tr('calldiag.ringTitle')}</Txt></Row>
          <Txt size="sm" muted>{tr('calldiag.ringHint')}</Txt>
          <Button title={rang ? tr('calldiag.ringing') : tr('calldiag.ringNow')} disabled={rang} onPress={ringTest} />
        </Card>
        <Txt size="xs" faint>{tr('calldiag.footer')}</Txt>
      </ScrollView>
    </Screen>
  )
}
