import { View, Linking } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { Txt, Button, Row } from '../../ui/components'
import { useTheme, FEATURE } from '../../ui/theme'
import { rConNow } from '../../core/i18n/extra/r1123Contacts'
import { useR5T } from '../../core/i18n/extra/r1205'
import { useCallStore } from '../../core/calls/callStore'
import { FEATURES } from '../../core/config'
import { outcomeLines, phoneSyncFailed, type SaveOutcome } from './phoneSyncModel'

/**
 * 6 Dec (owner mockup, add-to-contacts flow): after saving, a success screen instead of a pop-up — a big tick,
 * the name and number, what was saved where (ExiWave, the phone's contacts), then Message / Audio / Video when
 * they're on ExiWave, and Done. A failed phone sync is said here too, with a Settings shortcut.
 */
export function SavedContactView({ o, number, onMessage, onDone }: { o: SaveOutcome; number: string; onMessage?: () => void; onDone: () => void }) {
  const t = useTheme()
  const r5 = useR5T()
  const startCall = useCallStore((s) => s.startOutgoing)
  const warn = phoneSyncFailed(o.phone)
  const lines = outcomeLines(o).map((k) => rConNow(k).replace('{name}', o.name))
  const onExi = !!o.userId && o.exi === 'contact'
  return (
    <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 28, gap: 14 }} accessibilityLiveRegion="polite">
      <View style={{ width: 96, height: 96, borderRadius: 48, backgroundColor: warn ? '#F59E0B' : '#22C55E', alignItems: 'center', justifyContent: 'center' }}>
        <Ionicons name={warn ? 'alert' : 'checkmark'} size={56} color="#fff" />
      </View>
      <Txt size="xl" weight="800" style={{ textAlign: 'center' }}>{warn ? rConNow('rcon.out.titleWarn') : r5('r5.saved.title')}</Txt>
      <View style={{ alignItems: 'center', gap: 2 }}>
        <Txt size="lg" weight="700" numberOfLines={1}>{o.name}</Txt>
        {!!number && <Txt muted selectable>{number}</Txt>}
      </View>
      <View style={{ alignSelf: 'stretch', gap: 6, padding: 14, borderRadius: 16, backgroundColor: t.colors.surface, borderWidth: 1, borderColor: t.colors.border }}>
        {lines.map((l, i) => <Txt key={i} size="sm">{l}</Txt>)}
      </View>
      {onExi && (
        <Row gap={10} style={{ alignSelf: 'stretch' }}>
          {onMessage && <Button title={rConNow('rcon.out.message')} icon="chatbubble" variant="gradient" style={{ flex: 1 }} onPress={onMessage} />}
          <Button title={r5('r5.saved.audio')} icon="call" variant="secondary" color={FEATURE.calls} style={{ flex: 1 }} onPress={() => { void startCall(o.userId!, 'AUDIO') }} />
          {FEATURES.videoCalls && <Button title={r5('r5.saved.video')} icon="videocam" variant="secondary" color={FEATURE.calls} style={{ flex: 1 }} onPress={() => { void startCall(o.userId!, 'VIDEO') }} />}
        </Row>
      )}
      {o.phone === 'denied' && <Button title={rConNow('rcon.out.openSettings')} variant="secondary" onPress={() => { void Linking.openSettings().catch(() => {}) }} />}
      <Button title={rConNow('rcon.out.done')} variant={onExi ? 'secondary' : 'gradient'} style={{ alignSelf: 'stretch' }} onPress={onDone} />
    </View>
  )
}
