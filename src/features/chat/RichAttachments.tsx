import { useCallback, useEffect, useMemo, useState } from 'react'
import { optionsAlert } from '../../ui/OptionsAlert'
import { router } from 'expo-router'
import { View, Pressable, TextInput, ScrollView, FlatList, Switch, Linking, Share, Alert, ActivityIndicator } from 'react-native'
import { Modal } from '../../ui/SheetModal'
import { Ionicons } from '@expo/vector-icons'
import { WebView } from 'react-native-webview'
import * as Location from 'expo-location'
import * as Contacts from 'expo-contacts/legacy'
import { useQuery } from '@tanstack/react-query'
import { Txt, Row, Button, IconButton, Screen } from '../../ui/components'
import { useLiveShares, stopLiveShare } from './liveLocation'
import { LIVE_DURATIONS_MIN, liveState } from './liveLocationModel'
import { useParT } from '../../core/i18n/extra/parity'
import { clockTime } from '../../shared/time'
import { useTheme, FEATURE, avatarColor } from '../../ui/theme'
import { PeerAvatar } from '../../ui/PhotoAvatar'
import { useAppPrefs } from '../../core/prefs/appPrefs'
import { useAuthStore } from '../../core/auth/authStore'
import { useT, tNow } from '../../core/i18n'
import { attachmentsStrings, type AttachmentsKey } from '../../core/i18n/extra/attachments'
import { APP_CONFIG } from '../../core/config'
import { contactsApi, phoneDigest } from '../../modules/contacts'
import { toE164 } from '../../shared/phone'
import { useDisplayName } from './names'
import { useMessageStore, type ChatMessage } from './messageStore'
import {
  osmEmbedUrl, mapsLinks, accuracyText, contactInitial, tallyPoll, nextChoices, uniqueChoices, validatePollDraft,
  POLL_MAX_OPTIONS, POLL_QUESTION_MAX, POLL_OPTION_MAX, type LocationPayload, type ContactPayload, type PollPayload
} from './richKinds'

/**
 * Rich chat attachments — Location, Contact card and Poll — composer sheets + bubble blocks.
 * Everything is carried inside the E2E message body (see envelope.ts); votes are 'vote' controls
 * folded into the poll message by the store. No map SDKs / API keys: maps are an OpenStreetMap embed
 * in the WebView the app already ships, and "Open in Maps" hands off to the phone's maps app.
 */

// ---------------------------------------------------------------- i18n

/** `a(key)` for the attachment strings (kept outside strings.ts), falling back to English. */
export function useAttachT(): (k: AttachmentsKey) => string {
  const lang = useAppPrefs((s) => s.language)
  return useCallback((k: AttachmentsKey) => attachmentsStrings[lang]?.[k] ?? attachmentsStrings.en[k], [lang])
}

// ---------------------------------------------------------------- shared bits

function SheetFrame({ visible, onClose, title, children, tall }: { visible: boolean; onClose: () => void; title: string; children: React.ReactNode; tall?: boolean }) {
  const t = useTheme()
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable onPress={onClose} style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.35)', justifyContent: 'flex-end' }}>
        <Pressable onPress={() => {}} style={{ backgroundColor: t.colors.bg, borderTopLeftRadius: 20, borderTopRightRadius: 20, paddingBottom: 24, paddingTop: 10, maxHeight: tall ? '92%' : '80%' }}>
          <View style={{ alignSelf: 'center', width: 36, height: 4, borderRadius: 2, backgroundColor: t.colors.border, marginBottom: 6 }} />
          <Row style={{ paddingHorizontal: t.spacing.lg, paddingVertical: 6 }}>
            <Txt size="lg" weight="800" style={{ flex: 1 }}>{title}</Txt>
            <IconButton name="close" onPress={onClose} />
          </Row>
          {children}
        </Pressable>
      </Pressable>
    </Modal>
  )
}

