import { View, Switch, Alert, Pressable, Linking } from 'react-native'
import { useSec1228T } from '../../core/i18n/extra/sec1228'
import * as WebBrowser from 'expo-web-browser'
import { useSecT } from '../../core/i18n/extra/security1203'
import { useS4T } from '../../core/i18n/extra/sip1204'
import { useRouter } from 'expo-router'
import { useQuery } from '@tanstack/react-query'
import { Ionicons } from '@expo/vector-icons'
import { Txt, Row } from '../../ui/components'
import { useTheme } from '../../ui/theme'
import { useParT, parNow } from '../../core/i18n/extra/parity'
import { useBizT } from '../../core/i18n/extra/business'
import { useR8T } from '../../core/i18n/extra/round8more'
import { useCvT } from '../../core/i18n/extra/communityx'
import { shareAccountInfo } from '../chat/exportChat'
import { APP_CONFIG } from '../../core/config'
import { usersApi } from '../../modules/users'
import { verificationApi } from '../../modules/circles'
import { useAppPrefs, LANGUAGES } from '../../core/prefs/appPrefs'
import { useT, fill } from '../../core/i18n'
import { longDate } from '../../shared/time'
import type { SettingsHubKey } from '../../core/i18n/extra/settingsHub'
import { useCaT } from '../../core/i18n/extra/channelAdmin1203'
import { useGuardT } from '../../core/i18n/extra/guard1204'
import { useStaffRole } from '../admin/AdminUi'
import { useO4T } from '../../core/i18n/extra/owner1204'
import { useHpT } from '../../core/i18n/extra/help1223'

/**
 * Settings → Settings, split into a few categories (2 Dec): the screen lists the categories like the Settings
 * tab (tile, title, one-line summary); each opens its own page with the same rows as before. Nothing removed.
 */
export type SettingsSectionId = 'general' | 'chats' | 'account' | 'storage' | 'help'

export const SETTINGS_SECTIONS: { id: SettingsSectionId; title: SettingsHubKey; sub: SettingsHubKey; icon: keyof typeof Ionicons.glyphMap; color: string }[] = [
  { id: 'general', title: 'sh.general', sub: 'sh.general.sub', icon: 'options', color: '#8B5CF6' },
  { id: 'chats', title: 'sh.chats', sub: 'sh.chats.sub', icon: 'chatbubbles', color: '#22C55E' },
  { id: 'account', title: 'sh.account', sub: 'sh.account.sub', icon: 'person', color: '#3B82F6' },
  { id: 'storage', title: 'sh.storage', sub: 'sh.storage.sub', icon: 'cloud-upload', color: '#F59E0B' },
  { id: 'help', title: 'sh.help', sub: 'sh.help.sub', icon: 'help-circle', color: '#64748B' }
]

export function isSettingsSection(v: unknown): v is SettingsSectionId {
  return typeof v === 'string' && SETTINGS_SECTIONS.some((s) => s.id === v)
}

/** Small tinted icon square used on every row. */
function Tile({ icon, danger }: { icon: keyof typeof Ionicons.glyphMap; danger?: boolean }) {
  const t = useTheme()
  const c = danger ? t.colors.danger : t.colors.primary
  return (
    <View style={{ width: 38, height: 38, borderRadius: 11, backgroundColor: c + '1F', alignItems: 'center', justifyContent: 'center' }}>
      <Ionicons name={icon} size={19} color={c} />
    </View>
  )
}

export function Sep() {
  const t = useTheme()
  return <View style={{ height: 1, marginLeft: 66, backgroundColor: t.colors.border }} />
}

