import { useEffect, useState } from 'react'
import { useR5T } from '../../core/i18n/extra/r1205'
import { View, ScrollView, Pressable, Alert } from 'react-native'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { Ionicons } from '@expo/vector-icons'
import { Screen, Txt, Row, Card, Header, Divider, Button } from '../../ui/components'
import { useTheme } from '../../ui/theme'
import { useScreenGuard } from '../../core/screenGuard'
import { useChatPrefs } from '../../features/chat/chatPrefs'
import { useMessageStore, directKey, groupKey } from '../../features/chat/messageStore'
import { TIMER_CHOICES, timerText } from '../../features/chat/r1123Model'
import { useRChat23T } from '../../core/i18n/extra/r1123Chat'
import { errorMessage } from '../../shared/errors'
import { useC30T } from '../../core/i18n/extra/chat1130'
import { messagingApi } from '../../modules/messaging'

/**
 * Disappearing messages for one chat (tester round 23 Nov, rows 13 and 64–69): 24 hours, 7 days, 30 days or Off,
 * the current one highlighted. "Update" tells everyone in the chat (both phones then show who changed it) and goes
 * straight back to the chat; back / swipe-back leave without changing anything. A real screen instead of the old
 * alert, so it can never stay stuck over the chat.
 *
 * Params: `id` (user id or group id), `kind` ('direct' | 'group'). Linked from the chat's banner and timer lines,
 * Group info, and Contact info.
 */
export default function DisappearingMessages() {
  const t = useTheme()
  const r = useRChat23T()
  const router = useRouter()
  useScreenGuard('chat')
  const { id, kind } = useLocalSearchParams<{ id: string; kind?: 'direct' | 'group' }>()
  const key = kind === 'group' ? groupKey(id ?? '') : directKey(id ?? '')
  const current = useChatPrefs((s) => s.disappearing[key] ?? 0)
  const [picked, setPicked] = useState<number | null>(null)
  const [busy, setBusy] = useState(false)
  const c30 = useC30T()
  const r5 = useR5T()
  // TC-258: the server owns the timer; show what it says (another phone may have changed it while this one was off).
  useEffect(() => {
    if (!id) return
    let live = true
    messagingApi.getDisappearing(kind === 'group' ? { groupId: id } : { peerId: id })
      .then((v) => { if (live && typeof v.ttlSeconds === 'number') useChatPrefs.getState().setDisappearing(key, v.ttlSeconds) })
      .catch(() => { /* older server or offline: keep this phone's value */ })
    return () => { live = false }
  }, [id, kind, key])
  const choice = picked ?? current
  const changed = choice !== current

  async function update() {
    if (!id || busy) return
    if (!changed) { router.back(); return }
    setBusy(true)
    try {
      await useMessageStore.getState().setDisappearing(key, choice)
      router.back()
    } catch (e) {
      setBusy(false)
      Alert.alert(r('rc23.dm.failed'), errorMessage(e, r('rc23.dm.failedHint')))
    }
  }

  return (
    <Screen edges={['top', 'bottom']}>
      <Header title={r('rc23.dm.title')} onBack={() => router.back()} />
      <ScrollView contentContainerStyle={{ padding: t.spacing.lg, gap: t.spacing.md, paddingBottom: 24 }}>
        <View style={{ alignItems: 'center', gap: 10, paddingVertical: t.spacing.md }}>
          <View style={{ width: 88, height: 88, borderRadius: 44, backgroundColor: t.colors.accentSoft, alignItems: 'center', justifyContent: 'center' }}>
            <Ionicons name="timer-outline" size={44} color={t.colors.primary} />
          </View>
          <Txt size="lg" weight="800" style={{ textAlign: 'center' }}>{r('rc23.dm.heading')}</Txt>
          <Txt size="sm" muted style={{ textAlign: 'center', paddingHorizontal: 8 }}>{r('rc23.dm.body')}</Txt>
        </View>
        <Txt size="sm" weight="700" muted style={{ marginTop: 4 }}>{r('rc23.dm.timer')}</Txt>
        <Card style={{ padding: 0, overflow: 'hidden' }}>
          {TIMER_CHOICES.map((s, i) => {
            const on = choice === s
            return (
              <View key={s}>
                {i > 0 && <Divider />}
                <Pressable onPress={() => setPicked(s)} disabled={busy} accessibilityRole="radio" accessibilityState={{ checked: on, disabled: busy }}
                  style={({ pressed }) => [{ paddingHorizontal: t.spacing.md, paddingVertical: 14, backgroundColor: on ? t.colors.accentSoft : undefined }, pressed && { backgroundColor: t.colors.surfaceAlt }]}>
                  <Row gap={12}>
                    <Ionicons name={on ? 'radio-button-on' : 'radio-button-off'} size={22} color={on ? t.colors.primary : t.colors.textFaint} />
                    <Txt weight={on ? '800' : '600'} color={on ? t.colors.primary : undefined} style={{ flex: 1 }}>{timerText(s, r)}{s === current ? ` ${r5('r5.dm.current')}` : ''}</Txt>
                  </Row>
                </Pressable>
              </View>
            )
          })}
        </Card>
        <Row gap={8} style={{ alignItems: 'flex-start', paddingHorizontal: 4 }}>
          <Ionicons name="information-circle-outline" size={18} color={t.colors.textMuted} style={{ marginTop: 1 }} />
          <Txt size="xs" muted style={{ flex: 1 }}>{c30('c30.dm.limits')}</Txt>
        </Row>
      </ScrollView>
      <View style={{ paddingHorizontal: t.spacing.lg, paddingBottom: t.spacing.md, paddingTop: 4 }}>
        {/* 6 Dec (owner mockup): Cancel · Update side by side. */}
        <Row gap={10}>
          <Button title={r5('r5.dm.cancel')} variant="secondary" style={{ flex: 1 }} disabled={busy} onPress={() => router.back()} />
          <Button title={r('rc23.dm.update')} variant="gradient" style={{ flex: 1 }} loading={busy} disabled={!id || !changed} onPress={() => { void update() }} />
        </Row>
      </View>
    </Screen>
  )
}
