import { useMemo, useState } from 'react'
import { SavedContactView } from '../../features/contacts/SavedContactView'
import type { SaveOutcome } from '../../features/contacts/phoneSyncModel'
import { View, ScrollView, Pressable, Switch, Alert, KeyboardAvoidingView, Platform } from 'react-native'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { useQuery } from '@tanstack/react-query'
import { Ionicons } from '@expo/vector-icons'
import { Screen, Txt, Row, Header, Field, Button, Card } from '../../ui/components'
import { PhoneInput } from '../../ui/PhoneInput'
import { useTheme, FEATURE } from '../../ui/theme'
import { toE164 } from '../../shared/phone'
import { useRListT } from '../../core/i18n/extra/r1116List'
import { useRConT } from '../../core/i18n/extra/r1123Contacts'
import { useMe } from '../../hooks/useMe'
import { useAuthStore } from '../../core/auth/authStore'
import { lookupNumber, saveContactEverywhere } from '../../features/contacts/addContact'
import { phoneDuplicate } from '../../features/contacts/phoneSync'
import { isOwnNumber } from '../../features/contacts/contactInfoModel'
import { showSaveOutcome } from '../../features/contacts/saveOutcomeAlert'

/**
 * Route params: name, phones and emails as JSON arrays (from a shared contact card); `userId` when the
 * person is already known (Contact Info → Add to Contacts); `mode` = 'new' (New chat → New contact),
 * 'add' (Add to Contacts) or absent (Save contact from a shared card).
 */
type Params = { name?: string; phones?: string; emails?: string; org?: string; userId?: string; mode?: 'new' | 'add' }

function parseList(v: string | undefined): string[] {
  if (!v) return []
  try { const a = JSON.parse(v) as unknown; return Array.isArray(a) ? a.filter((x): x is string => typeof x === 'string' && !!x.trim()).slice(0, 10) : [] } catch { return v.split(',').map((x) => x.trim()).filter(Boolean).slice(0, 10) }
}

/**
 * Save a contact inside ExiWave AND in the phone's own Contacts app, in one step (rows 44, 78–80,
 * 121–125, 23 Nov). Someone on ExiWave goes into your ExiWave contacts under this name (so the name
 * shows in chats, groups and calls); a number not on ExiWave is kept in ExiWave (New Chat → Invite).
 * The phone copy is added — or the existing phone contact with the same number is renamed, never
 * duplicated. If contacts access is denied, the ExiWave save stands and the user is told phone sync failed.
 *
 * TC-319 (shared contact → Save crashed after a fingerprint prompt): the phone's contacts-permission dialog was not
 * marked as ExiWave's own, so the app lock counted it as leaving the app, re-locked, and showed the biometric prompt
 * while the app was still paused — which crashed inside the native prompt. The dialog is now marked (no lock), the
 * prompt itself only appears when ExiWave is in front and never twice (chatLock.promptOnce), and everything here
 * stays inside ExiWave. All shared fields are shown for review (name, number(s), email, company, note); a number
 * already in the phone under another name is asked about — rename, keep, or cancel — never overwritten silently.
 */
