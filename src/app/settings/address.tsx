import { useState } from 'react'
import { ScrollView, Platform, ToastAndroid, Alert } from 'react-native'
import { useRouter } from 'expo-router'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Screen, Txt, Header, Field, Button, Loader } from '../../ui/components'
import { useTheme } from '../../ui/theme'
import { securityApi, type PrivateDetails } from '../../modules/security'
import { useSecT } from '../../core/i18n/extra/security1203'
import { errorMessage } from '../../shared/errors'

/** Settings → Account → Address (private) (3 Dec). Never shown to other people. */
export default function AddressScreen() {
  const s = useSecT()
  const router = useRouter()
  const q = useQuery({ queryKey: ['me', 'private-details'], queryFn: securityApi.details })
  return (
    <Screen>
      <Header title={s('sec.addr.title')} onBack={() => router.back()} />
      {q.isLoading ? <Loader /> : <AddressForm initial={q.data ?? null} />}
    </Screen>
  )
}

function AddressForm({ initial }: { initial: PrivateDetails | null }) {
  const t = useTheme()
  const s = useSecT()
  const router = useRouter()
  const qc = useQueryClient()
  const [f, setF] = useState({ addressLine: initial?.addressLine ?? '', city: initial?.city ?? '', state: initial?.state ?? '', postalCode: initial?.postalCode ?? '', country: initial?.country ?? '' })
  const [busy, setBusy] = useState(false)
  async function save() {
    setBusy(true)
    try {
      const clean = (v: string) => (v.trim() ? v.trim() : null)
      const d = await securityApi.saveDetails({ addressLine: clean(f.addressLine), city: clean(f.city), state: clean(f.state), postalCode: clean(f.postalCode), country: clean(f.country) })
      qc.setQueryData(['me', 'private-details'], d)
      if (Platform.OS === 'android') ToastAndroid.show(s('sec.addr.saved'), ToastAndroid.SHORT)
      // 29 Dec (tester row 42: crashed on Save): the screen's own state settles first, then it closes on the next frame
      // (it used to close and then update the closed screen). The Save button no longer swaps its views either.
      setBusy(false)
      requestAnimationFrame(() => router.back())
      return
    } catch (e) { Alert.alert(s('sec.addr.title'), errorMessage(e, s('sec.failed'))) }
    setBusy(false)
  }
  const set = (k: keyof typeof f) => (v: string) => setF((x) => ({ ...x, [k]: v }))
  return (
    <ScrollView contentContainerStyle={{ padding: t.spacing.lg, gap: t.spacing.md }} keyboardShouldPersistTaps="handled">
      <Txt size="sm" muted>{s('sec.addr.hint')}</Txt>
      <Field label={s('sec.addr.line')} value={f.addressLine} onChangeText={set('addressLine')} maxLength={200} autoComplete="street-address" />
      <Field label={s('sec.addr.city')} value={f.city} onChangeText={set('city')} maxLength={80} />
      <Field label={s('sec.addr.state')} value={f.state} onChangeText={set('state')} maxLength={80} />
      <Field label={s('sec.addr.pin')} value={f.postalCode} onChangeText={set('postalCode')} maxLength={16} keyboardType="number-pad" autoComplete="postal-code" />
      <Field label={s('sec.addr.country')} value={f.country} onChangeText={set('country')} maxLength={64} autoComplete="postal-address-country" />
      <Button title={s('sec.addr.save')} variant="gradient" loading={busy} onPress={() => void save()} />
    </ScrollView>
  )
}
