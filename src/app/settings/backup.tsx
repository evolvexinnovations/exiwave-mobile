import { useCallback, useEffect, useState } from 'react'
import { View, ScrollView, Pressable, Switch, Alert, ActivityIndicator, Share } from 'react-native'
import { Modal } from '../../ui/SheetModal'
import { useRouter } from 'expo-router'
import { useQuery } from '@tanstack/react-query'
import { newestBackupAt } from '../../features/backup/restoreOffer'
import { Ionicons } from '@expo/vector-icons'
import { Screen, Txt, Row, Card, Header, Divider, Field, Button, IconButton, SettingTile } from '../../ui/components'
import { useTheme, FEATURE } from '../../ui/theme'
import { useAuthStore } from '../../core/auth/authStore'
import { useBackupStore, FREQUENCIES, type BackupFrequency } from '../../features/backup/backupStore'
import { runBackup, runLocalBackup, hasBackupPassword, setBackupPassword, recoveryKeyString, deleteCloudBackup, currentTarget, oldExiwaveBackup, deleteOldExiwaveBackup } from '../../features/backup/backup'
import { useBackup1215T } from '../../core/i18n/extra/backup1215'
import { isGoogleDriveConfigured, isGoogleDriveLinked, googleDriveAccount, linkGoogleDrive, unlinkGoogleDrive } from '../../features/backup/googleDrive'
import { isLocalBackupSupported, pickLocalBackupFolder, localBackupInfo } from '../../features/backup/localBackup'
import { backgroundBackupAvailable, syncBackgroundBackupRegistration } from '../../features/backup/backgroundTask'
import { humanSize } from '../../features/chat/attachments'
import { shortDate } from '../../shared/time'
import { useT, type StringKey } from '../../core/i18n'

const FREQ_KEY: Record<BackupFrequency, { label: StringKey; hint: StringKey }> = {
  daily: { label: 'backup.freq.daily', hint: 'backup.freq.dailyHint' },
  weekly: { label: 'backup.freq.weekly', hint: 'backup.freq.weeklyHint' },
  monthly: { label: 'backup.freq.monthly', hint: 'backup.freq.monthlyHint' },
  manual: { label: 'backup.freq.manual', hint: 'backup.freq.manualHint' }
}

