import { useEffect, useMemo, useRef, useState } from 'react'
import { View, Modal, Pressable, Alert, ActivityIndicator, Platform, Linking, StatusBar, AppState, PanResponder, type GestureResponderEvent } from 'react-native'
import { useLkT } from '../../core/i18n/extra/look1221'
import { CameraView, useCameraPermissions, useMicrophonePermissions } from 'expo-camera'
import { Ionicons } from '@expo/vector-icons'
import { Txt, Row } from '../../ui/components'
import { useQMiscT } from '../../core/i18n/extra/qa1109Misc'
import { nextFlash, flashIcon, recordingLabel, recordingProgress, pinchZoom, zoomLabel, MIN_VIDEO_MS, type CamFlash, type CamKind } from './cameraModel'

export type CapturedMedia = { kind: CamKind; uri: string; mimeType: string; width?: number; height?: number; durationMs?: number }

// Impure reads live outside the component (React Compiler: no Date.now() during render).
const nowMs = () => Date.now()
/**
 * 2 Dec ("a 10-second video takes long to send"): record at 2 Mbit/s (720p, like WhatsApp). The phone's default
 * (often 10+ Mbit/s) made every camera video go through a full re-encode before it could be sent.
 */
export const CAMERA_VIDEO_BITRATE = 2_000_000

/**
 * ExiWave's own camera (tester bug 61): take a photo or record a video (up to `maxVideoSeconds`) without leaving the
 * app. Flip front/back, flash (photo: off/auto/on; video: torch). Photo ↔ Video switch at the bottom; tap the shutter
 * for a photo, or tap to start/stop recording. Hands the file back with `onCaptured`.
 */
/** Gap between closing one camera and opening the next (Android releases it asynchronously). */
export const CAMERA_SWITCH_GAP_MS = 350
/** A preview not ready by then gets one fresh start. */
export const CAMERA_READY_RETRY_MS = 3000