/** Map preview via the OpenStreetMap embed. `interactive=false` lets the parent Pressable take touches. */
function MapPreview({ lat, lng, height, interactive, radius = 12 }: { lat: number; lng: number; height: number; interactive: boolean; radius?: number }) {
  const t = useTheme()
  const [loading, setLoading] = useState(true)
  const url = osmEmbedUrl(lat, lng)
  return (
    <View style={{ height, borderRadius: radius, overflow: 'hidden', backgroundColor: t.colors.surfaceAlt }} pointerEvents={interactive ? 'auto' : 'none'}>
      <WebView
        source={{ uri: url }}
        style={{ flex: 1, backgroundColor: t.colors.surfaceAlt }}
        scrollEnabled={interactive}
        javaScriptEnabled
        domStorageEnabled={false}
        setSupportMultipleWindows={false}
        onLoadEnd={() => setLoading(false)}
        onShouldStartLoadWithRequest={(req) => /^(https?:\/\/)?([a-z0-9-]+\.)*openstreetmap\.org(\/|$)/i.test(req.url) || req.url.startsWith('about:')}
      />
      {loading && <View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' }}><ActivityIndicator color={t.colors.textMuted} /></View>}
    </View>
  )
}

async function openInMaps(lat: number, lng: number, label: string | undefined, onFail: () => void) {
  const { geo, web } = mapsLinks(lat, lng, label)
  try { await Linking.openURL(geo) } catch {
    try { await Linking.openURL(web) } catch { onFail() }
  }
}

// ---------------------------------------------------------------- location

type Fix = { lat: number; lng: number; accuracy?: number; label?: string }

function addressLabel(a: Location.LocationGeocodedAddress | undefined): string | undefined {
  if (!a) return undefined
  const parts = [a.name && a.name !== a.street ? a.name : null, a.street, a.district, a.city, a.region].filter((x): x is string => !!x)
  const uniq = parts.filter((p, i) => parts.indexOf(p) === i)
  return uniq.length ? uniq.slice(0, 4).join(', ') : a.formattedAddress ?? undefined
}

export function LocationSheet({ visible, onClose, onSend, onShareLive }: { visible: boolean; onClose: () => void; onSend: (loc: LocationPayload) => Promise<void> | void; onShareLive?: (minutes: number) => void }) {
  const a = useAttachT()
  return (
    <SheetFrame visible={visible} onClose={onClose} title={a('att.loc.title')}>
      {visible && <LocationSheetBody onSend={onSend} onShareLive={onShareLive} />}
    </SheetFrame>
  )
}

/** Mounted only while the sheet is open, so every open starts a fresh fix. */
function LocationSheetBody({ onSend, onShareLive }: { onSend: (loc: LocationPayload) => Promise<void> | void; onShareLive?: (minutes: number) => void }) {
  const par = useParT()
  const t = useTheme()
  const tr = useT()
  const a = useAttachT()
  const [fix, setFix] = useState<Fix | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(true)
  const [sending, setSending] = useState(false)
  // Phone, 2 Dec: after "Don't allow" the sheet only said "Allow location access…" and nothing on it worked.
  // Now a button asks again (or opens Settings when Android won't ask any more) and retries.
  const [denied, setDenied] = useState<null | { canAskAgain: boolean }>(null)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let alive = true
    ;(async () => {
      try {
        setError(null); setDenied(null); setBusy(true)
        const perm = await Location.requestForegroundPermissionsAsync()
        if (!perm.granted) { if (alive) { setError(a('att.loc.permDenied')); setDenied({ canAskAgain: perm.canAskAgain !== false }) } return }
        // Quick first paint from the last known fix, then a fresh high-accuracy one.
        const last = await Location.getLastKnownPositionAsync({ maxAge: 60_000 }).catch(() => null)
        if (last && alive) setFix({ lat: last.coords.latitude, lng: last.coords.longitude, accuracy: last.coords.accuracy ?? undefined })
        const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High })
        if (!alive) return
        const fresh: Fix = { lat: pos.coords.latitude, lng: pos.coords.longitude, accuracy: pos.coords.accuracy ?? undefined }
        setFix(fresh)
        // Address is best-effort (platform geocoder, no key); the pin is still useful without it.
        try {
          const [addr] = await Location.reverseGeocodeAsync({ latitude: fresh.lat, longitude: fresh.lng })
          if (alive) setFix((f) => (f ? { ...f, label: addressLabel(addr) } : f))
        } catch { /* no address */ }
      } catch {
        if (alive) setError(a('att.loc.failed'))
      } finally { if (alive) setBusy(false) }
    })()
    return () => { alive = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attempt])

  function allowLocation() {
    if (denied?.canAskAgain) setAttempt((n) => n + 1)
    else void Linking.openSettings()
  }

  async function send() {
    if (!fix || sending) return
    setSending(true)
    try { await onSend({ lat: fix.lat, lng: fix.lng, accuracy: fix.accuracy, label: fix.label }) } finally { setSending(false) }
  }

  const acc = accuracyText(fix?.accuracy)
  return (
      <View style={{ paddingHorizontal: t.spacing.lg, gap: 12 }}>
        {fix ? (
          <Pressable onPress={() => openInMaps(fix.lat, fix.lng, fix.label, () => Alert.alert(a('att.loc.noMaps')))}>
            <MapPreview lat={fix.lat} lng={fix.lng} height={240} interactive />
            <Txt size="xs" faint style={{ textAlign: 'center', marginTop: 6 }}>{a('att.loc.tapPreview')}</Txt>
          </Pressable>
        ) : (
          <View style={{ height: 240, borderRadius: 12, backgroundColor: t.colors.surfaceAlt, alignItems: 'center', justifyContent: 'center', gap: 10 }}>
            {error ? <Ionicons name="location-outline" size={36} color={t.colors.textFaint} /> : <ActivityIndicator color={FEATURE.chats} />}
            <Txt size="sm" muted style={{ textAlign: 'center', paddingHorizontal: 24 }}>{error ?? a('att.loc.locating')}</Txt>
            {!!denied && (
              <Pressable onPress={allowLocation} accessibilityRole="button" style={({ pressed }) => [{ paddingHorizontal: 18, paddingVertical: 10, borderRadius: 20, backgroundColor: FEATURE.chats }, pressed && { opacity: 0.8 }]}>
                <Txt weight="700" color="#fff">{denied.canAskAgain ? a('att.loc.allow') : tr('common.openSettings')}</Txt>
              </Pressable>
            )}
          </View>
        )}
        <Pressable onPress={send} disabled={!fix || sending} style={({ pressed }) => [{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, borderRadius: 14, backgroundColor: t.colors.surface, borderWidth: 0.5, borderColor: t.colors.border, opacity: !fix ? 0.5 : pressed ? 0.7 : 1 }]}>
          <View style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: '#22C55E', alignItems: 'center', justifyContent: 'center' }}>
            {sending ? <ActivityIndicator color="#fff" /> : <Ionicons name="navigate" size={22} color="#fff" />}
          </View>
          <View style={{ flex: 1 }}>
            <Txt weight="700">{a('att.loc.sendCurrent')}</Txt>
            <Row gap={6} style={{ marginTop: 2, flexWrap: 'wrap' }}>
              {acc && <View style={{ backgroundColor: t.colors.surfaceAlt, borderRadius: 8, paddingHorizontal: 6, paddingVertical: 1 }}><Txt size="xs" muted>{a('att.loc.accurateTo')} {acc}</Txt></View>}
              {busy && fix && <ActivityIndicator size="small" color={t.colors.textFaint} />}
            </Row>
            {!!fix?.label && <Txt size="xs" muted numberOfLines={2} style={{ marginTop: 2 }}>{fix.label}</Txt>}
          </View>
          <Ionicons name="send" size={18} color={fix ? FEATURE.chats : t.colors.textFaint} />
        </Pressable>
        {onShareLive && (
          <Pressable onPress={() => optionsAlert(par('par.live.share'), par('par.live.shareHint'), [
            ...LIVE_DURATIONS_MIN.map((m) => ({ text: par(m === 15 ? 'par.live.15m' : m === 60 ? 'par.live.1h' : 'par.live.8h'), onPress: () => onShareLive(m) })),
            { text: tr('common.cancel'), style: 'cancel' as const }
          ])} style={({ pressed }) => [{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, borderRadius: 14, backgroundColor: t.colors.surface, borderWidth: 0.5, borderColor: t.colors.border, opacity: pressed ? 0.7 : 1 }]} accessibilityRole="button">
            <View style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: FEATURE.chats, alignItems: 'center', justifyContent: 'center' }}>
              <Ionicons name="radio-outline" size={22} color="#fff" />
            </View>
            <View style={{ flex: 1 }}>
              <Txt weight="700">{par('par.live.share')}</Txt>
              <Txt size="xs" muted>{par('par.live.shareSub')}</Txt>
            </View>
          </Pressable>
        )}
        <Txt size="xs" faint style={{ textAlign: 'center' }}>{tr('chat.menu.encryption')} · E2E</Txt>
      </View>
  )
}