export default function ChatBackup() {
  const t = useTheme()
  const tr = useT()
  const bk15 = useBackup1215T()
  const router = useRouter()
  const userId = useAuthStore((s) => s.userId) ?? ''
  const bk = useBackupStore()
  const [pwdSet, setPwdSet] = useState<boolean | null>(null)
  const [pwdModal, setPwdModal] = useState(false)
  const [recovery, setRecovery] = useState<string | null>(null)
  const [freqOpen, setFreqOpen] = useState(false)
  const [driveLinked, setDriveLinked] = useState<boolean | null>(null)
  const [driveEmail, setDriveEmail] = useState<string | null>(null)
  const [bgAvailable, setBgAvailable] = useState<boolean | null>(null)
  const [localLoaded, setLocalLoaded] = useState<{ uri: string; info: { latest: string | null; count: number; mediaCount: number } | null } | null>(null)
  const localInfo = bk.localFolderUri && localLoaded?.uri === bk.localFolderUri ? localLoaded.info : null
  const [busyLink, setBusyLink] = useState(false)

  // 15 Dec (owner): new backups go to the user's Google Drive and/or a folder on this phone - never ExiWave cloud.
  const info = useQuery({ queryKey: ['backup', 'info', 'drive'], queryFn: async () => (await currentTarget()).info(), enabled: driveLinked === true, staleTime: 30_000, retry: false })
  // An older backup left in ExiWave cloud: can still be restored or deleted, never added to.
  const oldCloud = useQuery({ queryKey: ['backup', 'old-exiwave'], queryFn: oldExiwaveBackup, staleTime: 60_000, retry: false })

  const refreshLinks = useCallback(async () => {
    setDriveLinked(await isGoogleDriveLinked()); setDriveEmail(await googleDriveAccount())
  }, [])
  useEffect(() => { void hasBackupPassword(userId).then(setPwdSet) }, [userId])
  useEffect(() => {
    void isGoogleDriveLinked().then(setDriveLinked); void googleDriveAccount().then(setDriveEmail)
    void backgroundBackupAvailable().then(setBgAvailable)
  }, [])
  useEffect(() => {
    const uri = bk.localFolderUri
    if (!uri) return
    void localBackupInfo(uri).then((info) => setLocalLoaded({ uri, info })).catch(() => setLocalLoaded({ uri, info: null }))
  }, [bk.localFolderUri, bk.lastLocalBackupAt])

  async function backupNow() {
    if (!pwdSet) { setPwdModal(true); return }
    if (!driveLinked && !bk.localFolderUri) { askWhere(); return }
    try { await runBackup(userId); info.refetch() }
    catch (e) { Alert.alert(tr('backup.failed'), e instanceof Error ? e.message : tr('common.tryAgainLater')) }
  }
  async function localBackupNow() {
    if (!pwdSet) { setPwdModal(true); return }
    try { await runLocalBackup(userId) } catch (e) { Alert.alert(tr('backup.localFailed'), e instanceof Error ? e.message : tr('common.tryAgainLater')) }
  }
  async function chooseFolder() {
    try { const uri = await pickLocalBackupFolder(); if (uri) bk.setLocalFolderUri(uri) }
    catch (e) { Alert.alert(tr('backup.folderPickerFailed'), e instanceof Error ? e.message : '') }
  }
  async function linkDrive() {
    setBusyLink(true)
    try { await linkGoogleDrive(); await refreshLinks(); bk.setDestination('drive'); info.refetch() }
    catch (e) { Alert.alert('Google Drive', e instanceof Error ? e.message : tr('backup.driveLinkFailed')) }
    finally { setBusyLink(false) }
  }
  function unlinkDrive() {
    Alert.alert(tr('backup.unlinkQ'), bk15('bk15.unlinkHint'), [
      { text: tr('common.cancel'), style: 'cancel' },
      { text: tr('backup.unlink'), style: 'destructive', onPress: async () => { await unlinkGoogleDrive(); await refreshLinks() } }
    ])
  }
  /** Nowhere chosen yet: a folder on this phone, Google Drive, or both. */
  function askWhere() {
    Alert.alert(bk15('bk15.nowhere'), bk15('bk15.nowhereHint'), [
      { text: tr('common.cancel'), style: 'cancel' },
      ...(driveConfigured ? [{ text: bk15('bk15.pickDrive'), onPress: () => void linkDrive() }] : []),
      ...(isLocalBackupSupported() ? [{ text: bk15('bk15.pickFolder'), onPress: () => void chooseFolder() }] : [])
    ])
  }
  function confirmDeleteOld() {
    Alert.alert(tr('backup.deleteQ'), tr('backup.deleteHint'), [
      { text: tr('common.cancel'), style: 'cancel' },
      { text: tr('common.delete'), style: 'destructive', onPress: async () => { try { await deleteOldExiwaveBackup(); void oldCloud.refetch() } catch (e) { Alert.alert(tr('group.couldNotDelete'), e instanceof Error ? e.message : '') } } }
    ])
  }
  async function showRecovery() { const k = await recoveryKeyString(userId); if (k) setRecovery(k) }
  function confirmDelete() {
    Alert.alert(tr('backup.deleteQ'), tr('backup.deleteHint'), [
      { text: tr('common.cancel'), style: 'cancel' },
      { text: tr('common.delete'), style: 'destructive', onPress: async () => { try { await deleteCloudBackup(); info.refetch() } catch (e) { Alert.alert(tr('group.couldNotDelete'), e instanceof Error ? e.message : '') } } }
    ])
  }

  const freq = FREQ_KEY[bk.frequency]
  const prog = bk.progress
  const progressLabel = prog
    ? prog.phase === 'messages' ? tr('backup.prog.messages')
      : prog.phase === 'media' ? `${tr('backup.prog.media')} ${prog.done}/${prog.total}`
        : prog.phase === 'local' ? `${tr('backup.prog.local')} ${prog.done}/${prog.total}`
          : prog.phase === 'restore-messages' ? tr('backup.prog.restoreMessages') : `${tr('backup.prog.restoreMedia')} ${prog.done}/${prog.total}`
    : null
  const driveConfigured = isGoogleDriveConfigured()
  const destLabel = driveLinked ? `Google Drive${driveEmail ? ` (${driveEmail})` : ''}` : bk.localFolderUri ? bk15('bk15.onlyFolder') : bk15('bk15.driveOff')

  // 3 Dec: after a reinstall this phone's own record is empty while the cloud still has a backup — the title said
  // "No cloud backup yet" right above "ExiWave cloud: 817 B". Show the newer of the two.
  const lastBackup = newestBackupAt(newestBackupAt(bk.lastBackupAt, info.data?.exists ? info.data.updatedAt : null), bk.lastLocalBackupAt)

  return (
    <Screen>
      <Header title={tr('backup.title')} onBack={() => router.back()} />
      <ScrollView contentContainerStyle={{ padding: t.spacing.lg, gap: t.spacing.md }}>
        <Txt muted size="sm">{bk15('bk15.intro')}</Txt>

        {/* Status + back up now */}
        <Card style={{ gap: 10 }}>
          <Row gap={12}>
            <SettingTile icon="cloud-upload" size={44} iconSize={22} />
            <View style={{ flex: 1 }}>
              <Txt weight="700">{lastBackup ? `${tr('backup.last')} ${shortDate(lastBackup)}` : tr('backup.none')}</Txt>
              <Txt size="sm" muted>
                {!driveLinked ? destLabel : info.data?.exists ? `${destLabel}: ${humanSize(info.data.sizeBytes + info.data.mediaBytes)} · ${info.data.mediaCount} ${tr('backup.mediaFiles')}` : info.isError ? `${destLabel}: ${tr('backup.couldNotCheck')}` : `${destLabel}: ${tr('backup.nothingYet')}`}
              </Txt>
            </View>
          </Row>
          {bk.running && <Row gap={10}><ActivityIndicator color={t.colors.primary} /><Txt size="sm" muted style={{ flex: 1 }}>{progressLabel}</Txt></Row>}
          {!!bk.lastError && !bk.running && <Txt size="sm" color={t.colors.danger}>{bk.lastError}</Txt>}
          <Button title={bk.running ? tr('backup.working') : tr('backup.now')} variant="gradient" disabled={bk.running} onPress={backupNow} />
        </Card>

        {/* Schedule */}
        <Card style={{ padding: 0, overflow: 'hidden' }}>
          <Pressable onPress={() => setFreqOpen(true)} style={({ pressed }) => [{ padding: t.spacing.md }, pressed && { backgroundColor: t.colors.surfaceAlt }]}>
            <Row>
              <Ionicons name="time-outline" size={20} color={t.colors.textMuted} />
              <View style={{ flex: 1, marginLeft: 12 }}>
                <Txt weight="600">{bk15('bk15.toDrive')}</Txt>
                <Txt size="sm" muted>{tr(freq.label)}</Txt>
              </View>
              <Ionicons name="chevron-forward" size={18} color={t.colors.textFaint} />
            </Row>
          </Pressable>
          <Divider />
          <Row style={{ padding: t.spacing.md }}>
            <Ionicons name="videocam-outline" size={20} color={t.colors.textMuted} />
            <View style={{ flex: 1, marginLeft: 12 }}><Txt weight="600">{tr('backup.includeVideos')}</Txt><Txt size="sm" muted>{tr('backup.includeVideosHint')}</Txt></View>
            <Switch accessibilityLabel={tr('backup.includeVideos')} value={bk.includeVideos} onValueChange={bk.setIncludeVideos} trackColor={{ true: t.colors.primary }} />
          </Row>
          <Divider />
          <Row style={{ padding: t.spacing.md }}>
            <Ionicons name={bgAvailable ? 'moon-outline' : 'sunny-outline'} size={20} color={t.colors.textMuted} />
            <Txt size="sm" muted style={{ flex: 1, marginLeft: 12 }}>
              {bk.frequency === 'manual' ? tr('backup.autoOff')
                : bgAvailable === false ? tr('backup.bgRestricted')
                  : tr('backup.bgOn')}
            </Txt>
          </Row>
        </Card>

        {/* Destination */}
        <Txt weight="700" muted size="sm">{bk15('bk15.whereHeader')}</Txt>
        <Card style={{ padding: 0, overflow: 'hidden' }}>
          <DestRow icon="logo-google" label="Google Drive"
            hint={!driveConfigured ? bk15('bk15.driveNeedsSetup') : driveLinked ? (driveEmail ?? tr('backup.linked')) : tr('backup.linkGoogle')}
            selected={!!driveLinked} disabled={!driveConfigured} busy={busyLink} onPress={() => { if (!driveLinked) void linkDrive() }} />
          {driveLinked && <>
            <Divider />
            <Pressable onPress={unlinkDrive} style={({ pressed }) => [{ padding: t.spacing.md }, pressed && { backgroundColor: t.colors.surfaceAlt }]}>
              <Row><Ionicons name="unlink-outline" size={20} color={t.colors.danger} /><Txt weight="600" color={t.colors.danger} style={{ marginLeft: 12 }}>{tr('backup.unlinkDrive')}</Txt></Row>
            </Pressable>
          </>}
        </Card>

        {/* Local copy on the phone */}
        <Txt weight="700" muted size="sm">{tr('backup.localHeader')}</Txt>
        <Card style={{ padding: 0, overflow: 'hidden' }}>
          {!isLocalBackupSupported() ? (
            <Txt muted size="sm" style={{ padding: t.spacing.md }}>{tr('backup.localUnsupported')}</Txt>
          ) : !bk.localFolderUri ? (
            <Pressable onPress={chooseFolder} style={({ pressed }) => [{ padding: t.spacing.md }, pressed && { backgroundColor: t.colors.surfaceAlt }]}>
              <Row>
                <Ionicons name="folder-open-outline" size={20} color={FEATURE.chats} />
                <View style={{ flex: 1, marginLeft: 12 }}>
                  <Txt weight="600" color={FEATURE.chats}>{tr('backup.chooseFolder')}</Txt>
                  <Txt size="sm" muted>{tr('backup.chooseFolderHint')}</Txt>
                </View>
              </Row>
            </Pressable>
          ) : (<>
            <View style={{ padding: t.spacing.md }}>
              <Row>
                <Ionicons name="folder-outline" size={20} color={t.colors.textMuted} />
                <View style={{ flex: 1, marginLeft: 12 }}>
                  <Txt weight="600">{tr('backup.dailyOn')}</Txt>
                  <Txt size="sm" muted>{localInfo?.latest ? `${tr('backup.latest')} ${localInfo.latest} · ${localInfo.count} ${tr('backup.copies')} · ${localInfo.mediaCount} ${tr('backup.mediaFiles')}` : tr('backup.noCopy')}</Txt>
                </View>
              </Row>
            </View>
            <Divider />
            <Pressable onPress={localBackupNow} disabled={bk.running} style={({ pressed }) => [{ padding: t.spacing.md }, pressed && { backgroundColor: t.colors.surfaceAlt }]}>
              <Row><Ionicons name="save-outline" size={20} color={FEATURE.chats} /><Txt weight="600" color={FEATURE.chats} style={{ marginLeft: 12 }}>{tr('backup.toFolderNow')}</Txt></Row>
            </Pressable>
            <Divider />
            <Pressable onPress={chooseFolder} style={({ pressed }) => [{ padding: t.spacing.md }, pressed && { backgroundColor: t.colors.surfaceAlt }]}>
              <Row><Ionicons name="swap-horizontal-outline" size={20} color={t.colors.textMuted} /><Txt weight="600" style={{ marginLeft: 12 }}>{tr('backup.changeFolder')}</Txt></Row>
            </Pressable>
            <Divider />
            <Pressable onPress={() => bk.setLocalFolderUri(null)} style={({ pressed }) => [{ padding: t.spacing.md }, pressed && { backgroundColor: t.colors.surfaceAlt }]}>
              <Row><Ionicons name="close-circle-outline" size={20} color={t.colors.danger} /><Txt weight="600" color={t.colors.danger} style={{ marginLeft: 12 }}>{tr('backup.localOff')}</Txt></Row>
            </Pressable>
          </>)}
        </Card>

        {/* Encryption */}
        <Txt weight="700" muted size="sm">{tr('backup.encHeader')}</Txt>
        <Card style={{ padding: 0, overflow: 'hidden' }}>
          <Pressable onPress={() => setPwdModal(true)} style={({ pressed }) => [{ padding: t.spacing.md }, pressed && { backgroundColor: t.colors.surfaceAlt }]}>
            <Row>
              <Ionicons name="key-outline" size={20} color={t.colors.textMuted} />
              <View style={{ flex: 1, marginLeft: 12 }}>
                <Txt weight="600">{pwdSet ? tr('backup.changePwd') : tr('backup.setPwd')}</Txt>
                <Txt size="sm" muted>{pwdSet ? tr('backup.pwdSetHint') : tr('backup.pwdNeeded')}</Txt>
              </View>
              {pwdSet === null ? <ActivityIndicator size="small" /> : <Ionicons name={pwdSet ? 'checkmark-circle' : 'alert-circle'} size={20} color={pwdSet ? FEATURE.calls : t.colors.danger} />}
            </Row>
          </Pressable>
          {pwdSet && <>
            <Divider />
            <Pressable onPress={showRecovery} style={({ pressed }) => [{ padding: t.spacing.md }, pressed && { backgroundColor: t.colors.surfaceAlt }]}>
              <Row><Ionicons name="shield-checkmark-outline" size={20} color={t.colors.textMuted} /><Txt weight="600" style={{ flex: 1, marginLeft: 12 }}>{tr('backup.showKey')}</Txt><Ionicons name="chevron-forward" size={18} color={t.colors.textFaint} /></Row>
            </Pressable>
          </>}
        </Card>

        {/* Restore / delete */}
        <Txt weight="700" muted size="sm">{tr('backup.restoreHeader')}</Txt>
        <Card style={{ padding: 0, overflow: 'hidden' }}>
          {driveLinked && <>
          <Pressable onPress={() => router.push({ pathname: '/restore', params: { source: 'drive' } })} style={({ pressed }) => [{ padding: t.spacing.md }, pressed && { backgroundColor: t.colors.surfaceAlt }]}>
            <Row style={{ alignItems: 'flex-start' }}>
              <Ionicons name="cloud-download-outline" size={20} color={FEATURE.chats} style={{ marginTop: 1 }} />
              <View style={{ flex: 1, marginLeft: 12 }}>
                <Txt weight="600" color={FEATURE.chats} numberOfLines={1}>{tr('backup.restoreFrom')} Google Drive</Txt>
                {!!driveEmail && <Txt size="sm" muted numberOfLines={1}>{driveEmail}</Txt>}
                <Txt size="sm" muted>{info.data?.exists ? `${tr('backup.from')} ${shortDate(info.data.updatedAt)} · ${humanSize(info.data.sizeBytes + info.data.mediaBytes)}` : tr('backup.noneThere')}</Txt>
              </View>
            </Row>
          </Pressable>
          </>}
          {isLocalBackupSupported() && <>
            {driveLinked && <Divider />}
            <Pressable onPress={() => router.push({ pathname: '/restore', params: { local: '1' } })} style={({ pressed }) => [{ padding: t.spacing.md }, pressed && { backgroundColor: t.colors.surfaceAlt }]}>
              <Row><Ionicons name="folder-open-outline" size={20} color={FEATURE.chats} /><Txt weight="600" color={FEATURE.chats} style={{ marginLeft: 12 }}>{tr('backup.restoreLocal')}</Txt></Row>
            </Pressable>
          </>}
          {driveLinked && info.data?.exists && <>
            <Divider />
            <Pressable onPress={confirmDelete} style={({ pressed }) => [{ padding: t.spacing.md }, pressed && { backgroundColor: t.colors.surfaceAlt }]}>
              {/* 29 Dec (tester row 43): the e-mail wrapped under the icon and broke the row - title on one line, the
                  Drive account on its own line below it, both in a text column beside the icon. */}
              <Row style={{ alignItems: 'flex-start' }}>
                <Ionicons name="trash-outline" size={20} color={t.colors.danger} style={{ marginTop: 1 }} />
                <View style={{ flex: 1, marginLeft: 12 }}>
                  <Txt weight="600" color={t.colors.danger} numberOfLines={1}>{tr('backup.deleteIn')} Google Drive</Txt>
                  {!!driveEmail && <Txt size="sm" muted numberOfLines={1}>{driveEmail}</Txt>}
                </View>
              </Row>
            </Pressable>
          </>}
        </Card>

        {oldCloud.data && <>
          <Txt weight="700" muted size="sm">{bk15('bk15.oldCloud').toUpperCase()}</Txt>
          <Card style={{ padding: 0, overflow: 'hidden' }}>
            <Txt size="sm" muted style={{ padding: t.spacing.md, paddingBottom: 0 }}>{bk15('bk15.oldCloudHint')} {`${tr('backup.from')} ${shortDate(oldCloud.data.updatedAt)} · ${humanSize(oldCloud.data.sizeBytes + oldCloud.data.mediaBytes)}`}</Txt>
            <Pressable onPress={() => router.push({ pathname: '/restore', params: { source: 'exiwave' } })} style={({ pressed }) => [{ padding: t.spacing.md }, pressed && { backgroundColor: t.colors.surfaceAlt }]}>
              <Row><Ionicons name="cloud-download-outline" size={20} color={FEATURE.chats} /><Txt weight="600" color={FEATURE.chats} style={{ marginLeft: 12 }}>{tr('backup.restoreFrom')} {tr('backup.exiCloud')}</Txt></Row>
            </Pressable>
            <Divider />
            <Pressable onPress={confirmDeleteOld} style={({ pressed }) => [{ padding: t.spacing.md }, pressed && { backgroundColor: t.colors.surfaceAlt }]}>
              <Row><Ionicons name="trash-outline" size={20} color={t.colors.danger} /><Txt weight="600" color={t.colors.danger} style={{ marginLeft: 12 }}>{bk15('bk15.deleteOld')}</Txt></Row>
            </Pressable>
          </Card>
        </>}

        <Txt faint size="xs" style={{ textAlign: 'center', paddingHorizontal: 12 }}>{tr('backup.footer')}</Txt>
      </ScrollView>

      <FrequencyModal visible={freqOpen} current={bk.frequency} onClose={() => setFreqOpen(false)} onPick={(f) => { bk.setFrequency(f); setFreqOpen(false); void syncBackgroundBackupRegistration() }} />
      <PasswordModal visible={pwdModal} changing={!!pwdSet} onClose={() => setPwdModal(false)}
        onSave={async (pwd) => {
          const first = !pwdSet
          const key = await setBackupPassword(userId, pwd); setPwdSet(true); setPwdModal(false); setRecovery(key)
          // First password = first backup right away (don't wait for tomorrow's schedule): reinstalling then gets everything back.
          if (first) void runBackup(userId).then(() => info.refetch()).catch(() => { /* shown via lastError */ })
        }} />
      <RecoveryModal keyText={recovery} onClose={() => setRecovery(null)} />
    </Screen>
  )
}

