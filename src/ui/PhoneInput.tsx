import { useEffect, useMemo, useState } from 'react'
import { View, TextInput, Pressable, Modal, FlatList, type TextInputProps } from 'react-native'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { Ionicons } from '@expo/vector-icons'
import { Txt, Row } from './components'
import { useTheme } from './theme'
import { COUNTRIES, countryByIso, detectCountry, flagOf, composeE164, plausible, type Country } from '../shared/countries'
import { useT } from '../core/i18n'

const LAST_KEY = 'exiwave.phone.country'

/**
 * Phone number input with a country picker (flag · name · +code), WhatsApp-style. Detects the
 * phone's region the first time, remembers the last choice, and emits the full E.164 number.
 */
export function PhoneInput({ value, onChange, autoFocus, onSubmitEditing, label }: {
  value: string; onChange: (national: string, e164: string, ok: boolean) => void; autoFocus?: boolean; onSubmitEditing?: () => void; label?: string
}) {
  const t = useTheme()
  const tr = useT()
  const [country, setCountry] = useState<Country>(() => detectCountry())
  const [open, setOpen] = useState(false)
  const [q, setQ] = useState('')

  useEffect(() => {
    // 8 Dec (owner): "if i uninstall and install +91 by default is changing to +1" - on a fresh
    // install (first cold start), the synchronous detectCountry() call above can run before the
    // device's real region has settled, so it falls through to a generic locale default instead of
    // the device's actual region. By the time this effect runs (after the first commit), that's
    // resolved, so re-detect here too and use it whenever there's no remembered pick to prefer.
    const redetected = detectCountry()
    AsyncStorage.getItem(LAST_KEY).then((iso) => {
      const stored = countryByIso(iso)
      if (stored) { setCountry(stored); return }
      setCountry((cur) => (redetected.iso !== cur.iso ? redetected : cur))
    }).catch(() => {})
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const emit = (national: string, c: Country) => {
    const e164 = composeE164(c, national)
    onChange(national, e164, !!e164 && plausible(c, e164))
  }
  const pick = (c: Country) => { setCountry(c); setOpen(false); setQ(''); AsyncStorage.setItem(LAST_KEY, c.iso).catch(() => {}); emit(value, c) }

  const list = useMemo(() => {
    const s = q.trim().toLowerCase().replace(/^\+/, '')
    const all = [...COUNTRIES].sort((a, b) => a.name.localeCompare(b.name))
    if (!s) return all
    return all.filter((c) => c.name.toLowerCase().includes(s) || c.dial.startsWith(s) || c.iso.toLowerCase() === s)
  }, [q])

  const inputStyle: TextInputProps['style'] = { flex: 1, color: t.colors.text, fontSize: t.font.lg, paddingVertical: 0 }

  return (
    <View style={{ gap: 6 }}>
      {label && <Txt size="sm" muted weight="600">{label}</Txt>}
      <Row gap={8}>
        <Pressable onPress={() => setOpen(true)} style={{ height: 50, paddingHorizontal: 12, borderRadius: t.radius.md, backgroundColor: t.colors.surface, borderWidth: 0.5, borderColor: t.colors.border, flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <Txt size="lg">{flagOf(country.iso)}</Txt>
          <Txt weight="700">+{country.dial}</Txt>
          <Ionicons name="chevron-down" size={14} color={t.colors.textMuted} />
        </Pressable>
        <View style={{ flex: 1, height: 50, paddingHorizontal: 14, borderRadius: t.radius.md, backgroundColor: t.colors.surface, borderWidth: 0.5, borderColor: t.colors.border, justifyContent: 'center' }}>
          <TextInput value={value} onChangeText={(v) => emit(v, country)} placeholder={tr('phone.placeholder')} placeholderTextColor={t.colors.textFaint}
            keyboardType="phone-pad" autoFocus={autoFocus} onSubmitEditing={onSubmitEditing} style={inputStyle} textContentType="telephoneNumber" autoComplete="tel" />
        </View>
      </Row>
      <Txt size="xs" faint>{country.name} · {tr('phone.hintNational')}</Txt>

      <Modal visible={open} animationType="slide" onRequestClose={() => setOpen(false)}>
        <View style={{ flex: 1, backgroundColor: t.colors.bg, paddingTop: 48 }}>
          <Row style={{ paddingHorizontal: t.spacing.lg, paddingBottom: 10, gap: 10 }}>
            <Pressable onPress={() => setOpen(false)} hitSlop={10}><Ionicons name="close" size={24} color={t.colors.text} /></Pressable>
            <Txt size="xl" weight="800" style={{ flex: 1 }}>{tr('phone.pickCountry')}</Txt>
          </Row>
          <View style={{ marginHorizontal: t.spacing.lg, marginBottom: 8, height: 44, borderRadius: 14, backgroundColor: t.colors.surface, borderWidth: 0.5, borderColor: t.colors.border, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, gap: 8 }}>
            <Ionicons name="search" size={18} color={t.colors.textFaint} />
            <TextInput value={q} onChangeText={setQ} placeholder={tr('phone.searchCountry')} placeholderTextColor={t.colors.textFaint} style={{ flex: 1, color: t.colors.text, fontSize: t.font.md }} autoFocus />
          </View>
          <FlatList
            data={list}
            keyExtractor={(c) => c.iso}
            keyboardShouldPersistTaps="handled"
            renderItem={({ item }) => (
              <Pressable onPress={() => pick(item)} style={({ pressed }) => [{ flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: t.spacing.lg, paddingVertical: 12 }, pressed && { backgroundColor: t.colors.surfaceAlt }]}>
                <Txt size="xl">{flagOf(item.iso)}</Txt>
                <Txt weight={item.iso === country.iso ? '700' : '500'} style={{ flex: 1 }}>{item.name}</Txt>
                <Txt muted>+{item.dial}</Txt>
                {item.iso === country.iso && <Ionicons name="checkmark" size={18} color={t.colors.primary} />}
              </Pressable>
            )}
          />
        </View>
      </Modal>
    </View>
  )
}
