import { useCallback, useEffect, useRef, useState } from 'react'
import { View, Pressable, Animated, Easing, AppState, ActivityIndicator, Linking, StyleSheet } from 'react-native'
import { useRouter, useFocusEffect, type Href } from 'expo-router'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { CameraView, useCameraPermissions, scanFromURLAsync, type BarcodeScanningResult } from 'expo-camera'
import * as ImagePicker from 'expo-image-picker'
import { File } from 'expo-file-system'
import { Ionicons } from '@expo/vector-icons'
import { Txt, Button } from '../../ui/components'
import { BRAND } from '../../ui/theme'
import { useExiScanT } from '../../core/i18n/extra/exiscan'
import { withSystemDialog } from '../../features/security/systemDialogs'
import { classifyQr } from '../../features/exiscan/qrParser'
import { ScanGate, setScanResult, clearScanResult, cameraPermState } from '../../features/exiscan/scanSession'

const FRAME = 260
const DIM = 'rgba(0,0,0,0.55)'

type Phase = 'scanning' | 'detected' | 'processing'

/**
 * ExiScan — universal QR scanner. Codes are read automatically on the phone (no capture button); the result
 * screen decides what can be done with them. Camera frames and decoded text never leave the phone, are never
 * stored or logged; the camera is released whenever this screen is covered or the app goes to the background.
 */