function DestRow({ icon, label, hint, selected, disabled, busy, onPress }: { icon: keyof typeof Ionicons.glyphMap; label: string; hint: string; selected: boolean; disabled?: boolean; busy?: boolean; onPress: () => void }) {
  const t = useTheme()
  return (
    <Pressable onPress={onPress} disabled={disabled || busy} style={({ pressed }) => [{ padding: t.spacing.md, opacity: disabled ? 0.5 : 1 }, pressed && { backgroundColor: t.colors.surfaceAlt }]}>
      <Row>
        <Ionicons name={icon} size={20} color={t.colors.textMuted} />
        <View style={{ flex: 1, marginLeft: 12 }}><Txt weight="600">{label}</Txt><Txt size="sm" muted>{hint}</Txt></View>
        {busy ? <ActivityIndicator size="small" color={FEATURE.chats} /> : <Ionicons name={selected ? 'checkmark-circle' : 'ellipse-outline'} size={22} color={selected ? FEATURE.chats : t.colors.textFaint} />}
      </Row>
    </Pressable>
  )
}

function FrequencyModal({ visible, current, onClose, onPick }: { visible: boolean; current: BackupFrequency; onClose: () => void; onPick: (f: BackupFrequency) => void }) {
  const t = useTheme()
  const tr = useT()
  const bk15 = useBackup1215T()
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable onPress={onClose} style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.4)', justifyContent: 'flex-end' }}>
        <Pressable onPress={() => {}} style={{ backgroundColor: t.colors.bg, borderTopLeftRadius: 20, borderTopRightRadius: 20, paddingBottom: 28, paddingTop: 10 }}>
          <View style={{ alignSelf: 'center', width: 36, height: 4, borderRadius: 2, backgroundColor: t.colors.border, marginBottom: 10 }} />
          <Txt weight="800" size="lg" style={{ paddingHorizontal: t.spacing.lg, paddingBottom: 8 }}>{bk15('bk15.toDrive')}</Txt>
          {FREQUENCIES.map((f) => (
            <Pressable key={f.value} onPress={() => onPick(f.value)} style={({ pressed }) => [{ paddingHorizontal: t.spacing.lg, paddingVertical: 13 }, pressed && { backgroundColor: t.colors.surfaceAlt }]}>
              <Row gap={12}>
                <View style={{ flex: 1 }}><Txt weight="600">{tr(FREQ_KEY[f.value].label)}</Txt><Txt size="sm" muted>{tr(FREQ_KEY[f.value].hint)}</Txt></View>
                <Ionicons name={current === f.value ? 'checkmark-circle' : 'ellipse-outline'} size={22} color={current === f.value ? FEATURE.chats : t.colors.textFaint} />
              </Row>
            </Pressable>
          ))}
        </Pressable>
      </Pressable>
    </Modal>
  )
}