export function InAppCamera({ visible, initialKind, maxVideoSeconds, onCaptured, onClose, onVideoNote }:
  { visible: boolean; initialKind: CamKind; maxVideoSeconds: number; onCaptured: (m: CapturedMedia) => void; onClose: () => void
    /** 21 Dec (tester row 6): a "Video note" mode beside Photo / Video — opens the round video-note recorder. */
    onVideoNote?: () => void }) {
  const qm = useQMiscT()
  const lk = useLkT()
  // 21 Dec (tester row 6): pinch with two fingers to zoom in / out (photo and video).
  const [zoom, setZoom] = useState(0)
  const [zooming, setZooming] = useState(false)
  const zoomRef = useRef(0)
  useEffect(() => { zoomRef.current = zoom }, [zoom])
  const pinchStart = useRef({ zoom: 0, dist: 0 })
  // eslint-disable-next-line react-hooks/refs -- refs are read only inside the gesture callbacks
  const pinch = useMemo(() => PanResponder.create({
    onStartShouldSetPanResponder: (e) => fingers(e) >= 2,
    onMoveShouldSetPanResponder: (e) => fingers(e) >= 2,
    onPanResponderGrant: (e) => { pinchStart.current = { zoom: zoomRef.current, dist: spread(e) }; setZooming(true) },
    onPanResponderMove: (e) => {
      const d = spread(e)
      if (d <= 0) return
      if (pinchStart.current.dist <= 0) { pinchStart.current = { zoom: zoomRef.current, dist: d }; return }
      setZoom(pinchZoom(pinchStart.current.zoom, pinchStart.current.dist, d))
    },
    onPanResponderRelease: () => { pinchStart.current = { zoom: zoomRef.current, dist: 0 }; setZooming(false) },
    onPanResponderTerminate: () => setZooming(false),
    onPanResponderTerminationRequest: () => false
  }), [])
  const cam = useRef<CameraView>(null)
  const [camPerm, askCam] = useCameraPermissions()
  const [micPerm, askMic] = useMicrophonePermissions()
  const [kind, setKind] = useState<CamKind>(initialKind)
  const [facing, setFacing] = useState<'front' | 'back'>('back')
  const [flash, setFlash] = useState<CamFlash>('off')
  const [ready, setReady] = useState(false)
  const [busy, setBusy] = useState(false)
  const [recording, setRecording] = useState(false)
  const [elapsed, setElapsed] = useState(0)
  const startedAt = useRef(0)
  const timer = useRef<ReturnType<typeof setInterval> | null>(null)

  // Each time it opens: start in the composer's mode, camera not ready yet.
  const [openFor, setOpenFor] = useState('')
  const openKey = visible ? initialKind : ''
  if (openKey !== openFor) { setOpenFor(openKey); if (visible) { setKind(initialKind); setReady(false); setRecording(false); setElapsed(0); setZoom(0) } }

  useEffect(() => {
    if (visible && camPerm && !camPerm.granted && camPerm.canAskAgain) void askCam()
  }, [visible, camPerm, askCam])
  useEffect(() => {
    if (visible && kind === 'video' && micPerm && !micPerm.granted && micPerm.canAskAgain) void askMic()
  }, [visible, kind, micPerm, askMic])
  useEffect(() => () => { if (timer.current) clearInterval(timer.current) }, [])

  // 21 Dec (tester row 26: blank preview after Photo ⇄ Video). Switching remounted the camera at once, while Android
  // was still releasing the previous one, and the microphone question (first switch to Video) pauses the app, which
  // stops the camera under a preview that never restarted. Now: a short gap with no camera between modes, a fresh
  // camera when the app comes back, and one more fresh start if the preview isn't ready in a few seconds.
  const [gen, setGen] = useState(0)
  const [switching, setSwitching] = useState(false)
  const retried = useRef(false)
  useEffect(() => {
    if (!switching) return
    const id = setTimeout(() => setSwitching(false), CAMERA_SWITCH_GAP_MS)
    return () => clearTimeout(id)
  }, [switching])
  useEffect(() => {
    if (!visible) return
    const sub = AppState.addEventListener('change', (st) => { if (st === 'active' && !recording) { setReady(false); setGen((g) => g + 1) } })
    return () => sub.remove()
  }, [visible, recording])
  useEffect(() => {
    if (!visible || ready || switching || retried.current) return
    const id = setTimeout(() => { retried.current = true; setGen((g) => g + 1) }, CAMERA_READY_RETRY_MS)
    return () => clearTimeout(id)
  }, [visible, ready, switching, gen])
  function switchKind(k: CamKind) {
    if (k === kind || recording) return
    setReady(false); setSwitching(true); retried.current = false
    setKind(k); setZoom(0)
    if (k === 'video' && flash === 'auto') setFlash('off')
  }

  const stopTimer = () => { if (timer.current) { clearInterval(timer.current); timer.current = null } }
  const close = () => {
    if (recording) { try { cam.current?.stopRecording() } catch { /* not recording */ } }
    stopTimer(); setRecording(false); onClose()
  }

  async function takePhoto() {
    if (!ready || busy || !cam.current) return
    setBusy(true)
    try {
      const p = await cam.current.takePictureAsync({ quality: 0.8, skipProcessing: false })
      if (!p?.uri) throw new Error('no photo')
      onCaptured({ kind: 'image', uri: p.uri, mimeType: 'image/jpeg', width: p.width, height: p.height })
    } catch { Alert.alert(qm('qmisc.cam.failed')) }
    finally { setBusy(false) }
  }

  async function startVideo() {
    if (!ready || recording || !cam.current) return
    if (!micPerm?.granted) {
      const r = await askMic()
      if (!r.granted) { Alert.alert(qm('qmisc.cam.micNeeded')); return }
    }
    setRecording(true); setElapsed(0)
    startedAt.current = nowMs()
    timer.current = setInterval(() => setElapsed(nowMs() - startedAt.current), 200)
    try {
      const res = await cam.current.recordAsync({ maxDuration: maxVideoSeconds })
      const durationMs = Math.min(maxVideoSeconds * 1000, nowMs() - startedAt.current)
      stopTimer(); setRecording(false)
      if (!res?.uri) return
      if (durationMs < MIN_VIDEO_MS) { Alert.alert(qm('qmisc.cam.tooShort')); return }
      onCaptured({ kind: 'video', uri: res.uri, mimeType: 'video/mp4', durationMs })
    } catch {
      stopTimer(); setRecording(false)
      Alert.alert(qm('qmisc.cam.failed'))
    }
  }
  function stopVideo() { try { cam.current?.stopRecording() } catch { /* not recording */ } }
  const onShutter = () => { if (kind === 'image') void takePhoto(); else if (recording) stopVideo(); else void startVideo() }

  const granted = !!camPerm?.granted
  const pct = recordingProgress(elapsed, maxVideoSeconds)
  return (
    <Modal visible={visible} animationType="slide" presentationStyle="fullScreen" onRequestClose={close}>
      <StatusBar hidden />
      <View style={{ flex: 1, backgroundColor: '#000' }}>
        {!camPerm ? <ActivityIndicator color="#fff" style={{ flex: 1 }} /> : !granted ? (
          <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 16, padding: 28 }}>
            <Ionicons name="camera-outline" size={56} color="rgba(255,255,255,0.8)" />
            <Txt color="#fff" weight="700" style={{ textAlign: 'center' }}>{qm('qmisc.cam.permBody')}</Txt>
            <Pressable onPress={() => { if (camPerm.canAskAgain) void askCam(); else void Linking.openSettings() }} accessibilityRole="button"
              style={{ paddingHorizontal: 20, paddingVertical: 12, borderRadius: 14, backgroundColor: 'rgba(255,255,255,0.18)' }}>
              <Txt color="#fff" weight="700">{camPerm.canAskAgain ? qm('qmisc.cam.allow') : qm('qmisc.cam.openSettings')}</Txt>
            </Pressable>
            <Pressable onPress={close} accessibilityRole="button" style={{ padding: 10 }}><Txt color="rgba(255,255,255,0.75)">{qm('qmisc.cam.cancel')}</Txt></Pressable>
          </View>
        ) : (
          <>
            {/* `key` remounts the preview when switching photo ↔ video: CameraX binds a different use case. */}
            {switching ? <View style={{ flex: 1, backgroundColor: '#000' }} /> : <CameraView key={`${kind}-${gen}`} ref={cam} style={{ flex: 1 }} facing={facing} mode={kind === 'video' ? 'video' : 'picture'}
              flash={kind === 'image' ? flash : 'off'} enableTorch={kind === 'video' && flash === 'on'} videoQuality="720p" videoBitrate={kind === 'video' ? CAMERA_VIDEO_BITRATE : undefined} mirror={facing === 'front'}
              zoom={zoom} onCameraReady={() => setReady(true)} onMountError={() => Alert.alert(qm('qmisc.cam.failed'))} />}
            {!ready && <ActivityIndicator color="#fff" style={{ position: 'absolute', alignSelf: 'center', top: '45%' }} />}
            {/* Pinch area over the preview (the buttons below sit on top of it). */}
            <View style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 }} {...pinch.panHandlers} />
            {(zooming || zoom > 0.001) && (
              <View pointerEvents="none" style={{ position: 'absolute', alignSelf: 'center', bottom: 210, paddingHorizontal: 12, paddingVertical: 5, borderRadius: 14, backgroundColor: 'rgba(0,0,0,0.55)' }}>
                <Txt color="#fff" weight="800">{zoomLabel(zoom)}</Txt>
              </View>
            )}

            {/* top bar */}
            <Row style={{ position: 'absolute', top: Platform.OS === 'ios' ? 54 : 30, left: 14, right: 14, justifyContent: 'space-between', alignItems: 'center' }}>
              <RoundBtn onPress={close} icon="close" label={qm('qmisc.cam.cancel')} />
              {recording ? (
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, paddingVertical: 6, borderRadius: 16, backgroundColor: 'rgba(0,0,0,0.55)' }}>
                  <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: '#EF4444' }} />
                  <Txt color="#fff" weight="800" style={{ fontVariant: ['tabular-nums'] }}>{recordingLabel(elapsed, maxVideoSeconds)}</Txt>
                </View>
              ) : <View />}
              <RoundBtn onPress={() => setFlash((f) => nextFlash(f, kind))} icon={flashIcon(kind === 'video' && flash === 'auto' ? 'off' : flash)} label={qm('qmisc.cam.flash')} disabled={recording && kind === 'image'} />
            </Row>

            {/* recording progress */}
            {recording && (
              <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 4, backgroundColor: 'rgba(255,255,255,0.2)' }}>
                <View style={{ width: `${pct * 100}%`, height: 4, backgroundColor: '#EF4444' }} />
              </View>
            )}

            {/* bottom: mode switch + shutter + flip */}
            <View style={{ position: 'absolute', left: 0, right: 0, bottom: Platform.OS === 'ios' ? 40 : 28, alignItems: 'center', gap: 18 }}>
              {!recording && (
                <Row gap={8} style={{ backgroundColor: 'rgba(0,0,0,0.45)', borderRadius: 20, padding: 4 }}>
                  {(['image', 'video'] as CamKind[]).map((k) => (
                    <Pressable key={k} onPress={() => switchKind(k)} accessibilityRole="radio" accessibilityState={{ selected: kind === k }}
                      style={{ paddingHorizontal: 16, paddingVertical: 7, borderRadius: 16, backgroundColor: kind === k ? '#fff' : 'transparent' }}>
                      <Txt size="sm" weight="800" color={kind === k ? '#0F172A' : '#fff'}>{k === 'image' ? qm('qmisc.cam.photo') : qm('qmisc.cam.video')}</Txt>
                    </Pressable>
                  ))}
                  {onVideoNote && (
                    <Pressable onPress={() => { stopTimer(); onVideoNote() }} accessibilityRole="radio" accessibilityState={{ selected: false }}
                      style={{ flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 14, paddingVertical: 7, borderRadius: 16 }}>
                      <View style={{ width: 12, height: 12, borderRadius: 6, borderWidth: 2, borderColor: '#fff' }} />
                      <Txt size="sm" weight="800" color="#fff">{lk('lk.cam.videoNote')}</Txt>
                    </Pressable>
                  )}
                </Row>
              )}
              <Row style={{ width: '100%', justifyContent: 'space-evenly', alignItems: 'center' }}>
                <View style={{ width: 48 }} />
                <Pressable onPress={onShutter} disabled={!ready || busy} accessibilityRole="button"
                  accessibilityLabel={kind === 'image' ? qm('qmisc.cam.takePhoto') : recording ? qm('qmisc.cam.stop') : qm('qmisc.cam.record')}
                  style={{ width: 82, height: 82, borderRadius: 41, borderWidth: 5, borderColor: '#fff', alignItems: 'center', justifyContent: 'center', opacity: ready && !busy ? 1 : 0.5 }}>
                  {busy ? <ActivityIndicator color="#fff" /> : (
                    <View style={{ width: recording ? 32 : 62, height: recording ? 32 : 62, borderRadius: recording ? 8 : 31, backgroundColor: kind === 'video' ? '#EF4444' : '#fff' }} />
                  )}
                </Pressable>
                <RoundBtn onPress={() => setFacing((f) => (f === 'front' ? 'back' : 'front'))} icon="camera-reverse-outline" label={qm('qmisc.cam.flip')} disabled={recording} />
              </Row>
              <Txt size="xs" color="rgba(255,255,255,0.8)">
                {kind === 'image' ? qm('qmisc.cam.hintPhoto') : recording ? qm('qmisc.cam.hintStop') : qm('qmisc.cam.hintVideo').replace('{n}', String(maxVideoSeconds))}
              </Txt>
            </View>
          </>
        )}
      </View>
    </Modal>
  )
}

function fingers(e: GestureResponderEvent): number { return e.nativeEvent.touches?.length ?? 0 }
function spread(e: GestureResponderEvent): number {
  const tt = e.nativeEvent.touches
  if (!tt || tt.length < 2) return 0
  return Math.hypot(tt[0].pageX - tt[1].pageX, tt[0].pageY - tt[1].pageY)
}

function RoundBtn({ onPress, icon, label, disabled = false }: { onPress: () => void; icon: keyof typeof Ionicons.glyphMap; label: string; disabled?: boolean }) {
  return (
    <Pressable onPress={onPress} disabled={disabled} hitSlop={8} accessibilityRole="button" accessibilityLabel={label}
      style={{ width: 48, height: 48, borderRadius: 24, backgroundColor: 'rgba(0,0,0,0.45)', alignItems: 'center', justifyContent: 'center', opacity: disabled ? 0.4 : 1 }}>
      <Ionicons name={icon} size={24} color="#fff" />
    </Pressable>
  )
}