export default function SaveContact() {
  const t = useTheme()
  const rl = useRListT()
  const rc = useRConT()
  const router = useRouter()
  const me = useMe()
  const myId = useAuthStore((s) => s.userId)
  const p = useLocalSearchParams<Params>()
  const phones = useMemo(() => parseList(p.phones), [p.phones])
  const sharedEmails = useMemo(() => parseList(p.emails), [p.emails])
  const [email, setEmail] = useState(sharedEmails[0] ?? '')
  const [org, setOrg] = useState((p.org ?? '').slice(0, 120))
  // The first email is editable; any further shared ones are kept as they were.
  const emails = useMemo(() => [email.trim(), ...sharedEmails.slice(1)].filter(Boolean), [email, sharedEmails])
  const fixedUser = p.userId && p.userId !== myId ? p.userId : null
  const [name, setName] = useState((p.name ?? '').slice(0, 80))
  const [number, setNumber] = useState(phones[0] ?? '')
  const [typedE164, setTypedE164] = useState('')
  const [note, setNote] = useState('')
  const [toPhone, setToPhone] = useState(true)
  const [busy, setBusy] = useState(false)
  const [saved, setSaved] = useState<{ o: SaveOutcome; number: string; message?: () => void; done: () => void } | null>(null)
  const usePicker = phones.length === 0 && !fixedUser
  const e164 = usePicker ? (typedE164 || null) : toE164(number)
  const own = !!e164 && isOwnNumber(e164, me.data?.phoneNumber, (x) => toE164(x))

  // Is this number on ExiWave? (hashed on the phone, like contact discovery). Known user → no lookup.
  const match = useQuery({
    queryKey: ['discover-one', e164],
    enabled: !!e164 && !fixedUser && !own,
    staleTime: 5 * 60_000,
    queryFn: () => lookupNumber(e164!)
  })
  const onExi = !!fixedUser || !!match.data

  async function save() {
    if (!name.trim()) { Alert.alert(rc('rcon.add.needName')); return }
    if (!e164) { Alert.alert(rc('rcon.add.needNumber')); return }
    if (own) { Alert.alert(rc('rcon.add.you')); return }
    if (busy) return
    setBusy(true)
    try {
      // Already in the phone under another name? The person decides (TC-319) — never overwritten silently.
      let existing: 'rename' | 'keep' | undefined
      if (toPhone && Platform.OS !== 'web') {
        const dup = await phoneDuplicate(e164, name)
        if (dup && !dup.sameName) {
          const choice = await new Promise<'rename' | 'keep' | 'cancel'>((resolve) => {
            Alert.alert(rc('rcon.dup.title'), rc('rcon.dup.body').replace('{old}', dup.name), [
              { text: rc('rcon.dup.rename').replace('{name}', name.trim()), onPress: () => resolve('rename') },
              { text: rc('rcon.dup.keep').replace('{old}', dup.name), onPress: () => resolve('keep') },
              { text: rc('rcon.dup.cancel'), style: 'cancel', onPress: () => resolve('cancel') }
            ], { cancelable: true, onDismiss: () => resolve('cancel') })
          })
          if (choice === 'cancel') return
          existing = choice
        }
      }
      const userId = fixedUser ?? (match.isSuccess ? (match.data?.userId ?? null) : undefined)
      const o = await saveContactEverywhere({ name, phone: e164, userId, note, emails, org, toPhone, existing })
      const done = () => { if (router.canGoBack()) router.back(); else router.replace('/contacts') }
      const extra = o.userId && o.exi === 'contact' && p.mode !== 'add'
        ? [{ text: rc('rcon.out.message'), onPress: () => router.replace({ pathname: '/chat/[id]', params: { id: o.userId!, kind: 'direct' } }) }]
        : []
      // 6 Dec: a success screen (a failure keeps the pop-up, with the form still there to try again).
      if (o.exi === 'failed') showSaveOutcome(o, { extra })
      else setSaved({ o, number: e164, message: extra.length ? extra[0].onPress : undefined, done })
    } finally { setBusy(false) }
  }

  if (saved) {
    return (
      <Screen edges={['top', 'bottom']}>
        <SavedContactView o={saved.o} number={saved.number} onMessage={saved.message ? () => saved.message?.() : (saved.o.userId && saved.o.exi === 'contact' ? () => router.replace({ pathname: '/chat/[id]', params: { id: saved.o.userId!, kind: 'direct' } }) : undefined)} onDone={saved.done} />
      </Screen>
    )
  }
  const status = own ? rc('rcon.add.you') : !e164 ? null : fixedUser ? rc('rcon.add.onExi') : match.isLoading ? rc('rcon.add.checking') : match.data ? rc('rcon.add.onExi') : match.isFetched ? rc('rcon.add.notOnExi') : null
  const title = p.mode === 'new' ? rc('rcon.save.titleNew') : p.mode === 'add' ? rc('rcon.save.titleAdd') : rl('rlist.save.title')
  return (
    <Screen>
      <Header title={title} onBack={() => router.back()} />
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
        <ScrollView contentContainerStyle={{ padding: t.spacing.lg, gap: t.spacing.lg, paddingBottom: t.spacing.xl * 2 }} keyboardShouldPersistTaps="handled">
          <Field label={rc('rcon.add.name')} value={name} onChangeText={setName} maxLength={80} autoCapitalize="words" returnKeyType="next" autoFocus={!p.name} />
          <View style={{ gap: 6 }}>
            {usePicker
              ? <PhoneInput label={rc('rcon.add.number')} value={number} onChange={(national, full) => { setNumber(national); setTypedE164(full) }} />
              : <Field label={rc('rcon.add.number')} value={number} onChangeText={setNumber} keyboardType="phone-pad" maxLength={24} editable={!fixedUser} />}
            {phones.length > 1 && !fixedUser && (
              <Row gap={8} style={{ flexWrap: 'wrap' }}>
                {phones.map((ph) => (
                  <Pressable key={ph} onPress={() => setNumber(ph)} accessibilityRole="radio" accessibilityState={{ selected: ph === number }}
                    style={{ paddingHorizontal: 12, paddingVertical: 6, borderRadius: 14, borderWidth: 1, borderColor: ph === number ? t.colors.primary : t.colors.border, backgroundColor: ph === number ? t.colors.accentSoft : 'transparent' }}>
                    <Txt size="sm" weight="600">{ph}</Txt>
                  </Pressable>
                ))}
              </Row>
            )}
            {!!status && (
              <Row gap={6}>
                {onExi && !own ? <Ionicons name="checkmark-circle" size={14} color={t.colors.success} /> : null}
                <Txt size="xs" weight="600" color={onExi && !own ? t.colors.success : t.colors.textMuted} style={{ flexShrink: 1 }}>{status}</Txt>
              </Row>
            )}
          </View>
          <Field label={rc('rcon.add.email')} value={email} onChangeText={setEmail} keyboardType="email-address" autoCapitalize="none" autoCorrect={false} maxLength={120} />
          {sharedEmails.length > 1 && <Txt size="xs" muted>{sharedEmails.slice(1).join(' · ')}</Txt>}
          <Field label={rc('rcon.add.org')} value={org} onChangeText={setOrg} maxLength={120} autoCapitalize="words" />
          <Field label={rc('rcon.add.note')} placeholder={rl('rlist.save.notePh')} value={note} onChangeText={setNote} maxLength={500} multiline
            style={{ height: 96, paddingTop: 12, textAlignVertical: 'top' }} />
          {Platform.OS !== 'web' && (
            <Card style={{ padding: t.spacing.md }}>
              <Row>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Txt weight="600">{rc('rcon.add.toPhone')}</Txt>
                  <Txt size="sm" muted>{rc('rcon.add.toPhoneHint')}</Txt>
                </View>
                <Switch value={toPhone} onValueChange={setToPhone} trackColor={{ true: FEATURE.chats }} accessibilityLabel={rc('rcon.add.toPhone')} />
              </Row>
            </Card>
          )}
          <Button title={rc('rcon.add.save')} variant="gradient" loading={busy} disabled={busy || own} onPress={() => { void save() }} />
        </ScrollView>
      </KeyboardAvoidingView>
    </Screen>
  )
}
