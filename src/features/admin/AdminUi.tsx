import { useState, type ReactNode } from 'react'
import { Modal, Pressable, TextInput, View } from 'react-native'
import { useRouter } from 'expo-router'
import { useQuery } from '@tanstack/react-query'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Txt, Button, Screen, Header, Loader, Empty } from '../../ui/components'
import { useTheme } from '../../ui/theme'
import { staffApi, type PlatformRole } from '../../modules/sipAdmin'
import { reasonOk } from './sipAdminModel'
import { errorMessage } from '../../shared/errors'

/**
 * Shared pieces of the Super Admin security screens (4 Dec pm). Staff tools are English-only, like the existing
 * reviewer screens. Showing a screen never grants anything: the server checks every call.
 */
export function useStaffRole() {
  return useQuery({ queryKey: ['staff', 'role'], queryFn: staffApi.role, staleTime: 5 * 60_000, retry: false })
}

/** Renders the screen only for platform staff; everyone else sees "staff only". */
export function StaffGate({ title, children }: { title: string; children: (role: PlatformRole) => ReactNode }) {
  const router = useRouter()
  const role = useStaffRole()
  const back = () => (router.canGoBack() ? router.back() : router.replace('/settings' as never))
  if (role.isLoading) return <Screen><Header title={title} onBack={back} /><Loader /></Screen>
  if (!role.data) return (
    <Screen><Header title={title} onBack={back} />
      <Empty icon="lock-closed-outline" title="Staff only" message="These security tools are for ExiWave platform administrators." />
    </Screen>
  )
  return <>{children(role.data)}</>
}

export const RISK_COLOR: Record<string, string> = { LOW: '#64748B', MEDIUM: '#D97706', HIGH: '#DC2626', CRITICAL: '#991B1B' }

export function RiskPill({ risk }: { risk?: unknown }) {
  const r = String(risk ?? 'LOW')
  const c = RISK_COLOR[r] ?? '#64748B'
  return (
    <View style={{ paddingHorizontal: 8, paddingVertical: 2, borderRadius: 999, backgroundColor: c + '22', borderWidth: 1, borderColor: c + '55' }}>
      <Txt size="xs" weight="700" color={c}>{r}</Txt>
    </View>
  )
}

export function ChipRow<T extends string>({ options, value, onChange, label }: { options: readonly T[]; value: T; onChange: (v: T) => void; label?: (v: T) => string }) {
  const t = useTheme()
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
      {options.map((o) => {
        const on = o === value
        return (
          <Pressable key={o} onPress={() => onChange(o)} accessibilityRole="radio" accessibilityState={{ checked: on }}
            style={{ paddingHorizontal: 12, paddingVertical: 6, borderRadius: 999, borderWidth: 1, borderColor: on ? t.colors.primary : t.colors.border, backgroundColor: on ? t.colors.primary + '1A' : 'transparent' }}>
            <Txt size="sm" weight={on ? '700' : '500'} color={on ? t.colors.primary : t.colors.text}>{label ? label(o) : o}</Txt>
          </Pressable>
        )
      })}
    </View>
  )
}

/**
 * Asks for the reason the server records in the audit log (10+ characters). Android has no text prompt, hence a
 * sheet. `onSubmit` may throw: the error is shown here and the sheet stays open.
 */
export function ReasonSheet({ title, body, action, danger, onSubmit, onClose }:
  { title: string; body?: string; action: string; danger?: boolean; onSubmit: (reason: string) => Promise<void>; onClose: () => void }) {
  const t = useTheme()
  const insets = useSafeAreaInsets()
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const submit = async () => {
    setBusy(true); setErr(null)
    try { await onSubmit(reason.trim()); onClose() }
    catch (e) { setErr(errorMessage(e)) }
    finally { setBusy(false) }
  }
  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose}>
      <Pressable onPress={onClose} style={{ flex: 1, backgroundColor: t.colors.overlay, justifyContent: 'flex-end' }}>
        <Pressable onPress={() => {}} style={{ backgroundColor: t.colors.card, borderTopLeftRadius: 22, borderTopRightRadius: 22, padding: 18, gap: 12, paddingBottom: 18 + insets.bottom }}>
          <Txt weight="800" size="lg">{title}</Txt>
          {!!body && <Txt size="sm" muted>{body}</Txt>}
          <TextInput value={reason} onChangeText={setReason} maxLength={300} multiline autoFocus placeholder="Reason (recorded in the audit log)"
            placeholderTextColor={t.colors.textFaint} accessibilityLabel="Reason"
            style={{ minHeight: 84, borderRadius: 12, borderWidth: 1, borderColor: t.colors.border, backgroundColor: t.colors.surface, color: t.colors.text, padding: 12, textAlignVertical: 'top' }} />
          <Txt size="xs" muted>{reasonOk(reason) ? ' ' : 'At least 10 characters.'}</Txt>
          {!!err && <Txt size="sm" color={t.colors.danger}>{err}</Txt>}
          <Button title={action} variant={danger ? 'danger' : 'gradient'} disabled={!reasonOk(reason)} loading={busy} onPress={() => { void submit() }} />
        </Pressable>
      </Pressable>
    </Modal>
  )
}

export function Section({ title, children, right }: { title: string; children: ReactNode; right?: ReactNode }) {
  const t = useTheme()
  return (
    <View style={{ borderRadius: 16, backgroundColor: t.colors.card, borderWidth: 1, borderColor: t.colors.border, padding: 14, gap: 8 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <Txt weight="800">{title}</Txt>
        {right}
      </View>
      {children}
    </View>
  )
}

export const when = (iso: unknown) => {
  if (!iso) return ''
  const d = new Date(String(iso))
  return isNaN(d.getTime()) ? '' : d.toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })
}
