import { useEffect, useRef, useState } from 'react'
import { View, ScrollView, ActivityIndicator, Pressable, Modal, Alert } from 'react-native'
import { CameraView, useCameraPermissions } from 'expo-camera'
import { QrCode } from '../../ui/QrCode'
import { useKeyWatch, useIsVerified, verifyQrValue, verifyQrMatches, type DeviceKey } from '../../features/chat/keyWatch'
import { useParT } from '../../core/i18n/extra/parity'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { decodeBase64 } from 'tweetnacl-util'
import { Ionicons } from '@expo/vector-icons'
import { Screen, Txt, Row, Header, Card } from '../../ui/components'
import { useTheme, FEATURE } from '../../ui/theme'
import { getIdentity, ensureKeys, getLastPublishError } from '../../core/crypto/keystore'
import { safetyNumber } from '../../core/crypto/e2ee'
import { messagingApi } from '../../modules/messaging'
import { devicesApi } from '../../modules/devices'
import { selfPublished } from '../../features/chat/keyStatus'
import { useAuthStore } from '../../core/auth/authStore'
import { useDisplayName } from '../../features/chat/names'
import { useT } from '../../core/i18n'

type KeyDiag = { myPublished: boolean | null; myDevices: number; theirReady: number; theirDevices: number; publishError: string | null }