export function LocationBlock({ msg, mine, onLongPress }: { msg: ChatMessage; mine: boolean; onLongPress?: () => void }) {
  const t = useTheme()
  const a = useAttachT()
  const loc = msg.body.location!
  const par = useParT()
  const sharing = useLiveShares((s) => s.shares.some((x) => x.msgId === msg.id))
  const live = useLiveClock(loc)
  const fg = mine ? '#fff' : t.colors.text
  const sub = mine ? 'rgba(255,255,255,0.75)' : t.colors.textMuted
  const open = () => openInMaps(loc.lat, loc.lng, loc.label, () => Alert.alert(a('att.loc.noMaps')))
  const acc = accuracyText(loc.accuracy)
  return (
    <View style={{ width: 240, gap: 6, marginBottom: msg.body.text ? 6 : 0 }}>
      <Pressable onPress={open} onLongPress={onLongPress} delayLongPress={250}>
        <MapPreview lat={loc.lat} lng={loc.lng} height={220} interactive={false} />
        <View style={{ position: 'absolute', top: 8, left: 8, backgroundColor: 'rgba(0,0,0,0.55)', borderRadius: 8, paddingHorizontal: 6, paddingVertical: 2, flexDirection: 'row', alignItems: 'center', gap: 4 }}>
          <Ionicons name={live ? 'radio' : 'location'} size={12} color={live === 'live' ? '#4ADE80' : '#fff'} />
          <Txt size="xs" color="#fff" weight="700">{live === 'live' ? par('par.live.label') : live === 'ended' ? par('par.live.ended') : a('att.loc.label')}</Txt>
        </View>
      </Pressable>
      {live === 'live' && loc.live && <Txt size="xs" color={sub}>{par('par.live.until', { time: clockTime(loc.live.until) })}{loc.live.updatedAt ? ` · ${par('par.live.updated', { time: clockTime(loc.live.updatedAt) })}` : ''}</Txt>}
      {mine && sharing && live === 'live' && (
        <Pressable onPress={() => void stopLiveShare(msg.id)} accessibilityRole="button" style={({ pressed }) => [{ alignItems: 'center', paddingVertical: 8, borderRadius: 10, backgroundColor: 'rgba(255,255,255,0.18)' }, pressed && { opacity: 0.7 }]}>
          <Txt size="sm" weight="800" color="#FECACA">{par('par.live.stop')}</Txt>
        </Pressable>
      )}
      {!!loc.label && <Txt size="sm" color={fg} numberOfLines={3}>{loc.label}</Txt>}
      <Row gap={6} style={{ justifyContent: 'space-between' }}>
        <Txt size="xs" color={sub}>{loc.lat.toFixed(5)}, {loc.lng.toFixed(5)}{acc ? ` · ${acc}` : ''}</Txt>
      </Row>
      <Pressable onPress={open} onLongPress={onLongPress} delayLongPress={250} style={({ pressed }) => [{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: 8, borderRadius: 10, backgroundColor: mine ? 'rgba(255,255,255,0.18)' : t.colors.surfaceAlt }, pressed && { opacity: 0.7 }]}>
        <Ionicons name="map-outline" size={16} color={mine ? '#fff' : FEATURE.chats} />
        <Txt size="sm" weight="700" color={mine ? '#fff' : FEATURE.chats}>{a('att.loc.openMaps')}</Txt>
      </Pressable>
    </View>
  )
}

