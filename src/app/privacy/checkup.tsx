import { useState } from 'react'
import { View, ScrollView, Pressable } from 'react-native'
import { useRouter } from 'expo-router'
import { Ionicons } from '@expo/vector-icons'
import { LinearGradient } from 'expo-linear-gradient'
import { Screen, Txt, Row, Card, Header, Divider } from '../../ui/components'
import { useTheme, BRAND } from '../../ui/theme'
import { useR8T, type R8Key } from '../../core/i18n/extra/round8more'
import { useParT } from '../../core/i18n/extra/parity'
import { useR8Prefs } from '../../features/security/r8Prefs'
import { useMe } from '../../hooks/useMe'
import { CHECKUP_CARDS, type CheckupLink } from '../../features/privacy/checkupModel'

const LOCK_LABEL: Record<string, R8Key> = { off: 'r8.al.off', immediately: 'r8.al.immediately', '1m': 'r8.al.1m', '30m': 'r8.al.30m' }

/** Settings → Privacy → Privacy checkup: four guided cards with one-tap links to the right screens. */
export default function PrivacyCheckup() {
  const t = useTheme()
  const r8 = useR8T()
  const par = useParT()
  const router = useRouter()
  const me = useMe()
  const silence = useR8Prefs((s) => s.silenceUnknown)
  const appLock = useR8Prefs((s) => s.appLock)
  const [step, setStep] = useState(0)
  const card = CHECKUP_CARDS[step]
  const last = step === CHECKUP_CARDS.length - 1

  const valueOf = (l: CheckupLink): string | undefined => {
    switch (l.value) {
      case 'silence': return r8(silence ? 'r8.cl.isSet' : 'r8.cl.notSet')
      case 'appLock': return r8(LOCK_LABEL[appLock] ?? 'r8.al.off')
      case 'twoStep': return par(me.data?.twoStepEnabled ? 'par.2sv.on' : 'par.2sv.off')
      case 'addMe': return par(`par.vis.${me.data?.groupAddVisibility ?? 'EVERYONE'}` as const)
      case 'about': return par(`par.vis.${me.data?.aboutVisibility ?? 'EVERYONE'}` as const)
      default: return undefined
    }
  }

  return (
    <Screen>
      <Header title={r8('r8.pc.title')} onBack={() => router.back()} />
      <ScrollView contentContainerStyle={{ padding: t.spacing.lg, gap: t.spacing.md }}>
        <Txt muted size="sm">{r8('r8.pc.intro')}</Txt>
        {/* Step dots: tap any card to jump to it. */}
        <Row gap={8} style={{ justifyContent: 'center' }}>
          {CHECKUP_CARDS.map((c, i) => (
            <Pressable key={c.key} onPress={() => setStep(i)} accessibilityRole="tab" accessibilityState={{ selected: i === step }} accessibilityLabel={r8(c.title)} hitSlop={6}
              style={{ width: i === step ? 26 : 10, height: 10, borderRadius: 5, backgroundColor: i === step ? t.colors.primary : t.colors.border }} />
          ))}
        </Row>

        <Card style={{ padding: 0, overflow: 'hidden' }}>
          <LinearGradient colors={BRAND.gradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ padding: t.spacing.lg, flexDirection: 'row', gap: 14, alignItems: 'center' }}>
            <View style={{ width: 46, height: 46, borderRadius: 23, backgroundColor: 'rgba(255,255,255,0.25)', alignItems: 'center', justifyContent: 'center' }}>
              <Ionicons name={card.icon as keyof typeof Ionicons.glyphMap} size={24} color="#fff" />
            </View>
            <View style={{ flex: 1 }}>
              <Txt size="xs" weight="700" color="rgba(255,255,255,0.85)">{r8('r8.pc.step', { i: step + 1, n: CHECKUP_CARDS.length })}</Txt>
              <Txt weight="800" color="#fff" size="lg">{r8(card.title)}</Txt>
              <Txt color="rgba(255,255,255,0.9)" size="sm">{r8(card.hint)}</Txt>
            </View>
          </LinearGradient>
          {card.links.map((l) => {
            const v = valueOf(l)
            return (
              <View key={l.route}>
                <Divider />
                <Pressable onPress={() => router.push(l.route as never)} accessibilityRole="button" style={({ pressed }) => [{ padding: t.spacing.md }, pressed && { backgroundColor: t.colors.surfaceAlt }]}>
                  <Row>
                    <Ionicons name={l.icon as keyof typeof Ionicons.glyphMap} size={20} color={t.colors.textMuted} />
                    <Txt weight="600" style={{ flex: 1 }}>{r8(l.label)}</Txt>
                    {!!v && <Txt size="sm" muted>{v}</Txt>}
                    <Ionicons name="chevron-forward" size={18} color={t.colors.textFaint} />
                  </Row>
                </Pressable>
              </View>
            )
          })}
          {card.note && (
            <View>
              <Divider />
              <View style={{ padding: t.spacing.md, gap: 4 }}>
                <Row><Ionicons name="shield-half-outline" size={20} color={t.colors.textMuted} /><Txt weight="600" style={{ flex: 1 }}>{r8(card.note.title)}</Txt></Row>
                <Txt size="sm" muted style={{ marginLeft: 32 }}>{r8(card.note.body)}</Txt>
              </View>
            </View>
          )}
        </Card>

        <Row gap={12}>
          {step > 0 && (
            <Pressable onPress={() => setStep(step - 1)} accessibilityRole="button" accessibilityLabel={r8(CHECKUP_CARDS[step - 1].title)} style={({ pressed }) => [{ flex: 1, height: 48, borderRadius: 24, borderWidth: 1, borderColor: t.colors.border, alignItems: 'center', justifyContent: 'center' }, pressed && { opacity: 0.7 }]}>
              <Ionicons name="chevron-back" size={20} color={t.colors.text} />
            </Pressable>
          )}
          <Pressable onPress={() => (last ? router.back() : setStep(step + 1))} accessibilityRole="button" accessibilityLabel={last ? r8('r8.sm.done') : r8(CHECKUP_CARDS[step + 1].title)} style={({ pressed }) => [{ flex: 3, height: 48, borderRadius: 24, backgroundColor: t.colors.primary, alignItems: 'center', justifyContent: 'center' }, pressed && { opacity: 0.8 }]}>
            {last ? <Txt weight="800" color="#fff">{r8('r8.sm.done')}</Txt> : <Ionicons name="chevron-forward" size={20} color="#fff" />}
          </Pressable>
        </Row>
      </ScrollView>
    </Screen>
  )
}
