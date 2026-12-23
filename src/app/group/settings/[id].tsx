import { useState } from 'react'
import { useParT } from '../../../core/i18n/extra/parity'
import { View, ScrollView, Switch, Pressable, Alert, ActivityIndicator } from 'react-native'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Ionicons } from '@expo/vector-icons'
import { Screen, Txt, Row, Card, Header, Divider, Empty } from '../../../ui/components'
import { useFxhT } from '../../../core/i18n/extra/fixesHome'
import { useTheme } from '../../../ui/theme'
import { groupsApi } from '../../../modules/groups'
import type { GroupAudience, GroupSettingsView, UpdateGroupSettings } from '../../../modules/types'
import { usePxT, type PxKey } from '../../../core/i18n/extra/privacyx'
import { errorMessage } from '../../../shared/errors'

type BoolKey = 'showReadReceipts' | 'trackReadReceipts' | 'showReadTimestamps' | 'showDeliveryInfo' | 'showTypingIndicators' | 'showRecordingIndicators'

/**
 * Group settings. Admins get switches and choices; everyone else gets a read-only summary (the server
 * decides `canEdit` from the member's real role and rejects changes from non-admins anyway).
 * Each change is saved immediately, with a loading state per row and a clear failure message.
 */
export default function GroupSettings() {
  const { id } = useLocalSearchParams<{ id: string }>()
  const t = useTheme()
  const p = usePxT()
  const fx = useFxhT()
  const par = useParT()
  const router = useRouter()
  const qc = useQueryClient()
  const q = useQuery({ queryKey: ['group', id, 'settings'], queryFn: () => groupsApi.settings(id!), enabled: !!id })
  const [saving, setSaving] = useState<string | null>(null)
  const s = q.data
  const canEdit = !!s?.canEdit

  async function save(key: string, patch: UpdateGroupSettings) {
    if (!id || !s) return
    setSaving(key)
    const before = s
    qc.setQueryData<GroupSettingsView>(['group', id, 'settings'], { ...s, ...patch } as GroupSettingsView)
    try {
      const next = await groupsApi.updateSettings(id, patch)
      qc.setQueryData(['group', id, 'settings'], next)
      void qc.invalidateQueries({ queryKey: ['group', id] })
    } catch (e) {
      qc.setQueryData(['group', id, 'settings'], before)
      Alert.alert(p('px.saveFailed'), errorMessage(e))
    } finally { setSaving(null) }
  }

  function toggle(key: BoolKey, value: boolean) {
    if (key === 'showReadReceipts' && value) {
      Alert.alert(p('px.confirmReaders'), p('px.confirmReadersHint'), [
        { text: p('px.cancel'), style: 'cancel' },
        { text: p('px.turnOn'), onPress: () => void save(key, { showReadReceipts: true }) }
      ])
      return
    }
    void save(key, { [key]: value } as UpdateGroupSettings)
  }

  function choose(key: 'whoCanSendMessages' | 'whoCanAddMembers', current: GroupAudience) {
    Alert.alert(p(key === 'whoCanSendMessages' ? 'px.whoCanSend' : 'px.whoCanAdd'), undefined, [
      { text: p('px.allMembers') + (current === 'ALL_MEMBERS' ? '  ✓' : ''), onPress: () => current !== 'ALL_MEMBERS' && void save(key, { [key]: 'ALL_MEMBERS' }) },
      { text: p('px.adminsOnly') + (current === 'ADMINS_ONLY' ? '  ✓' : ''), onPress: () => current !== 'ADMINS_ONLY' && void save(key, { [key]: 'ADMINS_ONLY' }) },
      { text: p('px.cancel'), style: 'cancel' }
    ])
  }

  // Plain render helpers (not components defined during render, which remount on every render).
  const boolRow = ({ k, label, hint, disabled }: { k: BoolKey; label: PxKey; hint: PxKey; disabled?: boolean }) => (
    <Row key={k} style={{ padding: t.spacing.md, alignItems: 'flex-start', opacity: disabled ? 0.5 : 1 }} gap={12}>
      <View style={{ flex: 1 }}>
        <Txt weight="600">{p(label)}</Txt>
        <Txt size="sm" muted>{p(hint)}</Txt>
      </View>
      {canEdit
        ? (saving === k ? <ActivityIndicator color={t.colors.primary} /> : <Switch accessibilityLabel={p(label)} value={!!s?.[k]} disabled={disabled || !!saving} onValueChange={(v) => toggle(k, v)} trackColor={{ true: t.colors.primary }} />)
        : <Txt size="sm" weight="700" muted>{s?.[k] ? p('px.on') : p('px.off')}</Txt>}
    </Row>
  )

  const choiceRow = ({ k, label, value, fixed }: { k?: 'whoCanSendMessages' | 'whoCanAddMembers'; label: PxKey; value: string; fixed?: boolean }) => (
    <Pressable key={k ?? label} disabled={!canEdit || fixed || !k || !!saving} onPress={() => k && s && choose(k, s[k])} style={({ pressed }) => [{ padding: t.spacing.md }, pressed && { backgroundColor: t.colors.surfaceAlt }]}>
      <Row gap={12}>
        <Txt weight="600" style={{ flex: 1 }}>{p(label)}</Txt>
        {k && saving === k ? <ActivityIndicator color={t.colors.primary} /> : <Txt size="sm" weight="700" color={canEdit && !fixed ? t.colors.primary : t.colors.textMuted}>{value}</Txt>}
        {canEdit && !fixed && <Ionicons name="chevron-forward" size={18} color={t.colors.textFaint} />}
      </Row>
    </Pressable>
  )

  return (
    <Screen>
      <Header title={p('px.groupSettings')} onBack={() => router.back()} />
      {q.isLoading ? <ActivityIndicator style={{ marginTop: 40 }} color={t.colors.primary} /> : !s ? (
        // Couldn't LOAD (not "couldn't save"): show the server's reason (e.g. not a member any more) + retry.
        <Empty icon="cloud-offline-outline" title={fx('fxh.loadFailed')} message={errorMessage(q.error, fx('fxh.loadFailedHint'))} actionTitle={fx('fxh.retry')} onAction={() => void q.refetch()} />
      ) : (
        <ScrollView contentContainerStyle={{ padding: t.spacing.lg, gap: t.spacing.md, paddingBottom: 40 }}>
          {!canEdit && (
            <Row gap={8} style={{ paddingHorizontal: 4 }}>
              <Ionicons name="lock-closed-outline" size={16} color={t.colors.textMuted} />
              <Txt size="sm" muted style={{ flex: 1 }}>{p('px.adminOnlyNote')}</Txt>
            </Row>
          )}
          <Txt weight="700" muted size="sm">{p('px.secMessagePrivacy').toUpperCase()}</Txt>
          <Card style={{ padding: 0, overflow: 'hidden' }}>
            {boolRow({ k: 'showReadReceipts', label: 'px.showReaders', hint: 'px.showReadersHint' })}
            <Divider />
            {boolRow({ k: 'trackReadReceipts', label: 'px.trackReads', hint: 'px.trackReadsHint' })}
            <Divider />
            {boolRow({ k: 'showReadTimestamps', label: 'px.readTimes', hint: 'px.readTimesHint', disabled: !s.showReadReceipts })}
            <Divider />
            {boolRow({ k: 'showDeliveryInfo', label: 'px.delivery', hint: 'px.deliveryHint' })}
          </Card>

          <Txt weight="700" muted size="sm" style={{ marginTop: 8 }}>{p('px.secActivity').toUpperCase()}</Txt>
          <Card style={{ padding: 0, overflow: 'hidden' }}>
            {boolRow({ k: 'showTypingIndicators', label: 'px.typing', hint: 'px.typingHint' })}
            <Divider />
            {boolRow({ k: 'showRecordingIndicators', label: 'px.recording', hint: 'px.recordingHint' })}
            <Divider />
            {choiceRow({ label: 'px.onlineStatus', value: p('px.personalPrivacy'), fixed: true })}
          </Card>

          <Txt weight="700" muted size="sm" style={{ marginTop: 8 }}>{p('px.secMembership').toUpperCase()}</Txt>
          <Card style={{ padding: 0, overflow: 'hidden' }}>
            {choiceRow({ k: 'whoCanSendMessages', label: 'px.whoCanSend', value: p(s.whoCanSendMessages === 'ADMINS_ONLY' ? 'px.adminsOnly' : 'px.allMembers') })}
            <Divider />
            {choiceRow({ k: 'whoCanAddMembers', label: 'px.whoCanAdd', value: p(s.whoCanAddMembers === 'ADMINS_ONLY' ? 'px.adminsOnly' : 'px.allMembers') })}
            <Divider />
            {choiceRow({ label: 'px.whoCanEdit', value: p('px.adminsOnly'), fixed: true })}
            <Divider />
            <Row style={{ padding: t.spacing.md, alignItems: 'flex-start' }} gap={12}>
              <View style={{ flex: 1 }}>
                <Txt weight="600">{par('par.approve.title')}</Txt>
                <Txt size="sm" muted>{par('par.approve.hint')}</Txt>
              </View>
              {canEdit
                ? (saving === 'joinApproval' ? <ActivityIndicator color={t.colors.primary} /> : <Switch value={!!s.joinApproval} disabled={!!saving} onValueChange={(v) => void save('joinApproval', { joinApproval: v })} trackColor={{ true: t.colors.primary }} accessibilityLabel={par('par.approve.title')} />)
                : <Txt size="sm" weight="700" muted>{s.joinApproval ? p('px.on') : p('px.off')}</Txt>}
            </Row>
            {canEdit && (s.joinApproval || (s.pendingJoinRequests ?? 0) > 0) && (
              <>
                <Divider />
                <Pressable onPress={() => router.push({ pathname: '/group/requests/[id]', params: { id: id! } } as never)} accessibilityRole="button" style={({ pressed }) => [{ padding: t.spacing.md }, pressed && { backgroundColor: t.colors.surfaceAlt }]}>
                  <Row gap={12}>
                    <Txt weight="600" style={{ flex: 1 }}>{par('par.requests.title')}</Txt>
                    <Txt size="sm" weight="800" color={(s.pendingJoinRequests ?? 0) > 0 ? t.colors.primary : t.colors.textMuted}>{s.pendingJoinRequests ?? 0}</Txt>
                    <Ionicons name="chevron-forward" size={18} color={t.colors.textFaint} />
                  </Row>
                </Pressable>
              </>
            )}
          </Card>
        </ScrollView>
      )}
    </Screen>
  )
}