// ---------------------------------------------------------------- contact

type PhoneBookRow = { id: string; name: string; phones: string[]; emails: string[] }

function normalisePhones(list: Contacts.PhoneNumber[] | undefined): string[] {
  const out: string[] = []
  for (const p of list ?? []) {
    const raw = (p.number ?? p.digits ?? '').trim()
    if (!raw) continue
    const e164 = toE164(raw) ?? raw.replace(/[^\d+]/g, '')
    if (e164 && !out.includes(e164)) out.push(e164)
  }
  return out
}

function toCard(c: Contacts.Contact): ContactPayload | null {
  const phones = normalisePhones(c.phoneNumbers)
  if (phones.length === 0) return null
  const emails = (c.emails ?? []).map((e) => (e.email ?? '').trim()).filter(Boolean)
  const name = (c.name || [c.firstName, c.lastName].filter(Boolean).join(' ') || phones[0]).trim()
  return { name, phones, ...(emails.length ? { emails } : {}) }
}

/**
 * Contact picker: the system picker (ACTION_PICK on Android) when it's available, else a searchable
 * in-app list of phone-book entries with numbers. Opening it requests the contacts permission.
 */
export function ContactPickerSheet({ visible, onClose, onPick }: { visible: boolean; onClose: () => void; onPick: (card: ContactPayload) => void }) {
  if (!visible) return null
  return <ContactPickerBody onClose={onClose} onPick={onPick} />
}

