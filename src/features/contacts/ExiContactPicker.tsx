import { useEffect, useMemo, useState } from 'react'
import { selfFirst } from './selfRow'
import { r5Now } from '../../core/i18n/extra/r1205'
import { useAuthStore } from '../../core/auth/authStore'
import { View, Modal, SectionList, Pressable, TextInput, ActivityIndicator, Linking } from 'react-native'
import { withSystemDialog } from '../security/systemDialogs'
import * as Contacts from 'expo-contacts/legacy' // SDK 57: the root module's functions throw at runtime
import { Ionicons } from '@expo/vector-icons'
import { Screen, Txt, Row, Header, Button, Avatar } from '../../ui/components'
import { useTheme, FEATURE } from '../../ui/theme'
import { useRConT } from '../../core/i18n/extra/r1123Contacts'
import { matchesQuery } from '../../shared/contactSearch'
import { toE164 } from '../../shared/phone'
import { ensureOwnCountry } from './ownCountry'
import { matchPhoneContacts } from './discovery'
import { buildPickerRows, toContactCard, type PickerRow, type PickerSource } from './pickerModel'

export type PickedContact = { name: string; phones: string[]; emails?: string[] }

/**
 * ExiWave's own contact picker for Attachment → Contact (row 71, 23 Nov): a full-screen list INSIDE the
 * app with every phone contact that has a number — people on ExiWave first (marked "ExiWave"), then
 * everyone else — searchable by name or number. It replaces the jump to the phone's Contacts app.
 * Same props as the old ContactPickerSheet, so it drops in: `visible`, `onClose`, `onPick(card)`.
 */
export function ExiContactPicker({ visible, onClose, onPick }: { visible: boolean; onClose: () => void; onPick: (card: PickedContact) => void }) {
  return (
    <Modal visible={visible} animationType="slide" presentationStyle="fullScreen" onRequestClose={onClose} statusBarTranslucent>
      {visible ? <PickerBody onClose={onClose} onPick={onPick} /> : null}
    </Modal>
  )
}

type Section = { key: 'on' | 'others'; title: string; data: PickerRow[] }