export function NavItem({ icon, label, value, onPress, danger }: { icon: keyof typeof Ionicons.glyphMap; label: string; value?: string; onPress: () => void; danger?: boolean }) {
  const t = useTheme()
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={value ? `${label}, ${value}` : label}
      style={({ pressed }) => [{ paddingHorizontal: 14, paddingVertical: 12 }, pressed && { backgroundColor: t.colors.surfaceAlt }]}>
      <Row gap={14}>
        <Tile icon={icon} danger={danger} />
        <Txt weight="600" color={danger ? t.colors.danger : undefined} style={{ flex: 1 }}>{label}</Txt>
        {!!value && <Txt size="sm" muted numberOfLines={1} style={{ maxWidth: 140 }}>{value}</Txt>}
        {!danger && <Ionicons name="chevron-forward" size={18} color={t.colors.textFaint} />}
      </Row>
    </Pressable>
  )
}

export function ToggleItem({ icon, label, hint, value, onChange }: { icon: keyof typeof Ionicons.glyphMap; label: string; hint?: string; value: boolean; onChange: (v: boolean) => void }) {
  const t = useTheme()
  return (
    <View style={{ paddingHorizontal: 14, paddingVertical: 12 }}>
      <Row gap={14}>
        <Tile icon={icon} />
        <View style={{ flex: 1 }}>
          <Txt weight="600">{label}</Txt>
          {!!hint && <Txt size="xs" muted style={{ marginTop: 2 }}>{hint}</Txt>}
        </View>
        <Switch accessibilityLabel={label} value={value} onValueChange={onChange} trackColor={{ true: t.colors.primary }} />
      </Row>
    </View>
  )
}