/** Mounted only while open: runs the system picker once, or shows the in-app list / a denial. */
function ContactPickerBody({ onClose, onPick }: { onClose: () => void; onPick: (card: ContactPayload) => void }) {
  const t = useTheme()
  const tr = useT()
  const a = useAttachT()
  const [mode, setMode] = useState<'native' | 'list' | 'denied'>('native')
  const [rows, setRows] = useState<PhoneBookRow[] | null>(null)
  const [query, setQuery] = useState('')

  useEffect(() => {
    let alive = true
    ;(async () => {
      const perm = await Contacts.requestPermissionsAsync()
      if (!alive) return
      if (perm.status !== 'granted') { setMode('denied'); return }
      try {
        const picked = await Contacts.presentContactPickerAsync()
        if (!alive) return
        if (!picked) { onClose(); return } // user cancelled the system picker
        const card = toCard(picked)
        if (!card) { Alert.alert(a('att.contact.noPhone')); return }
        onPick(card)
      } catch {
        // Picker not available on this platform/launcher → in-app list.
        if (!alive) return
        setMode('list')
        try {
          const { data } = await Contacts.getContactsAsync({ fields: [Contacts.Fields.PhoneNumbers, Contacts.Fields.Emails, Contacts.Fields.Name], sort: Contacts.SortTypes.FirstName })
          if (!alive) return
          const list: PhoneBookRow[] = []
          for (const c of data) {
            const card = toCard(c)
            if (card) list.push({ id: c.id ?? `${card.name}:${card.phones[0]}`, name: card.name, phones: card.phones, emails: card.emails ?? [] })
          }
          setRows(list)
        } catch { setRows([]) }
      }
    })()
    return () => { alive = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const filtered = useMemo(() => {
    if (!rows) return []
    const q = query.trim().toLowerCase()
    if (!q) return rows
    const digits = q.replace(/\D/g, '')
    return rows.filter((r) => r.name.toLowerCase().includes(q) || (digits.length >= 3 && r.phones.some((p) => p.replace(/\D/g, '').includes(digits))))
  }, [rows, query])

  // The system picker drives its own UI; we only show a sheet for the fallback list or a denial.
  if (mode === 'native') return null
  return (
    <SheetFrame visible onClose={onClose} title={a('att.contact.title')} tall>
      {mode === 'denied' ? (
        <View style={{ padding: t.spacing.lg, alignItems: 'center', gap: 12 }}>
          <Ionicons name="people-outline" size={40} color={t.colors.textFaint} />
          <Txt muted style={{ textAlign: 'center' }}>{a('att.contact.permDenied')}</Txt>
          <Button title={tr('common.cancel')} variant="secondary" onPress={onClose} />
        </View>
      ) : (
        <>
          <View style={{ paddingHorizontal: t.spacing.lg, marginBottom: 8 }}>
            <Row gap={8} style={{ backgroundColor: t.colors.surface, borderRadius: 12, borderWidth: 0.5, borderColor: t.colors.border, paddingHorizontal: 12, height: 42 }}>
              <Ionicons name="search" size={18} color={t.colors.textFaint} />
              <TextInput value={query} onChangeText={setQuery} placeholder={a('att.contact.search')} placeholderTextColor={t.colors.textFaint} style={{ flex: 1, color: t.colors.text, fontSize: t.font.md }} autoCorrect={false} />
            </Row>
          </View>
          {rows === null ? <ActivityIndicator color={FEATURE.chats} style={{ padding: 24 }} /> : (
            <FlatList
              data={filtered}
              keyExtractor={(r) => r.id}
              keyboardShouldPersistTaps="handled"
              style={{ maxHeight: 460 }}
              renderItem={({ item }) => (
                <Pressable onPress={() => onPick({ name: item.name, phones: item.phones, ...(item.emails.length ? { emails: item.emails } : {}) })} style={({ pressed }) => [{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: t.spacing.lg, paddingVertical: 10 }, pressed && { backgroundColor: t.colors.surfaceAlt }]}>
                  <View style={{ width: 42, height: 42, borderRadius: 21, backgroundColor: avatarColor(item.name), alignItems: 'center', justifyContent: 'center' }}>
                    <Txt color="#fff" weight="700">{contactInitial(item.name)}</Txt>
                  </View>
                  <View style={{ flex: 1 }}>
                    <Txt weight="600" numberOfLines={1}>{item.name}</Txt>
                    <Txt size="xs" muted numberOfLines={1}>{item.phones.join(' · ')}</Txt>
                  </View>
                  <Ionicons name="chevron-forward" size={18} color={t.colors.textFaint} />
                </Pressable>
              )}
              ListEmptyComponent={<View style={{ padding: 32, alignItems: 'center' }}><Txt faint>{a('att.contact.none')}</Txt></View>}
            />
          )}
        </>
      )}
    </SheetFrame>
  )
}

/** Is any of these numbers on ExiWave? Same hashed discovery the home search uses (search.ts). */
function useExiMatch(phones: string[]) {
  const myId = useAuthStore((s) => s.userId)
  const e164s = useMemo(() => phones.map((p) => toE164(p)).filter((p): p is string => !!p), [phones])
  return useQuery({
    queryKey: ['exi-lookup', e164s],
    enabled: e164s.length > 0,
    staleTime: 10 * 60_000,
    retry: 1,
    queryFn: async (): Promise<{ userId: string; phone: string } | null> => {
      const matches = await contactsApi.discover(e164s)
      const digests = await Promise.all(e164s.map(phoneDigest))
      for (let i = 0; i < e164s.length; i++) {
        const m = matches.find((x) => x.digest === digests[i])
        if (m && m.userId !== myId) return { userId: m.userId, phone: e164s[i] }
      }
      return null
    }
  })
}

// (TC-319: the old "save via the phone's own contact form" path is gone — Save opens ExiWave's own screen,
//  app/contact/save.tsx, which never leaves the app.)

export function ContactBlock({ msg, mine, onLongPress, onMessage }: { msg: ChatMessage; mine: boolean; onLongPress?: () => void; onMessage: (userId: string) => void }) {
  const t = useTheme()
  const tr = useT()
  const a = useAttachT()
  const card = msg.body.contact!
  const match = useExiMatch(card.phones)
  const fg = mine ? '#fff' : t.colors.text
  const sub = mine ? 'rgba(255,255,255,0.75)' : t.colors.textMuted
  const btnBg = mine ? 'rgba(255,255,255,0.18)' : t.colors.surfaceAlt
  const btnFg = mine ? '#fff' : FEATURE.chats

  function pickPhone(then: (phone: string) => void) {
    if (card.phones.length <= 1) { if (card.phones[0]) then(card.phones[0]); return }
    optionsAlert(a('att.contact.pickNumber'), undefined, [...card.phones.map((p) => ({ text: p, onPress: () => then(p) })), { text: tr('common.cancel'), style: 'cancel' as const }])
  }
  const call = () => pickPhone((p) => { void Linking.openURL(`tel:${p}`).catch(() => {}) })
  const invite = () => pickPhone(() => { void Share.share({ message: `${a('att.contact.inviteText')} ${APP_CONFIG.inviteUrl}` }).catch(() => {}) })

  const btn = { bg: btnBg, fg: btnFg, onLongPress }
  return (
    <View style={{ width: 250, gap: 10, marginBottom: msg.body.text ? 6 : 0 }}>
      <Row gap={12}>
        <View style={{ width: 48, height: 48, borderRadius: 24, backgroundColor: mine ? 'rgba(255,255,255,0.25)' : avatarColor(card.name), alignItems: 'center', justifyContent: 'center' }}>
          <Txt color="#fff" weight="800" size="lg">{contactInitial(card.name)}</Txt>
        </View>
        <View style={{ flex: 1 }}>
          <Txt weight="700" color={fg} numberOfLines={2}>{card.name}</Txt>
          {card.phones.map((p) => <Txt key={p} size="sm" color={sub}>{p}</Txt>)}
          {card.emails?.slice(0, 2).map((e) => <Txt key={e} size="xs" color={sub} numberOfLines={1}>{e}</Txt>)}
          <Row gap={4} style={{ marginTop: 3 }}>
            {match.isLoading
              ? <Txt size="xs" color={sub}>{a('att.contact.checking')}</Txt>
              : match.data
              ? <><Ionicons name="checkmark-circle" size={12} color={mine ? '#BBF7D0' : '#22C55E'} /><Txt size="xs" color={mine ? '#BBF7D0' : '#22C55E'} weight="600">{a('att.contact.onExiWave')}</Txt></>
              : match.isFetched ? <Txt size="xs" color={sub}>{a('att.contact.notOnExiWave')}</Txt> : null}
          </Row>
        </View>
      </Row>
      <Row gap={6}>
        {match.data
          ? <CardBtn {...btn} icon="chatbubble-ellipses" label={a('att.contact.message')} onPress={() => onMessage(match.data!.userId)} />
          : <CardBtn {...btn} icon="share-social" label={a('att.contact.invite')} onPress={invite} />}
        <CardBtn {...btn} icon="person-add" label={a('att.contact.save')} onPress={() => router.push({ pathname: '/contact/save', params: { name: card.name, phones: JSON.stringify(card.phones ?? []), emails: JSON.stringify(card.emails ?? []), ...(card.org ? { org: card.org } : {}) } } as never)} />
        <CardBtn {...btn} icon="call" label={a('att.contact.call')} onPress={call} />
      </Row>
    </View>
  )
}

function CardBtn({ icon, label, onPress, onLongPress, bg, fg }: { icon: keyof typeof Ionicons.glyphMap; label: string; onPress: () => void; onLongPress?: () => void; bg: string; fg: string }) {
  return (
    <Pressable onPress={onPress} onLongPress={onLongPress} delayLongPress={250} style={({ pressed }) => [{ flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5, paddingVertical: 8, borderRadius: 10, backgroundColor: bg }, pressed && { opacity: 0.7 }]}>
      <Ionicons name={icon} size={15} color={fg} />
      <Txt size="xs" weight="700" color={fg}>{label}</Txt>
    </Pressable>
  )
}

// ---------------------------------------------------------------- poll

export function PollComposer({ visible, onClose, onSend }: { visible: boolean; onClose: () => void; onSend: (poll: PollPayload) => Promise<void> | void }) {
  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      {visible && <PollComposerBody onClose={onClose} onSend={onSend} />}
    </Modal>
  )
}

/** Mounted only while open, so a new poll always starts from a blank draft. */
function PollComposerBody({ onClose, onSend }: { onClose: () => void; onSend: (poll: PollPayload) => Promise<void> | void }) {
  const t = useTheme()
  const tr = useT()
  const a = useAttachT()
  const [question, setQuestion] = useState('')
  const [options, setOptions] = useState<string[]>(['', ''])
  const [multi, setMulti] = useState(false)
  const [anonymous, setAnonymous] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [sending, setSending] = useState(false)

  const setOpt = (i: number, v: string) => setOptions((o) => o.map((x, idx) => (idx === i ? v : x)))
  const removeOpt = (i: number) => setOptions((o) => (o.length > 2 ? o.filter((_, idx) => idx !== i) : o))
  const addOpt = () => setOptions((o) => (o.length < POLL_MAX_OPTIONS ? [...o, ''] : o))
  const filledCount = options.filter((o) => o.trim()).length
  const canSend = question.trim().length > 0 && filledCount >= 2 && !sending

  async function send() {
    const r = validatePollDraft(question, options, multi, anonymous)
    if ('error' in r) { setError(r.error === 'question' ? a('att.poll.errQuestion') : r.error === 'duplicate' ? a('att.poll.errDuplicate') : a('att.poll.errOptions')); return }
    setError(null)
    setSending(true)
    try { await onSend(r.poll) } finally { setSending(false) }
  }

  const inputStyle = { backgroundColor: t.colors.surface, borderRadius: 12, borderWidth: 0.5, borderColor: t.colors.border, color: t.colors.text, paddingHorizontal: 14, height: 46, fontSize: t.font.md, flex: 1 } as const
  return (
      <Screen edges={['top', 'bottom']}>
        <Row style={{ paddingHorizontal: t.spacing.lg, paddingVertical: t.spacing.md }}>
          <IconButton name="close" onPress={onClose} />
          <Txt size="xl" weight="800" style={{ flex: 1 }}>{a('att.poll.title')}</Txt>
          <Pressable onPress={send} disabled={!canSend} style={{ paddingHorizontal: 16, paddingVertical: 9, borderRadius: 20, backgroundColor: FEATURE.chats, opacity: canSend ? 1 : 0.45, flexDirection: 'row', gap: 6, alignItems: 'center' }}>
            {sending ? <ActivityIndicator color="#fff" size="small" /> : <Ionicons name="send" size={15} color="#fff" />}
            <Txt color="#fff" weight="700">{tr('common.send')}</Txt>
          </Pressable>
        </Row>
        <ScrollView contentContainerStyle={{ paddingHorizontal: t.spacing.lg, paddingBottom: 40, gap: 18 }} keyboardShouldPersistTaps="handled">
          <View style={{ gap: 8 }}>
            <Txt size="sm" weight="700" muted>{a('att.poll.question')}</Txt>
            <TextInput value={question} onChangeText={setQuestion} placeholder={a('att.poll.questionPh')} placeholderTextColor={t.colors.textFaint} maxLength={POLL_QUESTION_MAX} multiline style={[inputStyle, { height: undefined, minHeight: 46, paddingVertical: 12, flex: undefined }]} />
          </View>
          <View style={{ gap: 8 }}>
            <Txt size="sm" weight="700" muted>{a('att.poll.options')}</Txt>
            {options.map((o, i) => (
              <Row key={i} gap={8}>
                <TextInput value={o} onChangeText={(v) => setOpt(i, v)} placeholder={`${a('att.poll.optionPh')} ${i + 1}`} placeholderTextColor={t.colors.textFaint} maxLength={POLL_OPTION_MAX} style={inputStyle} />
                <Pressable onPress={() => removeOpt(i)} disabled={options.length <= 2} hitSlop={8} style={{ opacity: options.length <= 2 ? 0.3 : 1 }}>
                  <Ionicons name="close-circle" size={24} color={t.colors.textFaint} />
                </Pressable>
              </Row>
            ))}
            {options.length < POLL_MAX_OPTIONS && (
              <Pressable onPress={addOpt} style={({ pressed }) => [{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 10 }, pressed && { opacity: 0.6 }]}>
                <Ionicons name="add-circle" size={22} color={FEATURE.chats} />
                <Txt weight="600" color={FEATURE.chats}>{a('att.poll.addOption')}</Txt>
                <Txt size="xs" faint>{options.length}/{POLL_MAX_OPTIONS}</Txt>
              </Pressable>
            )}
          </View>
          <View style={{ backgroundColor: t.colors.surface, borderRadius: 14, borderWidth: 0.5, borderColor: t.colors.border }}>
            <Row style={{ paddingHorizontal: 14, paddingVertical: 12 }}>
              <Txt weight="600" style={{ flex: 1 }}>{a('att.poll.multi')}</Txt>
              <Switch accessibilityLabel={a('att.poll.multi')} value={multi} onValueChange={setMulti} trackColor={{ true: FEATURE.chats }} />
            </Row>
            <View style={{ height: 0.5, backgroundColor: t.colors.border }} />
            <Row style={{ paddingHorizontal: 14, paddingVertical: 12 }}>
              <Txt weight="600" style={{ flex: 1 }}>{a('att.poll.anonymous')}</Txt>
              <Switch accessibilityLabel={a('att.poll.anonymous')} value={anonymous} onValueChange={setAnonymous} trackColor={{ true: FEATURE.chats }} />
            </Row>
          </View>
          {error && <Txt size="sm" color={t.colors.danger}>{error}</Txt>}
        </ScrollView>
      </Screen>
  )
}

export function PollBlock({ msg, mine, convKey, onLongPress }: { msg: ChatMessage; mine: boolean; convKey: string; onLongPress?: () => void }) {
  const t = useTheme()
  const a = useAttachT()
  const myId = useAuthStore((s) => s.userId)
  const vote = useMessageStore((s) => s.vote)
  const poll = msg.body.poll!
  const tally = useMemo(() => tallyPoll(poll), [poll])
  const myChoices = useMemo(() => uniqueChoices(myId ? poll.votes?.[myId] : [], poll.options.length, poll.multi), [poll, myId])
  const [votesOpen, setVotesOpen] = useState(false)
  const fg = mine ? '#fff' : t.colors.text
  const sub = mine ? 'rgba(255,255,255,0.75)' : t.colors.textMuted
  const track = mine ? 'rgba(255,255,255,0.22)' : t.colors.surfaceAlt
  const fill = mine ? 'rgba(255,255,255,0.85)' : FEATURE.chats
  const canVote = !msg.deleted && msg.state !== 'failed'

  const onTap = (i: number) => { if (canVote) void vote(convKey, msg.id, nextChoices(myChoices, i, poll.multi)).catch(() => Alert.alert(tNow('chat.notSent'), tNow('common.tryAgainLater'))) }

  return (
    <View style={{ width: 260, gap: 8, marginBottom: msg.body.text ? 6 : 0 }}>
      <Row gap={6} style={{ alignItems: 'flex-start' }}>
        <Ionicons name="bar-chart" size={16} color={mine ? '#fff' : '#F97316'} style={{ marginTop: 2 }} />
        <Txt weight="700" color={fg} style={{ flex: 1 }}>{poll.question}</Txt>
      </Row>
      <Txt size="xs" color={sub}>{poll.multi ? a('att.poll.selectMulti') : a('att.poll.selectOne')}{poll.anonymous ? ` · ${a('att.poll.anonymousHint')}` : ''}</Txt>
      {poll.options.map((opt, i) => {
        const count = tally.counts[i]
        const pct = tally.totalVoters ? Math.round((count / tally.totalVoters) * 100) : 0
        const chosen = myChoices.includes(i)
        return (
          <Pressable key={i} onPress={() => onTap(i)} onLongPress={onLongPress} delayLongPress={250} disabled={!canVote} style={({ pressed }) => [{ gap: 4 }, pressed && { opacity: 0.7 }]}>
            <Row gap={8}>
              <Ionicons name={poll.multi ? (chosen ? 'checkbox' : 'square-outline') : (chosen ? 'radio-button-on' : 'radio-button-off')} size={18} color={chosen ? fill : sub} />
              <Txt size="sm" color={fg} style={{ flex: 1 }} numberOfLines={3}>{opt}</Txt>
              {!poll.anonymous && tally.voters[i].length > 0 && (
                <Row gap={-6}>
                  {tally.voters[i].slice(0, 3).map((uid) => <VoterDot key={uid} userId={uid} />)}
                </Row>
              )}
              <Txt size="xs" color={sub} weight="700">{count}</Txt>
            </Row>
            <View style={{ height: 5, borderRadius: 3, backgroundColor: track, overflow: 'hidden', marginLeft: 26 }}>
              <View style={{ width: `${Math.max(pct > 0 ? 3 : 0, pct)}%`, height: '100%', backgroundColor: fill }} />
            </View>
          </Pressable>
        )
      })}
      <Row style={{ justifyContent: 'space-between', marginTop: 2 }}>
        <Txt size="xs" color={sub}>{tally.totalVoters} {tally.totalVoters === 1 ? a('att.poll.vote') : a('att.poll.votes')}{myChoices.length ? ` · ${a('att.poll.youVoted')}` : ''}</Txt>
        {!poll.anonymous && (
          <Pressable onPress={() => setVotesOpen(true)} hitSlop={8}><Txt size="xs" weight="700" color={mine ? '#fff' : FEATURE.chats}>{a('att.poll.viewVotes')}</Txt></Pressable>
        )}
      </Row>
      {!poll.anonymous && <VotesSheet visible={votesOpen} onClose={() => setVotesOpen(false)} poll={poll} />}
    </View>
  )
}

function VoterDot({ userId }: { userId: string }) {
  const name = useDisplayName(userId)
  const t = useTheme()
  return <View style={{ borderWidth: 1.5, borderColor: t.colors.bg, borderRadius: 10 }}><PeerAvatar id={userId} name={name} size={17} /></View>
}

function VoterRow({ userId }: { userId: string }) {
  const tr = useT()
  const myId = useAuthStore((s) => s.userId)
  const name = useDisplayName(userId)
  const label = userId === myId ? tr('common.you') : name
  return (
    <Row gap={10} style={{ paddingVertical: 6 }}>
      <PeerAvatar id={userId} name={name} size={32} />
      <Txt style={{ flex: 1 }} numberOfLines={1}>{label}</Txt>
    </Row>
  )
}

function VotesSheet({ visible, onClose, poll }: { visible: boolean; onClose: () => void; poll: PollPayload }) {
  const t = useTheme()
  const a = useAttachT()
  const tally = useMemo(() => tallyPoll(poll), [poll])
  return (
    <SheetFrame visible={visible} onClose={onClose} title={a('att.poll.viewVotes')} tall>
      <ScrollView contentContainerStyle={{ paddingHorizontal: t.spacing.lg, paddingBottom: 12, gap: 14 }}>
        <Txt weight="700">{poll.question}</Txt>
        {poll.options.map((opt, i) => (
          <View key={i} style={{ backgroundColor: t.colors.surface, borderRadius: 12, borderWidth: 0.5, borderColor: t.colors.border, paddingHorizontal: 12, paddingVertical: 8 }}>
            <Row style={{ marginBottom: 4 }}>
              <Txt weight="600" style={{ flex: 1 }}>{opt}</Txt>
              <Txt size="sm" muted>{tally.counts[i]} {tally.counts[i] === 1 ? a('att.poll.vote') : a('att.poll.votes')}</Txt>
            </Row>
            {tally.voters[i].length === 0
              ? <Txt size="sm" faint>{a('att.poll.noVotes')}</Txt>
              : tally.voters[i].map((uid) => <VoterRow key={uid} userId={uid} />)}
          </View>
        ))}
        <Txt size="xs" faint style={{ textAlign: 'center' }}>{a('att.poll.total')}: {tally.totalVoters}</Txt>
      </ScrollView>
    </SheetFrame>
  )
}

// ---------------------------------------------------------------- dispatcher

/** Renders the right block for a rich-kind message, or null for ordinary messages. */
export function RichBlock({ msg, mine, convKey, onLongPress, onMessageUser }: { msg: ChatMessage; mine: boolean; convKey: string; onLongPress?: () => void; onMessageUser: (userId: string) => void }) {
  const kind = msg.body.kind
  if (kind === 'location' && msg.body.location) return <LocationBlock msg={msg} mine={mine} onLongPress={onLongPress} />
  if (kind === 'contact' && msg.body.contact) return <ContactBlock msg={msg} mine={mine} onLongPress={onLongPress} onMessage={onMessageUser} />
  if (kind === 'poll' && msg.body.poll) return <PollBlock msg={msg} mine={mine} convKey={convKey} onLongPress={onLongPress} />
  return null
}

/** Re-renders the live/ended state each minute so a share flips to "ended" on time. */
function useLiveClock(loc: LocationPayload): 'live' | 'ended' | null {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!loc.live) return
    const h = setInterval(() => setNow(Date.now()), 30_000)
    return () => clearInterval(h)
  }, [loc.live])
  return liveState(loc, now)
}
