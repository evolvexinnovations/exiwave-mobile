import { useEffect } from 'react'
import { create } from 'zustand'
import { Alert, Modal, Platform, Pressable, View, useWindowDimensions, type AlertButton, type AlertOptions } from 'react-native'
import { LinearGradient } from 'expo-linear-gradient'
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons'
import { Txt } from './components'
import { useTheme } from './theme'
import { useT } from '../core/i18n'
import { dialogTone, dismissIndex, orderButtons, toneIsDanger, type DialogTone } from './dialogTone'

/**
 * 17 Dec (tester TC46/TC47): ExiWave's own popup, used for EVERY Alert.alert in the app (installed by the host at
 * the root), so confirmations, deletes, blocks, errors, notices and logouts all look the same: soft tinted header,
 * round icon, bold centred title, message, Cancel (outlined) + action (filled). Behaves like Android's alert:
 * 22 Dec (owner): made compact — narrower card, smaller icon, title and buttons.
 * buttons run their onPress after the popup closes; Back / ✕ / tapping outside = Cancel (or the only button).
 * Popups opened while one is showing wait their turn.
 */
type Req = { id: number; title: string; message?: string; buttons: AlertButton[]; options?: AlertOptions; tone?: DialogTone }
const useDialogs = create<{ queue: Req[]; push: (r: Omit<Req, 'id'>) => void; pop: (id: number) => void }>((set) => ({
  queue: [],
  push: (r) => set((s) => ({ queue: [...s.queue, { ...r, id: Date.now() + Math.random() }] })),
  pop: (id) => set((s) => ({ queue: s.queue.filter((q) => q.id !== id) }))
}))

/** Show an ExiWave popup (same arguments as Alert.alert, plus an optional explicit tone). */
export function showDialog(title: string, message?: string, buttons?: AlertButton[], options?: AlertOptions, tone?: DialogTone): void {
  useDialogs.getState().push({ title: title ?? '', message: message ?? undefined, buttons: buttons?.length ? buttons : [{ text: 'OK' }], options, tone })
}

const ICONS: Record<DialogTone, { lib: 'ion' | 'mci'; name: string }> = {
  confirm: { lib: 'ion', name: 'help-circle-outline' },
  delete: { lib: 'ion', name: 'trash-outline' },
  block: { lib: 'mci', name: 'account-cancel-outline' },
  success: { lib: 'ion', name: 'checkmark-circle-outline' },
  error: { lib: 'ion', name: 'warning-outline' },
  logout: { lib: 'ion', name: 'log-out-outline' },
  info: { lib: 'ion', name: 'information-circle-outline' },
  permission: { lib: 'ion', name: 'shield-checkmark-outline' },
  undelivered: { lib: 'ion', name: 'paper-plane-outline' }
}

let systemAlert: typeof Alert.alert | null = null

/** Mounted once at the root: shows the queue and routes Alert.alert here (Android and web). */
export function ExiDialogHost() {
  useEffect(() => {
    if (Platform.OS === 'ios') return
    if (!systemAlert) systemAlert = Alert.alert.bind(Alert)
    Alert.alert = ((title: string, message?: string, buttons?: AlertButton[], options?: AlertOptions) => showDialog(title, message, buttons, options)) as typeof Alert.alert
    return () => { if (systemAlert) Alert.alert = systemAlert }
  }, [])
  const req = useDialogs((s) => s.queue[0])
  const pop = useDialogs((s) => s.pop)
  if (!req) return null
  return <DialogCard key={req.id} req={req} onDone={() => pop(req.id)} />
}