/** The rows of one category (the same rows Settings → Settings had before the split). */
export function SectionBody({ id }: { id: SettingsSectionId }) {
  const t = useTheme()
  const router = useRouter()
  const tr = useT()
  const par = useParT()
  const sec = useSecT()
  const s4 = useS4T()
  const o4 = useO4T()
  const hp = useHpT()
  const bizT = useBizT()
  const r8 = useR8T()
  const cv = useCvT()
  const ca = useCaT()
  const g = useGuardT()
  const staff = useStaffRole()
  const reviewer = useQuery({ queryKey: ['verification', 'roles'], queryFn: verificationApi.roles, staleTime: 10 * 60_000, retry: false, enabled: id === 'account' })
  const gamesEnabled = useAppPrefs((s) => s.gamesEnabled)
  const showHomeGreeting = useAppPrefs((s) => s.showHomeGreeting)
  const setShowHomeGreeting = useAppPrefs((s) => s.setShowHomeGreeting)
  const showBirthdayWishes = useAppPrefs((s) => s.showBirthdayWishes)
  const setShowBirthdayWishes = useAppPrefs((s) => s.setShowBirthdayWishes)
  const hiddenGreetingSlots = useAppPrefs((s) => s.hiddenGreetingSlots)
  const toggleGreetingSlot = useAppPrefs((s) => s.toggleGreetingSlot)
  const saveToGallery = useAppPrefs((s) => s.saveToGallery)
  const setSaveToGallery = useAppPrefs((s) => s.setSaveToGallery)
  const blockScreenshots = useAppPrefs((s) => s.blockScreenshots)
  const setBlockScreenshots = useAppPrefs((s) => s.setBlockScreenshots)
  const showSecurityNotices = useAppPrefs((s) => s.showSecurityNotices)
  const setShowSecurityNotices = useAppPrefs((s) => s.setShowSecurityNotices)
  const sec28 = useSec1228T()
  const themeMode = useAppPrefs((s) => s.themeMode)
  const colorStyle = useAppPrefs((s) => s.colorStyle)
  const professionalMode = useAppPrefs((s) => s.professionalMode)
  const setGames = useAppPrefs((s) => s.setGames)
  const setProfessionalMode = useAppPrefs((s) => s.setProfessionalMode)
  const language = useAppPrefs((s) => s.language)
  const langLabel = LANGUAGES.find((l) => l.code === language)?.label ?? 'English'

  async function exportData() {
    try { await shareAccountInfo(await usersApi.exportData()) }
    catch (e) { Alert.alert(tr('settings.export.title'), e instanceof Error ? e.message : '') }
  }
  function deleteAccount() {
    Alert.alert(tr('settings.deleteQ'), tr('settings.deleteBody'), [
      { text: tr('common.cancel'), style: 'cancel' },
      { text: tr('common.delete'), style: 'destructive', onPress: async () => { const r = await usersApi.requestDeletion(); Alert.alert(tr('settings.deleteScheduled'), fill(tr('settings.deleteScheduledBody'), { date: longDate(r.purgeAfter) })) } }
    ])
  }

  switch (id) {
    case 'general':
      return (
        <>
          <ToggleItem icon="game-controller" label={tr('settings.gamesEntertainment')} value={gamesEnabled} onChange={setGames} />
          <Sep />
          <ToggleItem icon="briefcase" label={tr('settings.professionalMode')} hint={tr('settings.professionalModeHint')} value={professionalMode} onChange={setProfessionalMode} />
          <Sep />
          <NavItem icon="color-palette" label={tr('settings.appearance')} value={colorStyle === 'classic' ? `${parNow('par.ap.classic')} · ${tr(themeMode === 'dark' ? 'appearance.dark' : themeMode === 'light' ? 'appearance.light' : 'appearance.system')}` : parNow('par.ap.neon').replace(/\s*\(.*\)$/, '')} onPress={() => router.push('/settings/appearance')} />
          <Sep />
          <NavItem icon="language" label={tr('settings.language')} value={langLabel} onPress={() => router.push('/settings/language')} />
          <Sep />
          <NavItem icon="happy-outline" label={r8('r8.sk.title')} onPress={() => router.push('/stickers' as never)} />
        </>
      )
    case 'chats':
      return (
        <>
          {/* 14 Dec (owner): the default message timer is only in Privacy now (it was here too, TC-257). */}
          <ToggleItem icon="images" label={tr('settings.saveMedia')} hint={tr('settings.saveMediaHint')} value={saveToGallery} onChange={setSaveToGallery} />
          <Sep />
          <NavItem icon="download" label={par('par.ad.title')} onPress={() => router.push('/settings/media' as never)} />
          <Sep />
          <ToggleItem icon="eye-off" label={tr('settings.blockScreenshots')} hint={tr('settings.blockScreenshotsHint')} value={blockScreenshots} onChange={setBlockScreenshots} />
          <Sep />
          <ToggleItem icon="shield-checkmark-outline" label={sec28('sec.show')} hint={sec28('sec.show.sub')} value={showSecurityNotices} onChange={setShowSecurityNotices} />
        </>
      )
    case 'account':
      return (
        <>
          <ToggleItem icon="sparkles" label={tr('settings.showHomeGreeting')} hint={tr('settings.showHomeGreetingHint')} value={showHomeGreeting} onChange={setShowHomeGreeting} />
          <Sep />
          {/* 8 Dec (owner): "i cant find the toggle for wishes on top" - the birthday strip had no on/off at all. */}
          <ToggleItem icon="gift" label={tr('settings.showBirthdayWishes')} hint={tr('settings.showBirthdayWishesHint')} value={showBirthdayWishes} onChange={setShowBirthdayWishes} />
          {/* 8 Dec (owner): "toggle to turn on/off of good mrng, night and afternoon if user want" -
              per-time-of-day control, so e.g. "good night" can stay off while the others stay on. */}
          {showHomeGreeting && (
            <View style={{ paddingHorizontal: 14, paddingBottom: 12, flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              {(['morning', 'afternoon', 'evening', 'night'] as const).map((slot) => {
                const on = !hiddenGreetingSlots.includes(slot)
                return (
                  <Pressable key={slot} onPress={() => toggleGreetingSlot(slot)} accessibilityRole="switch" accessibilityState={{ checked: on }}
                    style={{ paddingHorizontal: 12, paddingVertical: 7, borderRadius: 14, backgroundColor: on ? t.colors.primary + '22' : t.colors.surfaceAlt, borderWidth: 1, borderColor: on ? t.colors.primary : t.colors.border }}>
                    <Txt size="sm" weight="600" color={on ? t.colors.primary : t.colors.textMuted}>{tr(`home.greet.${slot}` as const)}</Txt>
                  </Pressable>
                )
              })}
            </View>
          )}
          {/* 21 Dec (tester row 12): Edit profile left the Account page — the profile card at the top of Settings opens it. */}
          {reviewer.data?.reviewer && <><Sep /><NavItem icon="shield-checkmark" label={cv('cv.review')} onPress={() => { void Linking.openURL(APP_CONFIG.reviewUrl) }} /></>}
          {reviewer.data?.reviewer && <><Sep /><NavItem icon="radio-outline" label={ca('ca.review.row')} onPress={() => router.push('/admin/channel-verification' as never)} /></>}
          {!!staff.data && <><Sep /><NavItem icon="speedometer-outline" label={g('sc.admin')} onPress={() => router.push('/admin/security' as never)} /></>}
          <Sep />
          {/* 21 Dec (tester row 13): Username moved into Edit Profile (below Name). */}
          <NavItem icon="swap-horizontal" label={par('par.cn.title')} onPress={() => router.push('/settings/change-number' as never)} />
          <Sep />
          <NavItem icon="people-circle-outline" label={par('par.acc.title')} onPress={() => router.push('/settings/accounts' as never)} />
          <Sep />
          <NavItem icon="finger-print" label={par('par.pk.title')} onPress={() => router.push('/settings/passkeys' as never)} />
          <Sep />
          <NavItem icon="shield-checkmark-outline" label={s4('s4.sc.menu')} onPress={() => router.push('/settings/security-center' as never)} />
          <Sep />
          <NavItem icon="log-in-outline" label={sec('sec.logins.title')} onPress={() => router.push('/settings/login-activity' as never)} />
          <Sep />
          <NavItem icon="home-outline" label={sec('sec.addr.title')} onPress={() => router.push('/settings/address' as never)} />
          <Sep />
          <NavItem icon="trash-outline" danger label={tr('settings.deleteAccount')} onPress={deleteAccount} />
        </>
      )
    case 'storage':
      return (
        <>
          <NavItem icon="cloud-upload" label={tr('backup.title')} onPress={() => router.push('/settings/backup')} />
          <Sep />
          <NavItem icon="phone-portrait-outline" label={par('par.tr.title')} onPress={() => router.push('/settings/transfer' as never)} />
          <Sep />
          <NavItem icon="server" label={tr('storage.title')} onPress={() => router.push('/settings/storage')} />
          <Sep />
          <NavItem icon="share-outline" label={tr('settings.exportData')} onPress={() => void exportData()} />
        </>
      )
    case 'help':
      return (
        <>
          {/* 23 Dec (owner): ask whether they want to report something or need help — chats, groups, circles, channels */}
          <NavItem icon="chatbubbles-outline" label={hp('hp.menu')} onPress={() => router.push('/settings/help-request' as never)} />
          <Sep />
          <NavItem icon="qr-code-outline" label={o4('o4.inv.menu')} onPress={() => router.push('/invite' as never)} />
          <Sep />
          <NavItem icon="shield-checkmark" label={bizT('biz.legalPrivacy')} onPress={() => openInApp('https://www.exiwave.org/privacy.html')} />
          <Sep />
          <NavItem icon="document-text" label={bizT('biz.legalTerms')} onPress={() => openInApp('https://www.exiwave.org/terms.html')} />
          <Sep />
          <NavItem icon="help-circle" label={bizT('biz.legalContact')} onPress={() => openInApp('https://www.exiwave.org/contact.html')} />
        </>
      )
  }
}

/**
 * 3 Dec (phone test): Privacy, Terms and Contact opened the phone's separate browser app. They now open in an
 * in-app browser tab over ExiWave (back returns to Settings); the phone's browser only if that fails.
 */
function openInApp(url: string) {
  WebBrowser.openBrowserAsync(url, { showTitle: true, enableBarCollapsing: true }).catch(() => { void Linking.openURL(url).catch(() => {}) })
}
