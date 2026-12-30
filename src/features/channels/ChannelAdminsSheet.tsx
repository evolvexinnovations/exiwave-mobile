import { Modal, Pressable, View, ScrollView, Alert, ActivityIndicator } from 'react-native'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Ionicons } from '@expo/vector-icons'
import { useState } from 'react'
import { Txt } from '../../ui/components'
import { useTheme, BRAND } from '../../ui/theme'
import { channelsApi, type ChannelAdminEntry } from '../../modules/round5'
import { useAuthStore } from '../../core/auth/authStore'
import { useCa30T } from '../../core/i18n/extra/channelAdmin1230'
import { errorMessage } from '../../shared/errors'

/**
 * 30 Dec (owner): Channel info → Admins (the owner, admins and invites still waiting) and Transfer ownership
 * (owner only; to one of the admins - the old owner stays an admin).
 */
export function ChannelAdminsSheet({ channelId, channelName, mode, isOwner, onClose }:
  { channelId: string; channelName: string; mode: 'admins' | 'transfer'; isOwner: boolean; onClose: () => void }) {
  const t = useTheme()
  const ca = useCa30T()
  const qc = useQueryClient()
  const myId = useAuthStore((s) => s.userId)
  const q = useQuery({ queryKey: ['channel', channelId, 'admin-list'], queryFn: () => channelsApi.adminList(channelId) })
  const [busy, setBusy] = useState<string | null>(null)
  const refresh = () => Promise.all([q.refetch(), qc.invalidateQueries({ queryKey: ['channel', channelId] }), qc.invalidateQueries({ queryKey: ['channels'] })])
  const admins = q.data?.admins ?? []
  const candidates = admins.filter((a) => a.role !== 'OWNER' && a.userId !== myId)

  function transfer(a: ChannelAdminEntry) {
    Alert.alert(ca('ca30.transferQ', { name: a.displayName || '—', channel: channelName }), ca('ca30.transferQs'), [
      { text: ca('ca30.cancel'), style: 'cancel' },
      { text: ca('ca30.transferGo'), style: 'destructive', onPress: () => void (async () => {
        setBusy(a.userId)
        try { await channelsApi.transferOwnership(channelId, a.userId); await refresh(); onClose(); Alert.alert(ca('ca30.transferred', { name: a.displayName || '—' })) }
        catch (e) { Alert.alert(ca('ca30.transfer'), errorMessage(e)) } finally { setBusy(null) }
      })() },
    ])
  }
  function remove(a: ChannelAdminEntry) {
    Alert.alert(ca('ca30.removeQ', { name: a.displayName || '—' }), undefined, [
      { text: ca('ca30.cancel'), style: 'cancel' },
      { text: ca('ca30.remove'), style: 'destructive', onPress: () => void (async () => {
        setBusy(a.userId)
        try { await channelsApi.removeAdmin(channelId, a.userId); await refresh() } catch (e) { Alert.alert(ca('ca30.remove'), errorMessage(e)) } finally { setBusy(null) }
      })() },
    ])
  }
  async function cancelInvite(inviteId: string) {
    setBusy(inviteId)
    try { await channelsApi.revokeAdminInvite(channelId, inviteId); await refresh() } catch (e) { Alert.alert(ca('ca30.cancelInvite'), errorMessage(e)) } finally { setBusy(null) }
  }

  const person = (key: string, name: string, right: React.ReactNode, onPress?: () => void) => (
    <Pressable key={key} onPress={onPress} disabled={!onPress || !!busy} accessibilityRole={onPress ? 'button' : undefined}
      style={({ pressed }) => [{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, paddingHorizontal: 8, borderRadius: 12 }, pressed && { backgroundColor: t.colors.surfaceAlt }]}>
      <View style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: BRAND.violet, alignItems: 'center', justifyContent: 'center' }}>
        <Txt weight="800" color="#fff">{(name || '?').slice(0, 1).toUpperCase()}</Txt>
      </View>
      <Txt weight="700" style={{ flex: 1 }} numberOfLines={1}>{name || '—'}</Txt>
      {busy === key ? <ActivityIndicator color={t.colors.primary} /> : right}
    </Pressable>
  )

  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose}>
      <Pressable onPress={onClose} style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'flex-end' }}>
        <Pressable onPress={() => {}} style={{ maxHeight: '80%', margin: 12, marginBottom: 24, borderRadius: 20, backgroundColor: t.dark ? '#1C1238' : t.colors.surface, borderWidth: 1, borderColor: '#7C3AED', padding: 14, gap: 8 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            <Txt weight="800" size="lg" style={{ flex: 1 }}>{ca(mode === 'transfer' ? 'ca30.transfer' : 'ca30.admins')}</Txt>
            <Pressable onPress={onClose} hitSlop={10} accessibilityRole="button" accessibilityLabel={ca('ca30.cancel')}><Ionicons name="close" size={24} color={t.colors.textMuted} /></Pressable>
          </View>
          {q.isLoading ? <ActivityIndicator color={t.colors.primary} style={{ padding: 20 }} /> : q.error ? <Txt muted>{errorMessage(q.error)}</Txt> : mode === 'transfer' ? (
            <ScrollView>
              <Txt size="sm" muted style={{ marginBottom: 6 }}>{candidates.length ? ca('ca30.transferHint') : ca('ca30.transferNone')}</Txt>
              {candidates.map((a) => person(a.userId, a.displayName, <Ionicons name="chevron-forward" size={18} color={t.colors.textMuted} />, () => transfer(a)))}
            </ScrollView>
          ) : (
            <ScrollView>
              {admins.map((a) => person(a.userId, a.displayName,
                <Txt size="sm" weight="700" color={t.colors.primary}>{ca(a.role === 'OWNER' ? 'ca30.owner' : 'ca30.admin')}</Txt>,
                isOwner && a.role !== 'OWNER' ? () => remove(a) : undefined))}
              {(q.data?.pending ?? []).map((p) => person(p.id, p.inviteeName,
                (isOwner || p.inviterId === myId)
                  ? <Pressable onPress={() => void cancelInvite(p.id)} hitSlop={8} accessibilityRole="button"><Txt size="sm" weight="700" color={t.colors.danger}>{ca('ca30.cancelInvite')}</Txt></Pressable>
                  : <Txt size="sm" muted>{ca('ca30.invited')}</Txt>))}
            </ScrollView>
          )}
        </Pressable>
      </Pressable>
    </Modal>
  )
}
