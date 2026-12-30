import AsyncStorage from '@react-native-async-storage/async-storage'
import { useSec1228T } from '../core/i18n/extra/sec1228'
import { useEffect, useState } from 'react'
import { View, ScrollView, Pressable, Alert, ActivityIndicator } from 'react-native'
import { useRouter, useLocalSearchParams } from 'expo-router'
import { useQuery } from '@tanstack/react-query'
import { Ionicons } from '@expo/vector-icons'
import { Screen, Txt, Row, Card, Field, Button } from '../ui/components'
import { useTheme, FEATURE } from '../ui/theme'
import { useAuthStore } from '../core/auth/authStore'
import { restoreSkipKey, skippedMarker } from '../features/backup/restoreOffer'
import { forgetInstallEpoch } from '../core/install/installEpoch'
import { queryClient } from '../core/query'
import { useBackupStore } from '../features/backup/backupStore'
import { runRestore, targetFor, oldExiwaveBackup, type RestoreSource, setRestoreScreenOpen } from '../features/backup/backup'
import { isGoogleDriveConfigured, isGoogleDriveLinked, linkGoogleDrive } from '../features/backup/googleDrive'
import { isLocalBackupSupported, pickLocalBackupFolder, localBackupInfo } from '../features/backup/localBackup'
import { humanSize } from '../features/chat/attachments'
import { shortDate } from '../shared/time'
import { useT } from '../core/i18n'
import { useBackup1215T } from '../core/i18n/extra/backup1215'
import { recoveryStringToKey } from '../features/backup/recoveryKey'

/** Key characters typed so far (spaces and words ignored), for the 0–64 counter. */
const keyChars = (s: string) => s.split(/[\s,;:\-_./\\|]+/).filter((w) => /^[0-9a-fA-FoOiIlL|]+$/.test(w)).join('').length

type SourceKind = 'exiwave' | 'drive' | 'local'

/**
 * Offered after sign-in when the account has a cloud backup and this phone has no chats yet; also
 * reachable from Settings → Chat backup. The user picks WHERE the backup is (ExiWave cloud, their
 * Google Drive, or a folder on this phone) and unlocks it with the password or recovery key.
 */