export default function VerifySecurity() {
  const t = useTheme()
  const tr = useT()
  const router = useRouter()
  const { id } = useLocalSearchParams<{ id: string }>()
  const myId = useAuthStore((s) => s.userId)
  const myDeviceId = useAuthStore((s) => s.deviceId)
  const name = useDisplayName(id)
  const [number, setNumber] = useState<string | null>(null)
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading')
  const [diag, setDiag] = useState<KeyDiag | null>(null)
  const [tick, setTick] = useState(0)
  const par = useParT()
  const [theirDevices, setTheirDevices] = useState<DeviceKey[]>([])
  const verified = useIsVerified(id)
  const [scanning, setScanning] = useState(false)
  const [camPerm, requestCam] = useCameraPermissions()
  const scannedOnce = useRef(false)
  async function openScanner() {
    if (!camPerm?.granted) { const r = await requestCam(); if (!r.granted) { Alert.alert(par('par.cameraNeeded')); return } }
    scannedOnce.current = false
    setScanning(true)
  }
  function onScanned(data: string) {
    if (scannedOnce.current || !number || !id) return
    scannedOnce.current = true
    setScanning(false)
    const ok = verifyQrMatches(data, number)
    if (ok === null) { Alert.alert(par('par.notVerifyCode')); return }
    if (ok) { useKeyWatch.getState().markVerified(id, theirDevices); Alert.alert(par('par.verified'), par('par.codeMatch', { name })) }
    else Alert.alert(par('par.verify'), par('par.codeMismatch', { name }))
  }

  useEffect(() => {
    let alive = true
    ;(async () => {
      try {
        if (!id || !myId) throw new Error('not ready')
        // Make sure our own bundle is on the server for THIS device, then read both sides' status. "Re-check"
        // (tick > 0) really publishes again, even when this phone believes it already did.
        await ensureKeys(myId, myDeviceId, { force: tick > 0 }).catch(() => {})
        // 5 Dec: the key-bundle lookup for my own account never returns the calling device (by design: it is
        // for my OTHER devices), so "this device" is read from the device list: keyVersion > 0 = published.
        const [mine, theirs, ours, myList] = await Promise.all([getIdentity(myId), messagingApi.keys(id), messagingApi.keys(myId),
          devicesApi.list().catch(() => null)])
        const mePublished = selfPublished(myList, myDeviceId)
        if (mePublished === false && tick === 0) await ensureKeys(myId, myDeviceId, { force: true }).catch(() => {})
        const myNow = mePublished === false && tick === 0 ? selfPublished(await devicesApi.list().catch(() => null), myDeviceId) : mePublished
        const d: KeyDiag = {
          myPublished: myNow,
          myDevices: ours.devices.filter((x) => x.identityKey && x.signedPrekey).length + (myNow ? 1 : 0),
          theirReady: theirs.devices.filter((x) => x.identityKey && x.signedPrekey).length,
          theirDevices: theirs.devices.length,
          publishError: getLastPublishError()
        }
        if (alive) { setDiag(d); setTheirDevices(theirs.devices) }
        // Seeing their keys here also updates the "security code changed" check.
        useKeyWatch.getState().observe(id, theirs.devices)
        const theirKey = theirs.devices.find((x) => x.identityKey)?.identityKey
        if (!mine || !theirKey) throw new Error('no keys')
        const theirBox = decodeBase64(theirKey.split('.')[0])
        const num = safetyNumber(mine.box.publicKey, theirBox)
        if (alive) { setNumber(num); setState('ready') }
      } catch { if (alive) setState('error') }
    })()
    return () => { alive = false }
  }, [id, myId, myDeviceId, tick])

  return (
    <Screen>
      <Header title={tr('verify.title')} onBack={() => router.back()} />
      <ScrollView contentContainerStyle={{ padding: t.spacing.lg, gap: t.spacing.lg }}>
        <View style={{ alignItems: 'center', gap: 10, paddingTop: t.spacing.md }}>
          <View style={{ width: 64, height: 64, borderRadius: 32, backgroundColor: FEATURE.calls, alignItems: 'center', justifyContent: 'center' }}>
            <Ionicons name="lock-closed" size={30} color="#fff" />
          </View>
          <Txt size="lg" weight="800">{tr('verify.e2e')}</Txt>
          <Txt muted size="sm" style={{ textAlign: 'center', paddingHorizontal: 10 }}>
            {tr('verify.intro').replace('{name}', name)}
          </Txt>
        </View>

        {/* Key status — the diagnostic for "can this chat actually deliver?" */}
        <Card style={{ gap: 10 }}>
          <Row>
            <Txt weight="700" size="sm" muted style={{ flex: 1 }}>{tr('verify.keyStatus')}</Txt>
            <Pressable onPress={() => { setDiag(null); setState('loading'); setTick((n) => n + 1) }} hitSlop={8}>
              <Txt size="sm" weight="700" color={FEATURE.chats}>{tr('verify.recheck')}</Txt>
            </Pressable>
          </Row>
          {!diag ? <ActivityIndicator color={t.colors.primary} /> : (
            <View style={{ gap: 8 }}>
              <Row gap={10}>
                <Ionicons name={diag.myPublished === false ? 'close-circle' : 'checkmark-circle'} size={20} color={diag.myPublished === false ? t.colors.danger : FEATURE.calls} />
                <Txt style={{ flex: 1 }}>{tr('verify.myKeys')} <Txt weight="700">{diag.myPublished === false ? tr('verify.notPublished') : diag.myPublished ? tr('verify.published') : tr('verify.unknown')}</Txt></Txt>
              </Row>
              <Row gap={10}>
                <Ionicons name={diag.theirReady > 0 ? 'checkmark-circle' : 'close-circle'} size={20} color={diag.theirReady > 0 ? FEATURE.calls : t.colors.danger} />
                <Txt style={{ flex: 1 }}>{name}: {tr(diag.theirDevices === 1 ? 'verify.deviceReady' : 'verify.devicesReady').replace('{n}', String(diag.theirReady)).replace('{total}', String(diag.theirDevices))}</Txt>
              </Row>
              {!!diag.publishError && <Txt size="sm" color={t.colors.danger}>{tr('verify.publishFailed')} {diag.publishError}</Txt>}
              {diag.myPublished === false && <Txt size="sm" muted>{tr('verify.recheckHint')}</Txt>}
              {diag.theirReady === 0 && <Txt size="sm" muted>{tr('verify.theirHint')}</Txt>}
            </View>
          )}
        </Card>

        <Card>
          {state === 'loading' && <View style={{ paddingVertical: 24, alignItems: 'center' }}><ActivityIndicator color={t.colors.primary} /></View>}
          {state === 'error' && <Txt muted style={{ textAlign: 'center', paddingVertical: 16 }}>{tr('verify.noCode')}</Txt>}
          {state === 'ready' && number && (
            <View style={{ gap: 12 }}>
              <Txt weight="700" size="sm" muted>{tr('verify.safetyNumber')}</Txt>
              <View style={{ alignItems: 'center', paddingVertical: 4 }}>
                <View style={{ padding: 10, backgroundColor: '#fff', borderRadius: 12 }}><QrCode value={verifyQrValue(number)} size={180} /></View>
              </View>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
                {number.split(' ').map((g, i) => (
                  <Txt key={i} weight="700" style={{ fontFamily: 'monospace', fontSize: 18, letterSpacing: 1 }}>{g}</Txt>
                ))}
              </View>
              <Row gap={10} style={{ flexWrap: 'wrap' }}>
                <Pressable onPress={() => { void openScanner() }} accessibilityRole="button" style={({ pressed }) => [{ flexDirection: 'row', gap: 8, alignItems: 'center', paddingHorizontal: 14, paddingVertical: 10, borderRadius: 12, backgroundColor: t.colors.accentSoft }, pressed && { opacity: 0.7 }]}>
                  <Ionicons name="scan-outline" size={18} color={t.colors.primary} />
                  <Txt weight="700" color={t.colors.primary}>{par('par.scanCode')}</Txt>
                </Pressable>
                <Pressable onPress={() => { if (!id) return; if (verified) useKeyWatch.getState().clearVerified(id); else useKeyWatch.getState().markVerified(id, theirDevices) }} accessibilityRole="button"
                  style={({ pressed }) => [{ flexDirection: 'row', gap: 8, alignItems: 'center', paddingHorizontal: 14, paddingVertical: 10, borderRadius: 12, borderWidth: 1, borderColor: verified ? FEATURE.calls : t.colors.border }, pressed && { opacity: 0.7 }]}>
                  <Ionicons name={verified ? 'shield-checkmark' : 'shield-outline'} size={18} color={verified ? FEATURE.calls : t.colors.text} />
                  <Txt weight="700" color={verified ? FEATURE.calls : undefined}>{verified ? par('par.verified') : par('par.markVerified')}</Txt>
                </Pressable>
              </Row>
              {verified && <Txt size="xs" muted>{par('par.verifiedHint', { name })}</Txt>}
            </View>
          )}
        </Card>

        <Txt muted size="sm" style={{ textAlign: 'center', paddingHorizontal: 6 }}>
          {tr('verify.footer').replace('{name}', name)}
        </Txt>
      </ScrollView>
      <Modal visible={scanning} animationType="slide" onRequestClose={() => setScanning(false)}>
        <View style={{ flex: 1, backgroundColor: '#000' }}>
          <CameraView style={{ flex: 1 }} facing="back" barcodeScannerSettings={{ barcodeTypes: ['qr'] }} onBarcodeScanned={(r) => onScanned(r.data)} />
          <View style={{ position: 'absolute', left: 0, right: 0, bottom: 40, alignItems: 'center', gap: 16, paddingHorizontal: 24 }}>
            <Txt color="#fff" style={{ textAlign: 'center' }}>{par('par.scanHint', { name })}</Txt>
            <Pressable onPress={() => setScanning(false)} accessibilityRole="button" style={{ paddingHorizontal: 24, paddingVertical: 12, borderRadius: 24, backgroundColor: 'rgba(255,255,255,0.2)' }}>
              <Txt weight="700" color="#fff">{tr('common.cancel')}</Txt>
            </Pressable>
          </View>
        </View>
      </Modal>
    </Screen>
  )
}
