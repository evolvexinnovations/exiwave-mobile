import { useMemo, useRef, useState } from 'react'
import { FlatList, TextInput, View, Alert, KeyboardAvoidingView, Platform } from 'react-native'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { Screen, Txt, Header, Row, IconButton, AccentButton } from '../../ui/components'
import { useTheme } from '../../ui/theme'
import { useBroadcasts } from '../../features/chat/broadcasts'
import { useMessageStore } from '../../features/chat/messageStore'
import { NewBroadcast } from '../../features/chat/NewBroadcast'
import { useParT } from '../../core/i18n/extra/parity'
import { useT } from '../../core/i18n'
import { useComposerKeyboardInset } from '../../features/chat/composerKeyboard'
import { clockTime, shortDate } from '../../shared/time'

/** One broadcast list: what you've sent to it, and a composer that sends privately to everyone on it. */
export default function BroadcastThread() {
  const t = useTheme()
  const par = useParT()
  const tr = useT()
  const router = useRouter()
  const { id } = useLocalSearchParams<{ id: string }>()
  const list = useBroadcasts((s) => s.lists.find((l) => l.id === id))
  const recordSent = useBroadcasts((s) => s.recordSent)
  const remove = useBroadcasts((s) => s.remove)
  const sendDirect = useMessageStore((s) => s.sendDirect)
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [editing, setEditing] = useState(false)
  // Row 17 / TC-297: keep the message box above the keyboard. Android 15+ (edge-to-edge) no longer resizes the window,
  // so the container pads itself by exactly what the keyboard covers (the shared composer hook, as in chats — it now
  // reads the keyboard's real size from the window insets); iOS uses KeyboardAvoidingView.
  const kbRef = useRef<View>(null)
  const kb = useComposerKeyboardInset(kbRef)
  const sent = list?.sent
  const newestFirst = useMemo(() => (sent ? [...sent].reverse() : []), [sent])
  if (!list) return <Screen><Header title={par('par.bc.title')} onBack={() => router.back()} /></Screen>

  async function send() {
    const value = text.trim()
    if (!value || busy || !list) return
    setBusy(true); setText('')
    let ok = 0
    for (const uid of list.userIds) { try { await sendDirect(uid, value); ok++ } catch { /* that person's chat shows it as not sent, with retry */ } }
    recordSent(list.id, value, ok)
    setBusy(false)
    Alert.alert(par('par.bc.sent', { n: ok }))
  }
  function del() {
    Alert.alert(par('par.bc.delete'), undefined, [{ text: tr('common.cancel'), style: 'cancel' }, { text: par('par.bc.delete'), style: 'destructive', onPress: () => { remove(list!.id); router.back() } }])
  }

  return (
    <Screen edges={['top', 'bottom']}>
      <Header title={list.name} subtitle={par('par.bc.recipients', { n: list.userIds.length })} onBack={() => router.back()}
        right={<Row gap={0}><IconButton name="people-outline" onPress={() => setEditing(true)} /><IconButton name="trash-outline" onPress={del} /></Row>} />
      <View ref={kbRef} onLayout={kb.onLayout} style={{ flex: 1, paddingBottom: kb.inset }}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} enabled={Platform.OS === 'ios'} keyboardVerticalOffset={8} style={{ flex: 1 }}>
        {/* Inverted (newest at the bottom, like a chat): when the keyboard opens, the latest message stays in view, and
            someone reading older messages is not pulled to the bottom (TC-297). */}
        <FlatList data={newestFirst} inverted keyboardShouldPersistTaps="handled" keyboardDismissMode="interactive" style={{ flex: 1 }} keyExtractor={(s) => `${s.at}:${s.text.length}:${s.to}`} contentContainerStyle={{ padding: t.spacing.md, gap: 8 }}
          renderItem={({ item }) => (
            <View style={{ alignSelf: 'flex-end', maxWidth: '82%', backgroundColor: t.colors.primary, borderRadius: 16, borderBottomRightRadius: 4, paddingHorizontal: 14, paddingVertical: 9 }}>
              <Txt color="#fff">{item.text}</Txt>
              <Txt size="xs" color="rgba(255,255,255,0.8)" style={{ alignSelf: 'flex-end', marginTop: 2 }}>{shortDate(item.at)} {clockTime(item.at)} · {par('par.bc.sent', { n: item.to })}</Txt>
            </View>
          )}
          // An inverted list draws this upside down: flip it back.
          ListEmptyComponent={<Txt size="sm" muted style={{ textAlign: 'center', marginTop: 40, paddingHorizontal: 24 }}>{par('par.bc.hint')}</Txt>} />
        <Row style={{ padding: t.spacing.md, gap: t.spacing.sm, borderTopWidth: 1, borderTopColor: t.colors.border, alignItems: 'flex-end' }}>
          <TextInput value={text} onChangeText={setText} placeholder={par('par.bc.message')} placeholderTextColor={t.colors.textFaint} multiline accessibilityLabel={par('par.bc.message')}
            style={{ flex: 1, color: t.colors.text, fontSize: t.font.md, backgroundColor: t.colors.surface, borderRadius: 24, borderWidth: 1, borderColor: t.colors.border, paddingHorizontal: 16, paddingVertical: 12, maxHeight: 120 }} />
          <AccentButton name="send" size={48} iconSize={20} onPress={() => { void send() }} />
        </Row>
      </KeyboardAvoidingView>
      </View>
      <NewBroadcast visible={editing} initial={list} onClose={() => setEditing(false)} onCreated={() => setEditing(false)} />
    </Screen>
  )
}