export default function ExiScanScreen() {
  const s = useExiScanT()
  const router = useRouter()
  const insets = useSafeAreaInsets()
  const [perm, requestPerm, getPerm] = useCameraPermissions()
  const permState = cameraPermState(perm)
  const [focused, setFocused] = useState(true)
  const [appActive, setAppActive] = useState(AppState.currentState === 'active')
  const [ready, setReady] = useState(false)
  const [camError, setCamError] = useState(false)
  const [phase, setPhase] = useState<Phase>('scanning')
  const [notice, setNotice] = useState<string | null>(null)
  const [torch, setTorch] = useState(false)
  const gate = useRef(new ScanGate())
  const asked = useRef(false)
  const alive = useRef(true)
  const [line] = useState(() => new Animated.Value(0))

  // Ask for the camera the first time ExiScan opens (and only here — never at app start).
  useEffect(() => {
    if (permState === 'ask' && !asked.current) {
      asked.current = true
      void withSystemDialog(requestPerm).catch(() => undefined)
    }
  }, [permState, requestPerm])

  // Coming back from Settings (allowed / revoked there) or from the background: re-read the permission;
  // the camera is only mounted while the app is in front.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (st) => {
      setAppActive(st === 'active')
      if (st === 'active') void getPerm().catch(() => undefined)
      else { setReady(false); setTorch(false) }
    })
    return () => sub.remove()
  }, [getPerm])

  // Covered by the result screen → camera off. Back on top → a fresh scan (the last code stays ignored for a
  // moment so the same QR still in view doesn't reopen the result just closed).
  useFocusEffect(useCallback(() => {
    setFocused(true)
    clearScanResult()
    gate.current.unlock(Date.now())
    setPhase('scanning')
    return () => { setFocused(false); setReady(false); setTorch(false) }
  }, []))

  useEffect(() => {
    alive.current = true
    const g = gate.current
    return () => { alive.current = false; g.reset() }
  }, [])

  const cameraOn = permState === 'granted' && focused && appActive && !camError

  useEffect(() => {
    if (!(cameraOn && ready && phase === 'scanning')) { line.stopAnimation(); return }
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(line, { toValue: 1, duration: 1600, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
      Animated.timing(line, { toValue: 0, duration: 1600, easing: Easing.inOut(Easing.quad), useNativeDriver: true })
    ]))
    loop.start()
    return () => loop.stop()
  }, [cameraOn, ready, phase, line])

  const handle = useCallback((data: string) => {
    if (!gate.current.accept(data, Date.now())) return
    setNotice(null)
    setPhase('detected')
    const r = classifyQr(data)
    if (r.kind === 'invalid') {
      setTimeout(() => {
        if (!alive.current) return
        setPhase('scanning')
        setNotice(s('scan.invalid'))
        gate.current.unlock(Date.now())
      }, 350)
      return
    }
    setScanResult(r)
    setTimeout(() => {
      if (!alive.current) return
      setPhase('processing')
      router.push('/exiscan/result' as Href)
    }, 300)
  }, [router, s])

  const onScan = useCallback((r: BarcodeScanningResult) => {
    if (typeof r?.data === 'string') handle(r.data)
  }, [handle])

  async function pickPhoto() {
    if (gate.current.busy) return
    setNotice(null)
    let uri: string | null = null
    try {
      const r = await withSystemDialog(() => ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 1, allowsEditing: false }))
      if (r.canceled || !r.assets?.[0]?.uri) return
      uri = r.assets[0].uri
      setPhase('processing')
      const found = await scanFromURLAsync(uri, ['qr'])
      const first = found.find((f) => typeof f.data === 'string' && f.data.length > 0)
      if (!first) { setPhase('scanning'); setNotice(s('scan.noQrInPhoto')); return }
      setPhase('scanning')
      gate.current.reset() // a picked photo is a deliberate choice: read it even if the camera just saw the same code
      handle(first.data)
    } catch {
      setPhase('scanning')
      setNotice(s('scan.photoFailed'))
    } finally {
      // The picker's temporary copy may show a payment QR — don't leave it in the app's cache.
      if (uri) { try { const f = new File(uri); if (f.exists) f.delete() } catch { /* not ours to delete / already gone */ } }
    }
  }

  const close = () => { clearScanResult(); if (router.canGoBack()) router.back(); else router.replace('/(tabs)' as Href) }

  const topBar = (
    <View style={{ position: 'absolute', top: insets.top + 8, left: 12, right: 12, flexDirection: 'row', alignItems: 'center', gap: 12 }}>
      <Pressable onPress={close} hitSlop={10} accessibilityRole="button" accessibilityLabel={s('scan.close')} style={styles.round}>
        <Ionicons name="close" size={24} color="#fff" />
      </Pressable>
      <Txt color="#fff" weight="800" size="lg" accessibilityRole="header">ExiScan</Txt>
    </View>
  )

  const galleryButton = (
    <Pressable onPress={pickPhoto} accessibilityRole="button" accessibilityLabel={s('scan.gallery')} style={({ pressed }) => [styles.pill, pressed && { opacity: 0.7 }]}>
      <Ionicons name="images-outline" size={20} color="#fff" />
      <Txt color="#fff" weight="600">{s('scan.gallery')}</Txt>
    </Pressable>
  )

  // ---- No camera: permission or hardware problem. A QR can still be read from a photo. ----
  if (permState !== 'granted' || camError) {
    const blocked = permState === 'blocked'
    const checking = permState === 'checking' && !camError
    let title = s('scan.perm.title')
    let body = s('scan.perm.body')
    if (camError) { title = s('scan.unavailable.title'); body = s('scan.unavailable.body') }
    else if (blocked) body = s('scan.perm.blocked')
    else if (permState === 'denied') body = s('scan.perm.denied') + '\n\n' + s('scan.perm.body')
    return (
      <View style={styles.dark}>
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 28, gap: 16 }}>
          {checking ? <ActivityIndicator color="#fff" /> : (
            <>
              <Ionicons name={camError ? 'videocam-off-outline' : 'camera-outline'} size={52} color="rgba(255,255,255,0.7)" />
              <Txt color="#fff" weight="800" size="xl" style={{ textAlign: 'center' }}>{title}</Txt>
              <Txt color="rgba(255,255,255,0.8)" style={{ textAlign: 'center' }}>{body}</Txt>
              {camError
                ? <Button title={s('scan.retry')} variant="gradient" onPress={() => { setCamError(false); setReady(false) }} />
                : blocked
                  ? <Button title={s('scan.perm.settings')} variant="gradient" onPress={() => { void Linking.openSettings().catch(() => undefined) }} />
                  : <Button title={s('scan.perm.allow')} variant="gradient" onPress={() => { void withSystemDialog(requestPerm).catch(() => undefined) }} />}
              {galleryButton}
              {notice && <Txt color="#FFD166" style={{ textAlign: 'center' }}>{notice}</Txt>}
            </>
          )}
        </View>
        {topBar}
      </View>
    )
  }

  const status = !ready ? s('scan.starting') : phase === 'detected' ? s('scan.detected') : phase === 'processing' ? s('scan.processing') : s('scan.align')
  const frameColor = phase === 'detected' || phase === 'processing' ? '#34D399' : BRAND.cyan
  const translateY = line.interpolate({ inputRange: [0, 1], outputRange: [8, FRAME - 10] })

  return (
    <View style={styles.dark}>
      {cameraOn && (
        <CameraView
          style={StyleSheet.absoluteFill}
          facing="back"
          enableTorch={torch}
          barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
          onBarcodeScanned={phase === 'scanning' ? onScan : undefined}
          onCameraReady={() => setReady(true)}
          onMountError={() => { setReady(false); setCamError(true) }}
        />
      )}
      {/* Dimmed surround with a clear window for the QR. */}
      <View style={StyleSheet.absoluteFill} pointerEvents="none">
        <View style={{ flex: 1, backgroundColor: DIM }} />
        <View style={{ flexDirection: 'row', height: FRAME }}>
          <View style={{ flex: 1, backgroundColor: DIM }} />
          <View style={{ width: FRAME, height: FRAME }}>
            {(['tl', 'tr', 'bl', 'br'] as const).map((c) => (
              <View key={c} style={[styles.corner, { borderColor: frameColor }, c === 'tl' && { top: 0, left: 0, borderTopWidth: 4, borderLeftWidth: 4, borderTopLeftRadius: 18 }, c === 'tr' && { top: 0, right: 0, borderTopWidth: 4, borderRightWidth: 4, borderTopRightRadius: 18 }, c === 'bl' && { bottom: 0, left: 0, borderBottomWidth: 4, borderLeftWidth: 4, borderBottomLeftRadius: 18 }, c === 'br' && { bottom: 0, right: 0, borderBottomWidth: 4, borderRightWidth: 4, borderBottomRightRadius: 18 }]} />
            ))}
            {ready && phase === 'scanning' && (
              <Animated.View style={{ position: 'absolute', left: 14, right: 14, height: 2, borderRadius: 1, backgroundColor: BRAND.cyan, opacity: 0.9, transform: [{ translateY }], shadowColor: BRAND.cyan, shadowOpacity: 0.9, shadowRadius: 8, elevation: 4 }} />
            )}
            {(phase !== 'scanning' || !ready) && (
              <View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' }}>
                {phase === 'detected' ? <Ionicons name="checkmark-circle" size={56} color="#34D399" /> : <ActivityIndicator color="#fff" size="large" />}
              </View>
            )}
          </View>
          <View style={{ flex: 1, backgroundColor: DIM }} />
        </View>
        <View style={{ flex: 1, backgroundColor: DIM, alignItems: 'center', paddingTop: 22, paddingHorizontal: 28, gap: 10 }}>
          <Txt color="#fff" weight="600" style={{ textAlign: 'center' }} accessibilityRole="text">{status}</Txt>
          {notice && <Txt color="#FFD166" style={{ textAlign: 'center' }}>{notice}</Txt>}
        </View>
      </View>
      {topBar}
      <View style={{ position: 'absolute', left: 0, right: 0, bottom: insets.bottom + 28, flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 16 }}>
        {galleryButton}
        <Pressable onPress={() => setTorch((v) => !v)} disabled={!ready} accessibilityRole="switch" accessibilityState={{ checked: torch, disabled: !ready }} accessibilityLabel={torch ? s('scan.torchOff') : s('scan.torchOn')} style={({ pressed }) => [styles.roundLg, torch && { backgroundColor: '#fff' }, (!ready || pressed) && { opacity: 0.6 }]}>
          <Ionicons name={torch ? 'flashlight' : 'flashlight-outline'} size={24} color={torch ? '#000' : '#fff'} />
        </Pressable>
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  dark: { flex: 1, backgroundColor: '#000' },
  round: { width: 40, height: 40, borderRadius: 20, backgroundColor: 'rgba(0,0,0,0.45)', alignItems: 'center', justifyContent: 'center' },
  roundLg: { width: 52, height: 52, borderRadius: 26, backgroundColor: 'rgba(255,255,255,0.16)', alignItems: 'center', justifyContent: 'center' },
  pill: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: 'rgba(255,255,255,0.16)', paddingHorizontal: 18, paddingVertical: 13, borderRadius: 26 },
  corner: { position: 'absolute', width: 40, height: 40 }
})