function DialogCard({ req, onDone }: { req: Req; onDone: () => void }) {
  const t = useTheme()
  const tr = useT()
  const { width } = useWindowDimensions()
  const tone = req.tone ?? dialogTone(req.title, req.message, req.buttons)
  const danger = toneIsDanger(tone)
  const accent = tone === 'success' ? t.colors.success : danger ? t.colors.danger : t.colors.primary
  const ordered = orderButtons(req.buttons, tone)
  const dismiss = dismissIndex(req.buttons, req.options?.cancelable ?? false)
  const run = (b?: AlertButton) => { onDone(); setTimeout(() => b?.onPress?.(), 0) }
  const close = () => {
    if (dismiss === null) return
    if (dismiss === 'plain') { onDone(); req.options?.onDismiss?.(); return }
    run(req.buttons[dismiss])
  }
  const icon = ICONS[tone]
  const sideBySide = ordered.length === 2
  const single = ordered.length === 1
  const btn = (b: AlertButton, i: number) => {
    const outline = b.style === 'cancel'
    // Red only for a destructive action (Delete); everything else (Block, Confirm, Retry, OK, Log out) is the brand colour.
    const fill = b.style === 'destructive' && danger ? t.colors.danger : t.colors.primary
    return (
      <Pressable key={`${i}-${b.text}`} onPress={() => run(b)} accessibilityRole="button"
        style={({ pressed }) => [{
          flex: sideBySide ? 1 : undefined, alignSelf: single ? 'center' : 'stretch', minWidth: single ? Math.min(180, width * 0.45) : undefined,
          ...(tone === 'undelivered' && single ? { alignSelf: 'stretch' as const, marginHorizontal: 22, height: 46, borderRadius: 23 } : {}),
          height: tone === 'undelivered' && single ? 46 : 42, borderRadius: tone === 'undelivered' && single ? 23 : 21, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 14,
          backgroundColor: outline ? 'transparent' : fill, borderWidth: outline ? 1.5 : 0, borderColor: `${t.colors.primary}55`
        }, pressed && { opacity: 0.8 }]}>
        <Txt weight="700" size="sm" numberOfLines={1} color={outline ? t.colors.primary : '#fff'}>{b.text}</Txt>
      </Pressable>
    )
  }
  return (
    <Modal visible transparent animationType="fade" onRequestClose={close} statusBarTranslucent>
      <Pressable style={{ flex: 1, backgroundColor: 'rgba(10,8,30,0.45)', justifyContent: 'center', paddingHorizontal: 36 }} onPress={close} accessible={false}>
        <Pressable onPress={() => {}} accessible={false}
          style={{ alignSelf: 'center', width: '100%', maxWidth: 320, borderRadius: 22, backgroundColor: t.colors.card, overflow: 'hidden', shadowColor: '#000', shadowOpacity: 0.25, shadowRadius: 24, shadowOffset: { width: 0, height: 10 }, elevation: 12 }}
          accessibilityViewIsModal>
          <LinearGradient colors={[`${accent}2E`, `${accent}00`]} start={{ x: 0, y: 0 }} end={{ x: 0.6, y: 1 }} style={{ position: 'absolute', left: 0, right: 0, top: 0, height: 80 }} />
          {dismiss !== null && (
            <Pressable onPress={close} hitSlop={10} accessibilityRole="button" accessibilityLabel={tr('common.close')} style={{ position: 'absolute', top: 10, right: 10, width: 32, height: 32, alignItems: 'center', justifyContent: 'center', zIndex: 2 }}>
              <Ionicons name="close" size={20} color={t.colors.text} />
            </Pressable>
          )}
          <View style={{ alignItems: 'center', paddingTop: 20, paddingHorizontal: 18, paddingBottom: 16 }}>
            <View style={{ width: 56, height: 56, borderRadius: 28, backgroundColor: `${accent}22`, alignItems: 'center', justifyContent: 'center', marginBottom: 10 }}>
              {icon.lib === 'ion'
                ? <Ionicons name={icon.name as keyof typeof Ionicons.glyphMap} size={28} color={accent} />
                : <MaterialCommunityIcons name={icon.name as keyof typeof MaterialCommunityIcons.glyphMap} size={30} color={accent} />}
              {tone === 'undelivered' && (
                <View style={{ position: 'absolute', right: 8, bottom: 8, width: 20, height: 20, borderRadius: 10, backgroundColor: accent, borderWidth: 2, borderColor: t.colors.card, alignItems: 'center', justifyContent: 'center' }}>
                  <Txt weight="800" color="#fff" style={{ fontSize: 12, lineHeight: 14 }}>!</Txt>
                </View>
              )}
            </View>
            {!!req.title && <Txt weight="800" style={{ fontSize: 17, lineHeight: 22, textAlign: 'center', paddingHorizontal: 18 }}>{req.title}</Txt>}
            {!!req.message && <Txt muted size="sm" style={{ textAlign: 'center', marginTop: 6, lineHeight: 19 }}>{req.message}</Txt>}
            <View style={{ alignSelf: 'stretch', marginTop: 16, gap: 10, flexDirection: sideBySide ? 'row' : 'column' }}>
              {ordered.map(btn)}
            </View>
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  )
}
