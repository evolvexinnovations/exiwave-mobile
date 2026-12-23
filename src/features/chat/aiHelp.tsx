import { useState } from 'react'
import { Modal, Pressable, View, ScrollView, ActivityIndicator } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import * as Clipboard from 'expo-clipboard'
import { Txt, Row, Chip, Button } from '../../ui/components'
import { useTheme } from '../../ui/theme'
import { useParT } from '../../core/i18n/extra/parity'
import { useAppPrefs } from '../../core/prefs/appPrefs'
import { assistantTextApi, type RewriteStyle } from '../../modules/round6'
import { errorMessage } from '../../shared/errors'

const TARGETS: { code: string; label: string }[] = [
  { code: 'en', label: 'English' }, { code: 'hi', label: 'हिन्दी' }, { code: 'te', label: 'తెలుగు' }, { code: 'ta', label: 'தமிழ்' },
  { code: 'kn', label: 'ಕನ್ನಡ' }, { code: 'ml', label: 'മലയാളം' }, { code: 'mr', label: 'मराठी' }, { code: 'bn', label: 'বাংলা' },
  { code: 'es', label: 'Español' }, { code: 'fr', label: 'Français' }, { code: 'ar', label: 'العربية' }
]

function Sheet({ children, onClose }: { children: React.ReactNode; onClose: () => void }) {
  const t = useTheme()
  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <Pressable onPress={onClose} style={{ flex: 1, backgroundColor: t.colors.overlay, justifyContent: 'flex-end' }}>
        <Pressable onPress={() => {}} style={{ maxHeight: '80%', backgroundColor: t.colors.surface, borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 18, paddingBottom: 30, gap: 12 }}>
          {children}
        </Pressable>
      </Pressable>
    </Modal>
  )
}

/** "Translate" on a received message: pick a language, see the translation under the original. */
export function TranslateSheet({ text, onClose }: { text: string; onClose: () => void }) {
  const t = useTheme()
  const par = useParT()
  const appLang = useAppPrefs((s) => s.language)
  const [target, setTarget] = useState<string | null>(null)
  const [out, setOut] = useState<string | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  async function run(code: string) {
    setTarget(code); setBusy(true); setErr(null); setOut(null)
    try { setOut((await assistantTextApi.translate(text, code)).text) } catch (e) { console.warn('[ai] translate failed', errorMessage(e)); setErr(par('par.ai.translateUnavailable')) } finally { setBusy(false) }
  }
  const order = [appLang, ...TARGETS.map((x) => x.code).filter((c) => c !== appLang)]
  return (
    <Sheet onClose={onClose}>
      <Row><Ionicons name="language" size={22} color={t.colors.primary} /><Txt weight="800" size="lg" style={{ flex: 1 }}>{par('par.ai.translate')}</Txt></Row>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }} style={{ flexGrow: 0 }}>
        {order.map((c) => <Chip key={c} label={TARGETS.find((x) => x.code === c)?.label ?? c} active={target === c} onPress={() => void run(c)} />)}
      </ScrollView>
      <ScrollView style={{ maxHeight: 360 }} contentContainerStyle={{ gap: 10 }}>
        <View style={{ padding: 12, borderRadius: 14, backgroundColor: t.colors.surfaceAlt }}><Txt muted size="sm">{text}</Txt></View>
        {busy && <ActivityIndicator color={t.colors.primary} />}
        {!!out && (
          <View style={{ padding: 12, borderRadius: 14, backgroundColor: t.colors.accentSoft, gap: 8 }}>
            <Txt selectable>{out}</Txt>
            <Pressable onPress={() => void Clipboard.setStringAsync(out)} accessibilityRole="button"><Txt size="sm" weight="700" color={t.colors.primary}>{par('par.copy')}</Txt></Pressable>
          </View>
        )}
        {!!err && <Txt size="sm" color={t.colors.danger}>{err}</Txt>}
        {!target && <Txt size="xs" faint>{par('par.ai.privacy')}</Txt>}
      </ScrollView>
    </Sheet>
  )
}

/** Composer "Writing help": rewrite the draft (polish / friendly / formal / shorter / fix spelling). */
export function WritingHelpSheet({ text, onUse, onClose }: { text: string; onUse: (v: string) => void; onClose: () => void }) {
  const t = useTheme()
  const par = useParT()
  const [style, setStyle] = useState<RewriteStyle | null>(null)
  const [out, setOut] = useState<string | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const styles: { key: RewriteStyle; label: string }[] = [
    { key: 'polish', label: par('par.ai.polish') }, { key: 'friendly', label: par('par.ai.friendly') }, { key: 'formal', label: par('par.ai.formal') },
    { key: 'shorter', label: par('par.ai.shorter') }, { key: 'fix', label: par('par.ai.fix') }
  ]
  async function run(s: RewriteStyle) {
    setStyle(s); setBusy(true); setErr(null); setOut(null)
    try { setOut((await assistantTextApi.rewrite(text, s)).text) } catch (e) { console.warn('[ai] rewrite failed', errorMessage(e)); setErr(par('par.ai.writeUnavailable')) } finally { setBusy(false) }
  }
  return (
    <Sheet onClose={onClose}>
      <Row><Ionicons name="sparkles" size={22} color={t.colors.primary} /><Txt weight="800" size="lg" style={{ flex: 1 }}>{par('par.ai.write')}</Txt></Row>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {styles.map((s) => <Chip key={s.key} label={s.label} active={style === s.key} onPress={() => void run(s.key)} />)}
      </View>
      <ScrollView style={{ maxHeight: 320 }} contentContainerStyle={{ gap: 10 }}>
        {busy && <ActivityIndicator color={t.colors.primary} />}
        {!!out && <View style={{ padding: 12, borderRadius: 14, backgroundColor: t.colors.accentSoft }}><Txt selectable>{out}</Txt></View>}
        {!!err && <Txt size="sm" color={t.colors.danger}>{err}</Txt>}
        {!style && <Txt size="xs" faint>{par('par.ai.privacy')}</Txt>}
      </ScrollView>
      {!!out && <Button title={par('par.ai.use')} variant="gradient" icon="checkmark" onPress={() => { onUse(out); onClose() }} />}
    </Sheet>
  )
}
