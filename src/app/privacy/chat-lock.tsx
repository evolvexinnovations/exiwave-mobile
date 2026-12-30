import { useState } from 'react'
import { View, ScrollView, Pressable, Alert, Modal, TextInput, KeyboardAvoidingView, Platform } from 'react-native'
import { useRouter } from 'expo-router'
import { Ionicons } from '@expo/vector-icons'
import { Screen, Txt, Row, Card, Header, Divider, Button } from '../../ui/components'
import { useTheme } from '../../ui/theme'
import { useR8T } from '../../core/i18n/extra/round8more'
import { useR8Prefs } from '../../features/security/r8Prefs'
import { setSecretCode, removeSecretCode, useUnlockPrompt } from '../../features/security/secretCode'
import { validateSecretCode } from '../../features/security/secretCodeModel'
import { promptOnce } from '../../core/chatLock'
import { useChatPrefs } from '../../features/chat/chatPrefs'

/** Settings → Privacy → Chat lock: the optional secret code that hides "Locked chats". */
export default function ChatLockSettings() {
  const t = useTheme()
  const r8 = useR8T()
  const router = useRouter()
  const hasSecret = useR8Prefs((s) => s.hasSecret)
  const lockedCount = useChatPrefs((s) => s.locked.length)
  const [editing, setEditing] = useState(false)

  // Changing or removing the code needs the current code or the phone's biometrics / screen lock (the "forgot it" path).
  async function confirmIdentity(): Promise<boolean> {
    if (useUnlockPrompt.getState().hostMounted) return useUnlockPrompt.getState().ask(r8('r8.cl.title'))
    return promptOnce('', false, r8('r8.cl.title'))
  }

  async function edit() { if (!hasSecret || (await confirmIdentity())) setEditing(true) }
  function remove() {
    Alert.alert(r8('r8.cl.remove'), r8('r8.cl.removeQ'), [
      { text: r8('r8.cl.cancel'), style: 'cancel' },
      { text: r8('r8.cl.remove'), style: 'destructive', onPress: async () => { if (await confirmIdentity()) { await removeSecretCode(); Alert.alert(r8('r8.cl.removed')) } } }
    ])
  }

  return (
    <Screen>
      <Header title={r8('r8.cl.title')} onBack={() => router.back()} />
      <ScrollView contentContainerStyle={{ padding: t.spacing.lg, gap: t.spacing.md }}>
        <Card>
          <Row style={{ alignItems: 'flex-start' }}>
            <Ionicons name="lock-closed" size={22} color={t.colors.primary} />
            <View style={{ flex: 1, gap: 4 }}>
              <Txt weight="700">{r8('r8.cl.lockedChats')} · {lockedCount}</Txt>
              <Txt size="sm" muted>{r8('r8.cl.lockedHint')}</Txt>
              <Txt size="sm" muted>{r8('r8.cl.howTo')}</Txt>
            </View>
          </Row>
        </Card>

        <Txt weight="700" muted size="sm">{r8('r8.cl.secret')}</Txt>
        <Card style={{ padding: 0, overflow: 'hidden' }}>
          <View style={{ padding: t.spacing.md, gap: 6 }}>
            <Row>
              <Ionicons name="key-outline" size={20} color={t.colors.textMuted} />
              <Txt weight="600" style={{ flex: 1 }}>{r8('r8.cl.secret')}</Txt>
              <Txt size="sm" muted>{r8(hasSecret ? 'r8.cl.isSet' : 'r8.cl.notSet')}</Txt>
            </Row>
            <Txt size="xs" muted style={{ marginLeft: 32 }}>{r8('r8.cl.secretHint')}</Txt>
          </View>
          <Divider />
          <Pressable onPress={() => { void edit() }} accessibilityRole="button" style={({ pressed }) => [{ padding: t.spacing.md }, pressed && { backgroundColor: t.colors.surfaceAlt }]}>
            <Row><Ionicons name="create-outline" size={20} color={t.colors.primary} /><Txt weight="600" color={t.colors.primary} style={{ flex: 1 }}>{r8(hasSecret ? 'r8.cl.change' : 'r8.cl.set')}</Txt></Row>
          </Pressable>
          {hasSecret && <><Divider />
            <Pressable onPress={remove} accessibilityRole="button" style={({ pressed }) => [{ padding: t.spacing.md }, pressed && { backgroundColor: t.colors.surfaceAlt }]}>
              <Row><Ionicons name="trash-outline" size={20} color={t.colors.danger} /><Txt weight="600" color={t.colors.danger} style={{ flex: 1 }}>{r8('r8.cl.remove')}</Txt></Row>
            </Pressable></>}
        </Card>
        {hasSecret && <Txt size="xs" muted>{r8('r8.cl.forgot')}</Txt>}
      </ScrollView>
      {editing && <SecretCodeEditor onClose={() => setEditing(false)} />}
    </Screen>
  )
}

/** Enter the code twice. Only its salted hash is stored. */
function SecretCodeEditor({ onClose }: { onClose: () => void }) {
  const t = useTheme()
  const r8 = useR8T()
  const [first, setFirst] = useState<string | null>(null)
  const [value, setValue] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function next() {
    if (validateSecretCode(value) !== 'ok') { setError(r8('r8.cl.length')); return }
    if (first === null) { setFirst(value); setValue(''); setError(null); return }
    if (value !== first) { setError(r8('r8.cl.mismatch')); setFirst(null); setValue(''); return }
    setBusy(true)
    try { await setSecretCode(value); onClose(); Alert.alert(r8('r8.cl.saved')) }
    catch { setError(r8('r8.cl.length')) }
    finally { setBusy(false) }
  }

  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={{ flex: 1 }}>
        <View style={{ flex: 1, backgroundColor: t.colors.overlay, justifyContent: 'center', padding: 24 }}>
          <View style={{ backgroundColor: t.colors.surface, borderRadius: 22, padding: 20, gap: 14, borderWidth: 1, borderColor: t.colors.border }}>
            <Txt size="lg" weight="800">{r8(first === null ? 'r8.cl.enter' : 'r8.cl.again')}</Txt>
            <Txt size="sm" muted>{r8('r8.cl.length')}</Txt>
            <TextInput key={first === null ? 'a' : 'b'} value={value} onChangeText={(v) => { setValue(v); setError(null) }} secureTextEntry autoFocus autoCapitalize="none" autoCorrect={false}
              placeholder={r8('r8.cl.code')} placeholderTextColor={t.colors.textFaint} maxLength={80} onSubmitEditing={() => { void next() }} returnKeyType="next" accessibilityLabel={r8('r8.cl.code')}
              style={{ height: 50, borderRadius: 14, borderWidth: 1, borderColor: error ? t.colors.danger : t.colors.border, color: t.colors.text, paddingHorizontal: 16, fontSize: t.font.md, backgroundColor: t.colors.surfaceAlt }} />
            {!!error && <Txt size="sm" color={t.colors.danger}>{error}</Txt>}
            <Button title={r8(first === null ? 'r8.cl.next' : 'r8.cl.save')} onPress={() => { void next() }} loading={busy} disabled={!value} />
            <Pressable onPress={onClose} accessibilityRole="button" style={{ alignSelf: 'center', paddingVertical: 6, paddingHorizontal: 16 }}><Txt muted weight="600">{r8('r8.cl.cancel')}</Txt></Pressable>
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  )
}
