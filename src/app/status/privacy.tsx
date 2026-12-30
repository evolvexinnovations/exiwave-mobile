import { useState } from 'react'
import { View, ScrollView, Pressable, Switch, Alert } from 'react-native'
import { statusApi } from '../../modules/status'
import { errorMessage } from '../../shared/errors'
import { useRouter } from 'expo-router'
import { Ionicons } from '@expo/vector-icons'
import { Screen, Txt, Row, Card, Header } from '../../ui/components'
import { useTheme } from '../../ui/theme'
import { useStatusPrivacy, type StatusAudience } from '../../features/status/statusPrivacy'
import { ContactMultiPicker } from '../../features/games/ContactMultiPicker'
import { useW8T, type W8Key } from '../../core/i18n/extra/wave8'
import { useRStatusT } from '../../core/i18n/extra/r1116Status'

const OPTIONS: { mode: StatusAudience; label: W8Key; hint: W8Key }[] = [
  { mode: 'CONTACTS', label: 'w8.privacy.contacts', hint: 'w8.privacy.contactsHint' },
  { mode: 'CONTACTS_EXCEPT', label: 'w8.privacy.except', hint: 'w8.privacy.exceptHint' },
  { mode: 'SELECTED', label: 'w8.privacy.only', hint: 'w8.privacy.onlyHint' }
]

/** WhatsApp-style status privacy: My contacts / My contacts except… / Only share with…. Saved on this device, sent with every new status. */
export default function StatusPrivacyScreen() {
  const router = useRouter()
  return <StatusPrivacyPanel onBack={() => router.back()} />
}

/** The same screen, usable inside the status composer (which is a modal) without leaving the draft. */
export function StatusPrivacyPanel({ onBack }: { onBack: () => void }) {
  const t = useTheme()
  const w = useW8T()
  const rs = useRStatusT()
  const { mode, except, only, setMode, setExcept, setOnly, allowShare, setAllowShare } = useStatusPrivacy()
  const [picking, setPicking] = useState<null | 'CONTACTS_EXCEPT' | 'SELECTED'>(null)
  // TC-253: "Allow sharing" also applies to my statuses that are live now (server-side): off stops new
  // reshares and hides existing ones. If the server can't be told, the switch goes back.
  const toggleShare = (v: boolean) => {
    setAllowShare(v)
    statusApi.setAllowShare(v).catch((e) => { setAllowShare(!v); Alert.alert(rs('rstatus.allowShare'), errorMessage(e)) })
  }

  const choose = (m: StatusAudience) => {
    setMode(m)
    // Picking "except"/"only" opens the contact list straight away, like WhatsApp.
    if (m === 'CONTACTS_EXCEPT' || m === 'SELECTED') setPicking(m)
  }

  return (
    <Screen>
      <Header title={w('w8.privacy.title')} onBack={onBack} />
      <ScrollView contentContainerStyle={{ padding: t.spacing.lg, gap: t.spacing.md }}>
        <Txt weight="700" muted size="sm">{w('w8.privacy.who')}</Txt>
        <Card style={{ padding: 0 }}>
          {OPTIONS.map((o, i) => {
            const sel = mode === o.mode
            const count = o.mode === 'CONTACTS_EXCEPT' ? except.length : o.mode === 'SELECTED' ? only.length : 0
            return (
              <Pressable key={o.mode} onPress={() => choose(o.mode)} accessibilityRole="radio" accessibilityState={{ checked: sel }}
                style={{ paddingHorizontal: t.spacing.lg, paddingVertical: 14, borderTopWidth: i === 0 ? 0 : 0.5, borderColor: t.colors.border }}>
                <Row>
                  <Ionicons name={sel ? 'radio-button-on' : 'radio-button-off'} size={22} color={sel ? t.colors.primary : t.colors.textFaint} />
                  <View style={{ flex: 1 }}>
                    <Txt weight="700">{w(o.label)}</Txt>
                    <Txt size="xs" muted>
                      {o.mode !== 'CONTACTS' && sel
                        ? `${count} ${o.mode === 'CONTACTS_EXCEPT' ? w('w8.privacy.excluded') : w('w8.privacy.selected')}`
                        : w(o.hint)}
                    </Txt>
                  </View>
                  {o.mode !== 'CONTACTS' && sel && (
                    <Pressable onPress={() => setPicking(o.mode as 'CONTACTS_EXCEPT' | 'SELECTED')} hitSlop={10} accessibilityRole="button" accessibilityLabel={w(o.label)}>
                      <Ionicons name="create-outline" size={20} color={t.colors.primary} />
                    </Pressable>
                  )}
                </Row>
              </Pressable>
            )
          })}
        </Card>
        <Row gap={6} style={{ alignItems: 'flex-start' }}>
          <Ionicons name="information-circle-outline" size={16} color={t.colors.textFaint} />
          <Txt size="xs" faint style={{ flex: 1 }}>{w('w8.privacy.note')}</Txt>
        </Row>
        {/* Allow sharing (WhatsApp): off = viewers get no Share / Save for the statuses posted from now on. */}
        <Txt weight="700" muted size="sm" style={{ marginTop: t.spacing.sm }}>{rs('rstatus.sharing')}</Txt>
        <Card style={{ padding: 0 }}>
          <Pressable onPress={() => toggleShare(!allowShare)} accessibilityRole="switch" accessibilityState={{ checked: allowShare }} accessibilityLabel={rs('rstatus.allowShare')}
            style={{ paddingHorizontal: t.spacing.lg, paddingVertical: 14 }}>
            <Row>
              <Ionicons name="share-social-outline" size={22} color={t.colors.primary} />
              <View style={{ flex: 1 }}>
                <Txt weight="700">{rs('rstatus.allowShare')}</Txt>
                <Txt size="xs" muted>{rs('rstatus.allowShareHint')}</Txt>
              </View>
              <Switch value={allowShare} onValueChange={toggleShare} accessibilityLabel={rs('rstatus.allowShare')} />
            </Row>
          </Pressable>
        </Card>
      </ScrollView>
      <ContactMultiPicker
        visible={picking !== null}
        onClose={() => setPicking(null)}
        title={picking === 'SELECTED' ? w('w8.privacy.pickOnly') : w('w8.privacy.pickExcept')}
        initial={picking === 'SELECTED' ? only : except}
        max={500}
        allowEmpty
        hideInvite
        doneLabel={w('w8.privacy.save')}
        onDone={(ids) => {
          if (picking === 'SELECTED') setOnly(ids)
          else setExcept(ids)
          setPicking(null)
        }}
      />
    </Screen>
  )
}