export default function RestoreBackup() {
  const t = useTheme()
  const tr = useT()
  const bk15 = useBackup1215T()
  const router = useRouter()
  const params = useLocalSearchParams<{ local?: string; source?: string }>()
  const userId = useAuthStore((s) => s.userId) ?? ''
  const savedFolder = useBackupStore((s) => s.localFolderUri)
  const running = useBackupStore((s) => s.running)
  const s28 = useSec1228T()
  useEffect(() => { setRestoreScreenOpen(true); return () => setRestoreScreenOpen(false) }, [])
  const progress = useBackupStore((s) => s.progress)

  // 15 Dec: Google Drive / a folder on this phone; ExiWave cloud only for an older backup that's still there.
  const [source, setSource] = useState<SourceKind>(params.local === '1' ? 'local' : params.source === 'exiwave' ? 'exiwave' : params.source === 'drive' ? 'drive' : 'exiwave')
  const oldCloud = useQuery({ queryKey: ['backup', 'old-exiwave'], queryFn: oldExiwaveBackup, staleTime: 60_000, retry: false })
  // Nothing left in ExiWave cloud: start on Google Drive instead.
  useEffect(() => {
    if (!params.source && params.local !== '1' && oldCloud.isFetched && !oldCloud.data && source === 'exiwave') setSource('drive')
  }, [oldCloud.isFetched, oldCloud.data]) // eslint-disable-line react-hooks/exhaustive-deps
  const [folderUri, setFolderUri] = useState<string | null>(savedFolder)
  // Info is kept with the folder it describes, so a different/cleared folder never shows stale numbers.
  const [folderLoaded, setFolderLoaded] = useState<{ uri: string; info: { latest: string | null; count: number } } | null>(null)
  const [driveLinked, setDriveLinked] = useState<boolean | null>(null)
  const [linking, setLinking] = useState(false)
  const [useKey, setUseKey] = useState(false)
  const [secret, setSecret] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)

  useEffect(() => { void isGoogleDriveLinked().then(setDriveLinked) }, [])
  useEffect(() => {
    if (source !== 'local' || !folderUri) return
    void localBackupInfo(folderUri).then((info) => setFolderLoaded({ uri: folderUri, info })).catch(() => setFolderLoaded({ uri: folderUri, info: { latest: null, count: 0 } }))
  }, [source, folderUri])
  const folderInfo = source === 'local' && folderUri && folderLoaded?.uri === folderUri ? folderLoaded.info : null

  // Cloud info for the selected source. Browsing sources here must NOT change where future backups go
  // (it used to switch the backup destination and reset its upload bookkeeping).
  const cloudSource = source === 'local' ? null : source
  const info = useQuery({
    queryKey: ['backup', 'info', cloudSource],
    enabled: cloudSource !== null && (cloudSource !== 'drive' || driveLinked === true),
    retry: false,
    queryFn: async () => (await targetFor(cloudSource!)).info()
  })

  async function pickSource(k: SourceKind) {
    setErr(null)
    if (k === 'drive' && !driveLinked) {
      setLinking(true)
      try { await linkGoogleDrive(); setDriveLinked(true) }
      catch (e) { setErr(e instanceof Error ? e.message : tr('backup.driveLinkFailed')); setLinking(false); return }
      setLinking(false)
    }
    setSource(k)
  }
  async function chooseFolder() {
    try { const uri = await pickLocalBackupFolder(); if (uri) setFolderUri(uri) }
    catch (e) { setErr(e instanceof Error ? e.message : tr('backup.folderPickerFailed')) }
  }

  const haveBackup = source === 'local' ? !!folderUri && (folderInfo?.count ?? 0) > 0 : !!info.data?.exists

  async function restore() {
    setBusy(true); setErr(null)
    try {
      const src: RestoreSource = source === 'local' ? { kind: 'local', dirUri: folderUri! } : { kind: 'cloud', target: source }
      const r = await runRestore(userId, useKey ? { recoveryKey: secret } : { password: secret }, src)
      // 18 Dec: restored — the groups and calls from before this install show again.
      await forgetInstallEpoch(); void queryClient.invalidateQueries({ queryKey: ['calls'] })
      Alert.alert(tr('restore.done'), `${r.messages} ${tr('restore.messagesBack')} ${r.media > 0 ? `${r.media} ${tr('restore.mediaBg')}` : ''}`.trim(),
        [{ text: tr('common.ok'), onPress: () => router.replace('/(tabs)') }])
    } catch (e) {
      setErr(e instanceof Error ? e.message : tr('restore.failed'))
    } finally { setBusy(false) }
  }

  const label = progress?.phase === 'restore-messages' ? tr('backup.prog.restoreMessages') : progress?.phase === 'restore-media' ? `${tr('backup.prog.restoreMedia')} ${progress.done}/${progress.total}` : null

  return (
    <Screen>
      <ScrollView contentContainerStyle={{ padding: t.spacing.lg, gap: t.spacing.lg, paddingTop: t.spacing.xl }} keyboardShouldPersistTaps="handled">
        <View style={{ alignItems: 'center', gap: 10 }}>
          <View style={{ width: 72, height: 72, borderRadius: 36, backgroundColor: FEATURE.calls, alignItems: 'center', justifyContent: 'center' }}>
            <Ionicons name="cloud-download" size={34} color="#fff" />
          </View>
          <Txt size="xl" weight="800">{tr('restore.title')}</Txt>
          <Txt muted style={{ textAlign: 'center' }}>{tr('restore.where')}</Txt>
        </View>

        <Card style={{ padding: 0, overflow: 'hidden' }}>
          {(!!oldCloud.data || source === 'exiwave') && <>
          <SourceRow icon="cloud-outline" label={bk15('bk15.oldCloud')} selected={source === 'exiwave'} onPress={() => pickSource('exiwave')}
            hint={source === 'exiwave' ? (info.isLoading ? tr('common.checking') : info.data?.exists ? `${tr('backup.from')} ${shortDate(info.data.updatedAt)} · ${humanSize(info.data.sizeBytes + info.data.mediaBytes)} · ${info.data.mediaCount} ${tr('restore.media')}` : info.isError ? tr('restore.couldNotCheckOffline') : tr('restore.noneForNumber')) : ''} />
          <View style={{ height: 1, backgroundColor: t.colors.border }} />
          </>}
          <SourceRow icon="logo-google" label="Google Drive" selected={source === 'drive'} disabled={!isGoogleDriveConfigured()} busy={linking} onPress={() => pickSource('drive')}
            hint={!isGoogleDriveConfigured() ? tr('restore.driveNotSetUp') : source !== 'drive' ? (driveLinked ? tr('backup.linked') : tr('restore.tapSignIn')) : (info.isLoading ? tr('common.checking') : info.data?.exists ? `${tr('backup.from')} ${shortDate(info.data.updatedAt)} · ${humanSize(info.data.sizeBytes + info.data.mediaBytes)} · ${info.data.mediaCount} ${tr('restore.media')}` : info.isError ? tr('restore.couldNotCheck') : tr('restore.noneInDrive'))} />
          {isLocalBackupSupported() && <>
            <View style={{ height: 1, backgroundColor: t.colors.border }} />
            <SourceRow icon="folder-open-outline" label={tr('restore.folder')} selected={source === 'local'} onPress={() => pickSource('local')}
              hint={source !== 'local' ? tr('restore.pickFolder') : !folderUri ? tr('restore.noFolder') : folderInfo?.latest ? `${tr('restore.latestCopy')} ${folderInfo.latest} · ${folderInfo.count} ${tr('backup.copies')}` : folderInfo ? tr('restore.noFilesInFolder') : tr('common.checking')} />
          </>}
        </Card>

        {source === 'local' && (
          <Button title={folderUri ? tr('restore.chooseDifferent') : tr('restore.chooseFolder')} onPress={chooseFolder} disabled={busy || running} />
        )}

        {haveBackup && (
          <Card style={{ gap: 12 }}>
            <Field label={useKey ? tr('restore.keyLabel') : tr('restore.pwdLabel')} value={secret} onChangeText={setSecret}
              secureTextEntry={!useKey} autoCapitalize="none" autoCorrect={false} autoFocus editable={!busy} />
            {/* 29 Dec (tester row 44: "the keyboard doesn't open on the backup password"): the field was locked while ANY
                backup ran - and right after signing in on a new phone the first daily backup starts by itself, so the
                field couldn't be typed in. Only a restore in progress locks it now; Restore waits for the backup. */}
            {running && !busy && <Row gap={8}><ActivityIndicator size="small" color={t.colors.primary} /><Txt size="xs" muted style={{ flex: 1 }}>{s28('rs.backupRunning')}</Txt></Row>}
            {useKey && secret.trim().length > 0 && (() => {
              // Live check: spaces don't matter — show whether a full key was recognised.
              const ok = !!recoveryStringToKey(secret)
              return <Row gap={6}><Ionicons name={ok ? 'checkmark-circle' : 'ellipse-outline'} size={16} color={ok ? t.colors.success : t.colors.textFaint} /><Txt size="xs" muted>{ok ? '✓ 64 / 64' : `${keyChars(secret)} / 64`}</Txt></Row>
            })()}
            <Pressable onPress={() => { setUseKey((v) => !v); setSecret('') }} disabled={busy || running}>
              <Txt size="sm" weight="600" color={FEATURE.chats}>{useKey ? tr('restore.usePwd') : tr('restore.useKey')}</Txt>
            </Pressable>
            {(busy || running) && label && <Row gap={10}><ActivityIndicator color={t.colors.primary} /><Txt size="sm" muted style={{ flex: 1 }}>{label}</Txt></Row>}
            <Button title={tr('restore.restore')} variant="gradient" loading={busy} disabled={secret.trim().length === 0 || running} onPress={restore} />
          </Card>
        )}
        {err && <Txt color={t.colors.danger} size="sm" style={{ textAlign: 'center' }}>{err}</Txt>}

        <Button title={haveBackup ? tr('restore.skip') : tr('common.continue')} onPress={() => {
          // Don't offer this same backup again at every launch (Settings → Chat backup can still restore it).
          if (haveBackup && userId) void AsyncStorage.setItem(restoreSkipKey(userId), skippedMarker(info.data?.updatedAt)).catch(() => {})
          router.replace('/(tabs)')
        }} disabled={busy} />
        <Txt faint size="xs" style={{ textAlign: 'center', paddingHorizontal: 12 }}>
          {tr('restore.footer')}
        </Txt>
      </ScrollView>
    </Screen>
  )
}

function SourceRow({ icon, label, hint, selected, disabled, busy, onPress }: { icon: keyof typeof Ionicons.glyphMap; label: string; hint: string; selected: boolean; disabled?: boolean; busy?: boolean; onPress: () => void }) {
  const t = useTheme()
  return (
    <Pressable onPress={onPress} disabled={disabled || busy} style={({ pressed }) => [{ padding: t.spacing.md, opacity: disabled ? 0.5 : 1 }, pressed && { backgroundColor: t.colors.surfaceAlt }]}>
      <Row>
        <Ionicons name={icon} size={20} color={t.colors.textMuted} />
        <View style={{ flex: 1, marginLeft: 12 }}><Txt weight="600">{label}</Txt>{!!hint && <Txt size="sm" muted>{hint}</Txt>}</View>
        {busy ? <ActivityIndicator size="small" color={FEATURE.chats} /> : <Ionicons name={selected ? 'checkmark-circle' : 'ellipse-outline'} size={22} color={selected ? FEATURE.chats : t.colors.textFaint} />}
      </Row>
    </Pressable>
  )
}