function PasswordModal({ visible, changing, onClose, onSave }: { visible: boolean; changing: boolean; onClose: () => void; onSave: (pwd: string) => Promise<void> }) {
  const t = useTheme()
  const tr = useT()
  const [a, setA] = useState('')
  const [b, setB] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose} onShow={() => { setA(''); setB(''); setErr(null) }}>
      <Screen padded>
        <Row style={{ paddingVertical: t.spacing.md }}><Txt size="xl" weight="800" style={{ flex: 1 }}>{changing ? tr('backup.changePwd') : tr('backup.setPwd')}</Txt><IconButton name="close" onPress={onClose} /></Row>
        <Txt muted>{tr('backup.pwdIntro')}</Txt>
        <Field label={tr('backup.password')} value={a} onChangeText={setA} secureTextEntry autoFocus style={{ marginTop: t.spacing.md }} />
        <Field label={tr('backup.confirmPassword')} value={b} onChangeText={setB} secureTextEntry style={{ marginTop: t.spacing.md }} />
        {err && <Txt color={t.colors.danger} size="sm" style={{ marginTop: 8 }}>{err}</Txt>}
        <Button title={tr('common.save')} variant="gradient" style={{ marginTop: t.spacing.lg }} loading={busy} disabled={a.length < 6 || a !== b}
          onPress={async () => { setBusy(true); setErr(null); try { await onSave(a) } catch (e) { setErr(e instanceof Error ? e.message : tr('backup.couldNotSave')) } finally { setBusy(false) } }} />
        {a.length > 0 && a.length < 6 && <Txt size="xs" muted style={{ marginTop: 6 }}>{tr('backup.min6')}</Txt>}
        {b.length > 0 && a !== b && <Txt size="xs" muted style={{ marginTop: 6 }}>{tr('backup.mismatch')}</Txt>}
      </Screen>
    </Modal>
  )
}

function RecoveryModal({ keyText, onClose }: { keyText: string | null; onClose: () => void }) {
  const t = useTheme()
  const tr = useT()
  return (
    <Modal visible={!!keyText} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <Screen padded>
        <Row style={{ paddingVertical: t.spacing.md }}><Txt size="xl" weight="800" style={{ flex: 1 }}>{tr('backup.yourKey')}</Txt><IconButton name="close" onPress={onClose} /></Row>
        <Txt muted>{tr('backup.keyIntro')}</Txt>
        <Card style={{ marginTop: t.spacing.lg }}>
          <Txt weight="700" style={{ fontFamily: 'monospace', fontSize: 16, lineHeight: 26, letterSpacing: 1 }}>{keyText}</Txt>
        </Card>
        <Button title={tr('backup.saveKey')} style={{ marginTop: t.spacing.md }} onPress={async () => { if (keyText) { try { await Share.share({ message: `${tr('backup.keyShare')}\n${keyText}` }) } catch { /* dismissed */ } } }} />
        <Button title={tr('backup.savedIt')} variant="gradient" style={{ marginTop: t.spacing.sm }} onPress={onClose} />
      </Screen>
    </Modal>
  )
}