function PickerBody({ onClose, onPick }: { onClose: () => void; onPick: (card: PickedContact) => void }) {
  const t = useTheme()
  const rc = useRConT()
  const [state, setState] = useState<'loading' | 'ready' | 'denied'>('loading')
  const [source, setSource] = useState<PickerSource[]>([])
  const [exi, setExi] = useState<Record<string, string>>({}) // e164 → userId
  const [query, setQuery] = useState('')
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let alive = true
    ;(async () => {
      let perm = await Contacts.getPermissionsAsync().catch(() => null)
      // (A system dialog of ours: the app lock must not treat it as leaving ExiWave — TC-319.)
      if (perm?.status !== 'granted' && perm?.canAskAgain !== false) perm = await withSystemDialog(() => Contacts.requestPermissionsAsync()).catch(() => null)
      if (!alive) return
      if (perm?.status !== 'granted') { setState('denied'); return }
      await ensureOwnCountry()
      try {
        const { data } = await Contacts.getContactsAsync({ fields: [Contacts.Fields.PhoneNumbers, Contacts.Fields.Emails, Contacts.Fields.Name, Contacts.Fields.FirstName, Contacts.Fields.LastName, Contacts.Fields.Company], sort: Contacts.SortTypes.FirstName })
        if (!alive) return
        setSource(data.map((c, i) => ({
          id: c.id ?? `c${i}`,
          name: (c.name || [c.firstName, c.lastName].filter(Boolean).join(' ')).trim(),
          numbers: (c.phoneNumbers ?? []).map((p) => (p.number ?? p.digits ?? '').trim()).filter(Boolean),
          emails: (c.emails ?? []).map((e) => e.email ?? '').filter(Boolean),
          ...(c.company ? { org: c.company } : {})
        })))
        setState('ready')
      } catch { if (alive) { setSource([]); setState('ready') } }
      // Who is on ExiWave: the shared, incremental, hashed match (marks rows as it arrives).
      try {
        const m = await matchPhoneContacts('open')
        if (!alive || m === 'denied') return
        const map: Record<string, string> = {}
        for (const e of m.entries) { const u = m.hits[e.digest]; if (u) map[e.e164] = u }
        setExi(map)
      } catch { /* offline: everyone is listed, just without the ExiWave mark */ }
    })()
    return () => { alive = false }
  }, [attempt])

  const sections: Section[] = useMemo(() => {
    const rows = buildPickerRows(source, (raw) => toE164(raw), (e) => exi[e] ?? null)
    const f = (r: PickerRow) => r.phones.some((p) => matchesQuery(query, r.name, p))
    // My own number → "Me (You)", first (5 Dec).
    const on = selfFirst(rows.on.filter(f), useAuthStore.getState().userId, (r) => ({ ...r, name: r5Now('r5.me.label') })), others = rows.others.filter(f)
    const out: Section[] = []
    if (on.length) out.push({ key: 'on', title: `${rc('rcon.pick.onExi')} · ${on.length}`, data: on })
    if (others.length) out.push({ key: 'others', title: `${rc('rcon.pick.others')} · ${others.length}`, data: others })
    return out
  }, [source, exi, query, rc])

  function pick(r: PickerRow) {
    const exiPhone = r.phones.find((p) => !!exi[p]) ?? null
    onPick(toContactCard(r, exiPhone))
  }

  return (
    <Screen edges={['top', 'bottom']}>
      <Header title={rc('rcon.pick.title')} onBack={onClose} />
      {state === 'denied' ? (
        <View style={{ padding: t.spacing.xl, alignItems: 'center', gap: 14 }}>
          <Ionicons name="people-outline" size={44} color={t.colors.textFaint} />
          <Txt muted style={{ textAlign: 'center' }}>{rc('rcon.pick.denied')}</Txt>
          <Button title={rc('rcon.pick.allow')} variant="gradient" style={{ alignSelf: 'stretch' }}
            onPress={async () => {
              const r = await Contacts.requestPermissionsAsync().catch(() => null)
              if (r?.status === 'granted') { setState('loading'); setAttempt((n) => n + 1) } else void Linking.openSettings().catch(() => {})
            }} />
          <Button title={rc('rcon.cancel')} variant="secondary" style={{ alignSelf: 'stretch' }} onPress={onClose} />
        </View>
      ) : (
        <>
          <View style={{ paddingHorizontal: t.spacing.lg, paddingBottom: t.spacing.sm }}>
            <Row gap={8} style={{ height: 44, borderRadius: 22, paddingHorizontal: 14, backgroundColor: t.colors.surface, borderWidth: 1, borderColor: t.colors.border }}>
              <Ionicons name="search" size={18} color={t.colors.textFaint} />
              <TextInput value={query} onChangeText={setQuery} placeholder={rc('rcon.pick.search')} placeholderTextColor={t.colors.textFaint}
                autoCorrect={false} autoCapitalize="none" accessibilityLabel={rc('rcon.pick.search')}
                style={{ flex: 1, minWidth: 0, color: t.colors.text, fontSize: 16, paddingVertical: 0 }} />
              {!!query && <Pressable onPress={() => setQuery('')} hitSlop={10} accessibilityRole="button"><Ionicons name="close-circle" size={18} color={t.colors.textFaint} /></Pressable>}
            </Row>
          </View>
          {state === 'loading' ? (
            <Row gap={10} style={{ padding: t.spacing.lg }}>
              <ActivityIndicator color={FEATURE.chats} />
              <Txt muted size="sm">{rc('rcon.pick.loading')}</Txt>
            </Row>
          ) : (
            <SectionList
              style={{ flex: 1 }}
              sections={sections}
              keyExtractor={(r) => r.id}
              keyboardShouldPersistTaps="handled"
              keyboardDismissMode="on-drag"
              stickySectionHeadersEnabled={false}
              initialNumToRender={20}
              windowSize={10}
              renderSectionHeader={({ section }) => (
                <Txt muted weight="700" size="sm" style={{ paddingHorizontal: t.spacing.lg, paddingTop: t.spacing.md, paddingBottom: t.spacing.sm }}>{section.title.toUpperCase()}</Txt>
              )}
              renderItem={({ item }) => (
                <Pressable onPress={() => pick(item)} accessibilityRole="button" accessibilityLabel={item.name}
                  style={({ pressed }) => [{ paddingHorizontal: t.spacing.lg, paddingVertical: 8 }, pressed && { backgroundColor: t.colors.surfaceAlt }]}>
                  <Row gap={12}>
                    <Avatar name={item.name} id={item.userId ?? item.id} size={44} />
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Txt weight="600" numberOfLines={1}>{item.name}</Txt>
                      <Txt size="xs" muted numberOfLines={1}>{item.phones.join(' · ')}</Txt>
                    </View>
                    {item.onExi && (
                      <View style={{ paddingHorizontal: 8, height: 22, borderRadius: 11, backgroundColor: t.colors.accentSoft, justifyContent: 'center' }}>
                        <Txt size="xs" weight="700" color={FEATURE.chats}>{rc('rcon.pick.badge')}</Txt>
                      </View>
                    )}
                  </Row>
                </Pressable>
              )}
              ListEmptyComponent={<Txt muted style={{ padding: t.spacing.xl, textAlign: 'center' }}>{query ? rc('rcon.pick.noMatch') : rc('rcon.pick.none')}</Txt>}
              ListFooterComponent={<View style={{ height: 24 }} />}
            />
          )}
        </>
      )}
    </Screen>
  )
}
