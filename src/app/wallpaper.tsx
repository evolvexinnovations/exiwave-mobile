import { useEffect, useRef, useState } from 'react'
import { useAuthStore } from '../core/auth/authStore'
import { useMessageStore } from '../features/chat/messageStore'
import { errorMessage } from '../shared/errors'
import { lkNow } from '../core/i18n/extra/look1221'
import { CHAT_THEMES, useChatThemes } from '../features/chat/chatThemes'
import { useR5T } from '../core/i18n/extra/r1205'
import { ActivityIndicator, View, ScrollView, Pressable, Alert, Dimensions, Image, StyleSheet, Platform, ToastAndroid } from 'react-native'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { Ionicons } from '@expo/vector-icons'
import { LinearGradient } from 'expo-linear-gradient'
import { Screen, Txt, Row, Header, Button, Chip } from '../ui/components'
import { useTheme, FEATURE } from '../ui/theme'
import { useT } from '../core/i18n'
import { useWallpaperT } from '../core/i18n/extra/wallpaper'
import {
  useWallpaperStore, NO_WALLPAPER, WALLPAPER_COLORS, WALLPAPER_GRADIENTS, PATTERN_IDS, PATTERN_TINTS,
  downloadWallpaperPhoto, gcWallpaperPhotos, luminance, sameWallpaper, type Wallpaper, type PatternId
} from '../features/chat/wallpaper'
import { WallpaperLayer, WallpaperPreview } from '../features/chat/WallpaperLayer'
import { useRsetT } from '../core/i18n/extra/r1116Settings'
import { InAppGallery } from '../features/wallpaper/InAppGallery'
import { WallpaperEditor } from '../features/wallpaper/WallpaperEditor'
import { useChatTitle } from '../features/wallpaper/ApplyScopeSheet'
import { SetChatWallpaper } from '../features/wallpaper/SetChatWallpaper'
import { prepareWallpaperPhoto } from '../features/wallpaper/preparePhoto'
import { wallpaperWrite, ownWallpaperCount, wallpaperPhotoProblem, type ApplyScope } from '../features/wallpaper/wallpaperFrame'

type Tab = 'colors' | 'gradients' | 'patterns' | 'library' | 'photo'
type LibPhoto = { id: string; author: string }

function tabOf(w: Wallpaper): Tab {
  return w.kind === 'gradient' ? 'gradients' : w.kind === 'pattern' ? 'patterns' : w.kind === 'photo' ? 'photo' : 'colors'
}

/**
 * Wallpaper picker (WhatsApp flow, all inside ExiWave). Colours, gradients, patterns, a photo library,
 * or your own photo from ExiWave's in-app gallery grid (no system picker or crop app). A photo opens
 * the full-screen preview/editor (chat background with sample messages, pinch-zoom, drag, brightness);
 * any wallpaper can be previewed there. Apply / Set wallpaper: from a chat (`?key=<convKey>`, optional
 * `&name=`) it asks "All chats" or "This chat only (<name>)" (and, when other chats have their own
 * wallpaper, "All chats, replacing their own wallpapers") BEFORE anything is applied, then confirms;
 * from Settings it sets the default. Precedence: a chat's own wallpaper > the default > built-in.
 * Changes are a local draft until then. Wallpapers live on this phone (photos are copied into the
 * app), so they are not synced to other devices.
 */
/** Long enough for a closing Modal's fade (300 ms) to finish before the screen goes. */
export const MODAL_CLOSE_MS = 450

export default function WallpaperPicker() {
  const t = useTheme()
  const tr = useT()
  const w = useWallpaperT()
  const router = useRouter()
  const rs = useRsetT()
  const { key, name } = useLocalSearchParams<{ key?: string; name?: string }>()
  const convKey = key || null
  const r5 = useR5T()
  const setTheme = useChatThemes((s) => s.setFor)
  const themeId = useChatThemes((s) => (convKey ? s.perChat[convKey] : s.defaultTheme) ?? null)
  const chatName = useChatTitle(convKey, name || null)
  const defaultWallpaper = useWallpaperStore((s) => s.defaultWallpaper)
  const perChat = useWallpaperStore((s) => (convKey ? s.perChat[convKey] : undefined))
  const setDefault = useWallpaperStore((s) => s.setDefault)
  const setForChat = useWallpaperStore((s) => s.setForChat)
  const clearForChat = useWallpaperStore((s) => s.clearForChat)
  const clearAllChats = useWallpaperStore((s) => s.clearAllChats)
  // Other chats with their own wallpaper keep it under "All chats" (offered: replace those too).
  const othersWithOwn = useWallpaperStore((s) => ownWallpaperCount(s.perChat, convKey))
  // 21 Dec (tester row 18): "For this chat (both of you)" — one-to-one chats only (not my own notes chat).
  const myId = useAuthStore((s) => s.userId)
  const canShare = !!convKey && convKey.startsWith('direct:') && convKey !== `direct:${myId}`

  const initial: Wallpaper = perChat ?? defaultWallpaper ?? NO_WALLPAPER
  const [draft, setDraft] = useState<Wallpaper>(initial)
  const [tab, setTab] = useState<Tab>(tabOf(initial))
  const [patternTint, setPatternTint] = useState<string>(initial.kind === 'pattern' ? initial.tint : t.dark ? PATTERN_TINTS[5] : PATTERN_TINTS[0])
  const [photo, setPhoto] = useState<Extract<Wallpaper, { kind: 'photo' }> | null>(initial.kind === 'photo' ? initial : null)
  const [busy, setBusy] = useState(false)
  const [galleryOpen, setGalleryOpen] = useState(false)
  const [editing, setEditing] = useState<Wallpaper | null>(null)
  const [pendingApply, setPendingApply] = useState<Wallpaper | null>(null)
  const applied = useRef(false)
  // Photo library (Lorem Picsum: free Unsplash photos, no key). Thumbnails stream in; the chosen one is
  // downloaded at the phone's size into the app so it works offline afterwards.
  const [lib, setLib] = useState<LibPhoto[]>([])
  const [libPage, setLibPage] = useState(1)
  const [libBusy, setLibBusy] = useState(false)
  const [libFail, setLibFail] = useState(false)
  const [libPick, setLibPick] = useState<string | null>(null)
  const [libSel, setLibSel] = useState<string | null>(null)

  // A photo imported but never applied is removed when the screen closes (the store's GC keeps anything referenced).
  useEffect(() => () => { if (!applied.current) gcWallpaperPhotos() }, [])

  async function loadLib(page: number) {
    setLibBusy(true); setLibFail(false)
    try {
      const r = await fetch(`https://picsum.photos/v2/list?page=${page}&limit=30`)
      if (!r.ok) throw new Error(String(r.status))
      const j = (await r.json()) as { id: string; author: string; width: number; height: number }[]
      // Portrait-friendly only: they fill a phone screen without heavy cropping.
      const ok = j.filter((x) => x.height >= x.width * 0.9).map((x) => ({ id: x.id, author: x.author }))
      setLib((prev) => [...prev, ...ok.filter((x) => !prev.some((y) => y.id === x.id))])
      setLibPage(page)
    } catch { setLibFail(true) }
    finally { setLibBusy(false) }
  }
  useEffect(() => {
    if (!(tab === 'library' && lib.length === 0 && !libBusy)) return
    const h = setTimeout(() => void loadLib(1), 0) // next tick: loading state is set outside the effect body
    return () => clearTimeout(h)
  }, [tab]) // eslint-disable-line react-hooks/exhaustive-deps

  async function pickLibrary(id: string) {
    if (libPick) return
    setLibPick(id); setBusy(true)
    try {
      const pw = Math.round(win.width), ph = Math.round(win.height)
      const uri = await downloadWallpaperPhoto(`https://picsum.photos/id/${id}/${pw}/${ph}.jpg`)
      setLibSel(id)
      // Straight into the preview: frame it, set the brightness, then Set wallpaper.
      setEditing({ kind: 'photo', uri, dim: photo?.dim ?? 0, iw: pw, ih: ph })
    } catch { Alert.alert(w('wallpaper.photoFailed')) }
    finally { setLibPick(null); setBusy(false) }
  }

  const dirty = !sameWallpaper(draft, initial)
  const win = Dimensions.get('window')
  // Explicit tile size: `aspectRatio` collapses to 0 height on tiles that only hold absolutely-positioned children.
  const tileW = Math.floor((win.width - t.spacing.lg * 2 - 12 * 2) / 3)
  const tileH = Math.round(tileW * 1.25)

  /** A photo from the in-app gallery: made upright and phone-sized inside ExiWave, then opened in the editor. */
  async function onGalleryPick(sourceUri: string) {
    setGalleryOpen(false)
    setBusy(true)
    try {
      const p = await prepareWallpaperPhoto(sourceUri)
      setEditing({ kind: 'photo', uri: p.uri, dim: photo?.dim ?? 0, iw: p.width, ih: p.height })
    } catch (e) {
      // A real reason (deleted, unsupported format, storage) — never the photo-permission text (TC-312).
      const why = wallpaperPhotoProblem(e)
      Alert.alert(why === 'gone' ? rs('rset.wp.err.gone') : why === 'format' ? rs('rset.wp.err.format') : why === 'storage' ? rs('rset.wp.err.storage') : rs('rset.wp.loadFailed'))
    }
    finally { setBusy(false) }
  }

  /** Open the full-screen preview; a photo saved by an older version gets its size first so it can be framed. */
  function openEditor(wp: Wallpaper) {
    if (wp.kind === 'photo' && !(wp.iw && wp.ih)) {
      Image.getSize(wp.uri, (iw, ih) => setEditing({ ...wp, iw, ih }), () => setEditing(wp))
      return
    }
    setEditing(wp)
  }

  /**
   * "Set wallpaper" in the editor. From a chat the editor has already asked "All chats" / "This chat only" in its
   * own window (TC-312) and hands over the scope; from Settings it is the default.
   */
  function onEditorSet(next: Wallpaper, scope?: ApplyScope) {
    setEditing(null)
    setDraft(next)
    if (next.kind === 'photo') { setPhoto(next); setTab((cur) => (cur === 'library' ? cur : 'photo')) }
    if (scope) commit(next, scope)
    else requestApply(next)
  }

  function requestApply(w: Wallpaper) {
    if (convKey) { setPendingApply(w); return }
    commit(w, 'all')
  }

  function commit(w: Wallpaper, scope: ApplyScope) {
    applied.current = true
    const write = wallpaperWrite(w, scope, convKey)
    if (write.setChat) setForChat(write.setChat.key, write.setChat.wallpaper)
    if (write.clearChat) clearForChat(write.clearChat)
    if (write.clearAllChats) clearAllChats()
    if ('setDefault' in write) setDefault(write.setDefault ?? null)
    setPendingApply(null)
    // Confirmation (step 8), then back to the chat, which already shows it.
    // 'both': the same wallpaper is sent (end-to-end encrypted) to the other person's phone for this chat.
    if (scope === 'both' && convKey && canShare) {
      void useMessageStore.getState().shareWallpaper(convKey, w).catch((e) => Alert.alert(lkNow('lk.wp.shareFailed'), errorMessage(e)))
    }
    const done = scope === 'both' ? lkNow('lk.wp.doneBoth', { name: chatName || rs('rset.wp.thisChatName') })
      : scope === 'chat' ? rs('rset.wp.doneChat', { name: chatName || rs('rset.wp.thisChatName') })
      : scope === 'everywhere' ? rs('rset.wp.doneEverywhere') : rs('rset.wp.doneAll')
    if (Platform.OS === 'android') ToastAndroid.show(done, ToastAndroid.SHORT)
    else Alert.alert(done)
    leaveAfterModals()
  }

  /**
   * 21 Dec (tester row 9: "after setting the chat wallpaper ExiWave closes"): Set wallpaper closed the preview
   * window and left this screen in the same instant. Removing a screen while its pop-up window is still closing
   * crashes Android's renderer (the same family as the 18 Dec crash). Leave only after the window has gone.
   */
  const leaving = useRef(false)
  function leaveAfterModals() {
    if (leaving.current) return
    leaving.current = true
    setTimeout(() => { if (router.canGoBack()) router.back(); else router.replace('/(tabs)' as never) }, MODAL_CLOSE_MS)
  }

  function apply() { requestApply(draft) }
  function useDefault() {
    applied.current = true
    if (convKey) clearForChat(convKey); else setDefault(null)
    leaveAfterModals()
  }

  const tabs: { key: Tab; label: string }[] = [
    { key: 'colors', label: w('wallpaper.tab.colors') },
    { key: 'gradients', label: w('wallpaper.tab.gradients') },
    { key: 'patterns', label: w('wallpaper.tab.patterns') },
    { key: 'library', label: w('wallpaper.tab.library') },
    { key: 'photo', label: w('wallpaper.tab.photo') }
  ]
  const selectedMark = (dark: boolean) => (
    <View style={{ position: 'absolute', right: 4, bottom: 4, width: 20, height: 20, borderRadius: 10, backgroundColor: FEATURE.chats, alignItems: 'center', justifyContent: 'center', borderWidth: 1.5, borderColor: dark ? '#0B1120' : '#fff' }}>
      <Ionicons name="checkmark" size={13} color="#fff" />
    </View>
  )

  return (
    <Screen edges={['top', 'bottom']}>
      <Header title={w('wallpaper.title')} subtitle={convKey ? (chatName || w('wallpaper.thisChat')) : w('wallpaper.allChats')} onBack={() => router.back()} />
      <ScrollView contentContainerStyle={{ paddingHorizontal: t.spacing.lg, paddingBottom: 24, gap: t.spacing.md }} keyboardShouldPersistTaps="handled">
        <Pressable onPress={() => openEditor(draft)} accessibilityRole="button" accessibilityLabel={rs('rset.wp.preview')} style={({ pressed }) => pressed && { opacity: 0.85 }}>
          <WallpaperPreview wallpaper={draft} height={220} inText={tr('appearance.sampleIn')} outText={tr('appearance.sampleOut')} />
          <View style={{ position: 'absolute', top: 10, right: 10, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, paddingVertical: 5, borderRadius: 12, backgroundColor: 'rgba(0,0,0,0.45)' }}>
            <Ionicons name="expand-outline" size={14} color="#fff" />
            <Txt size="xs" weight="700" color="#fff">{rs('rset.wp.preview')}</Txt>
          </View>
        </Pressable>

        {/* 6 Dec (owner mockup): 12 chat themes — wallpaper + bubble colour in one tap. */}
        <Txt weight="800">{r5('r5.th.title')}</Txt>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 12, paddingVertical: 2 }}>
          <Pressable onPress={() => { setTheme(convKey, null); setDraft(NO_WALLPAPER) }} accessibilityRole="button" accessibilityLabel={r5('r5.th.default')} style={{ alignItems: 'center', gap: 4 }}>
            <View style={{ width: 60, height: 76, borderRadius: 14, borderWidth: 2, borderColor: !themeId ? FEATURE.chats : t.colors.border, backgroundColor: t.colors.bg, alignItems: 'center', justifyContent: 'center' }}>
              <LinearGradient colors={t.colors.bubbleMine} style={{ width: 32, height: 14, borderRadius: 7 }} />
            </View>
            <Txt size="xs" muted>{r5('r5.th.default')}</Txt>
          </Pressable>
          {CHAT_THEMES.map((th) => (
            <Pressable key={th.id} onPress={() => { setTheme(convKey, th.id); setDraft(th.wallpaper) }} accessibilityRole="button" accessibilityLabel={th.name} accessibilityState={{ selected: themeId === th.id }} style={{ alignItems: 'center', gap: 4 }}>
              <View style={{ width: 60, height: 76, borderRadius: 14, overflow: 'hidden', borderWidth: 2, borderColor: themeId === th.id ? FEATURE.chats : t.colors.border }}>
                <WallpaperPreview wallpaper={th.wallpaper} height={76} inText="" outText="" />
                <LinearGradient colors={th.bubble} style={{ position: 'absolute', right: 6, bottom: 10, width: 30, height: 14, borderRadius: 7 }} />
              </View>
              <Txt size="xs" muted>{th.name}</Txt>
            </Pressable>
          ))}
        </ScrollView>

        {/* 15 Dec (tester TC11): "Choose from gallery" first and always visible — it was only inside the last tab ("Photo"). */}
        <Pressable onPress={() => setGalleryOpen(true)} disabled={busy} accessibilityRole="button" accessibilityLabel={w('wallpaper.gallery')}
          style={({ pressed }) => [{ flexDirection: 'row', alignItems: 'center', gap: 14, padding: 14, borderRadius: 16, backgroundColor: t.colors.card, borderWidth: 1.5, borderColor: FEATURE.chats }, pressed && { opacity: 0.7 }]}>
          <View style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: FEATURE.chats, alignItems: 'center', justifyContent: 'center' }}>
            {busy ? <ActivityIndicator color="#fff" /> : <Ionicons name="images" size={22} color="#fff" />}
          </View>
          <Txt weight="800" style={{ flex: 1 }}>{w('wallpaper.gallery')}</Txt>
          <Ionicons name="chevron-forward" size={20} color={t.colors.textFaint} />
        </Pressable>
        <Row gap={8} style={{ flexWrap: 'wrap' }}>
          {tabs.map((tb) => <Chip key={tb.key} label={tb.label} active={tab === tb.key} color={FEATURE.chats} onPress={() => setTab(tb.key)} />)}
        </Row>

        {tab === 'colors' && (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12 }}>
            <Pressable onPress={() => setDraft(NO_WALLPAPER)} style={{ width: 64, height: 64, borderRadius: 32, backgroundColor: t.colors.bg, borderWidth: 1.5, borderColor: draft.kind === 'none' ? FEATURE.chats : t.colors.border, alignItems: 'center', justifyContent: 'center' }}>
              <Ionicons name="ban-outline" size={22} color={t.colors.textFaint} />
              {draft.kind === 'none' && selectedMark(t.dark)}
            </Pressable>
            {WALLPAPER_COLORS.map((c) => {
              const on = draft.kind === 'color' && draft.color === c.color
              return (
                <Pressable key={c.id} onPress={() => setDraft({ kind: 'color', color: c.color })} style={{ width: 64, height: 64, borderRadius: 32, backgroundColor: c.color, borderWidth: on ? 2 : StyleSheet.hairlineWidth, borderColor: on ? FEATURE.chats : t.colors.border }}>
                  {on && selectedMark(luminance(c.color) < 0.5)}
                </Pressable>
              )
            })}
            <Txt size="xs" muted style={{ width: '100%' }}>{w('wallpaper.none')} · {w('wallpaper.noneHint')}</Txt>
          </View>
        )}

        {tab === 'gradients' && (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12 }}>
            {WALLPAPER_GRADIENTS.map((g) => {
              const on = draft.kind === 'gradient' && draft.id === g.id
              return (
                <Pressable key={g.id} onPress={() => setDraft({ kind: 'gradient', id: g.id })} style={{ width: tileW, height: tileH, borderRadius: 14, overflow: 'hidden', borderWidth: on ? 2 : StyleSheet.hairlineWidth, borderColor: on ? FEATURE.chats : t.colors.border }}>
                  <LinearGradient colors={g.colors} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
                  {on && selectedMark(luminance(g.colors[1]) < 0.5)}
                </Pressable>
              )
            })}
          </View>
        )}

        {tab === 'patterns' && (
          <View style={{ gap: t.spacing.md }}>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12 }}>
              {PATTERN_IDS.map((id: PatternId) => {
                const on = draft.kind === 'pattern' && draft.id === id
                return (
                  <Pressable key={id} onPress={() => setDraft({ kind: 'pattern', id, tint: patternTint })} style={{ width: tileW, height: tileH, borderRadius: 14, overflow: 'hidden', borderWidth: on ? 2 : StyleSheet.hairlineWidth, borderColor: on ? FEATURE.chats : t.colors.border }}>
                    <WallpaperLayer wallpaper={{ kind: 'pattern', id, tint: patternTint }} width={tileW} height={tileH} />
                    {on && selectedMark(luminance(patternTint) < 0.5)}
                  </Pressable>
                )
              })}
            </View>
            <Txt size="xs" muted weight="700">{w('wallpaper.tint').toUpperCase()}</Txt>
            <Row gap={10} style={{ flexWrap: 'wrap' }}>
              {PATTERN_TINTS.map((c) => {
                const on = patternTint === c
                return (
                  <Pressable key={c} onPress={() => { setPatternTint(c); if (draft.kind === 'pattern') setDraft({ ...draft, tint: c }) }} style={{ width: 36, height: 36, borderRadius: 18, backgroundColor: c, borderWidth: on ? 2.5 : StyleSheet.hairlineWidth, borderColor: on ? FEATURE.chats : t.colors.border }} />
                )
              })}
            </Row>
          </View>
        )}

        {tab === 'library' && (
          <View style={{ gap: t.spacing.md }}>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12 }}>
              {lib.map((p) => {
                const on = draft.kind === 'photo' && libSel === p.id
                return (
                  <Pressable key={p.id} onPress={() => pickLibrary(p.id)} accessibilityRole="button" accessibilityLabel={p.author} style={{ width: tileW, height: tileH, borderRadius: 14, overflow: 'hidden', backgroundColor: t.colors.surfaceAlt, borderWidth: on ? 2 : StyleSheet.hairlineWidth, borderColor: on ? FEATURE.chats : t.colors.border }}>
                    <Image source={{ uri: `https://picsum.photos/id/${p.id}/${tileW * 2}/${tileH * 2}.jpg` }} style={StyleSheet.absoluteFill} resizeMode="cover" />
                    {libPick === p.id && <View style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(0,0,0,0.4)', alignItems: 'center', justifyContent: 'center' }]}><ActivityIndicator color="#fff" /></View>}
                  </Pressable>
                )
              })}
            </View>
            {libFail && <Txt muted style={{ textAlign: 'center' }}>{w('wallpaper.libFail')}</Txt>}
            {libBusy && lib.length === 0 ? <ActivityIndicator color={t.colors.primary} /> : lib.length > 0 || libFail ? (
              <Button title={libBusy ? '…' : libFail ? tr('common.retry') : w('wallpaper.libMore')} variant="secondary" onPress={() => void loadLib(libFail ? libPage : libPage + 1)} disabled={libBusy} />
            ) : null}
            <Txt size="xs" faint style={{ textAlign: 'center' }}>{w('wallpaper.libCredit')}</Txt>
          </View>
        )}

        {tab === 'photo' && (
          <View style={{ gap: t.spacing.md }}>
            <Pressable onPress={() => setGalleryOpen(true)} disabled={busy} accessibilityRole="button" style={({ pressed }) => [{ flexDirection: 'row', alignItems: 'center', gap: 14, padding: 16, borderRadius: 14, backgroundColor: t.colors.card, borderWidth: StyleSheet.hairlineWidth, borderColor: t.colors.border }, pressed && { opacity: 0.7 }]}>
              <View style={{ width: 48, height: 48, borderRadius: 24, backgroundColor: '#A855F7', alignItems: 'center', justifyContent: 'center' }}>
                {busy ? <ActivityIndicator color="#fff" /> : <Ionicons name="images" size={24} color="#fff" />}
              </View>
              <Txt weight="700" style={{ flex: 1 }}>{w('wallpaper.gallery')}</Txt>
              <Ionicons name="chevron-forward" size={20} color={t.colors.textFaint} />
            </Pressable>
            {photo && (
              <Pressable onPress={() => openEditor(photo)} accessibilityRole="button" accessibilityLabel={rs('rset.wp.preview')} style={{ flexDirection: 'row', gap: 12, alignItems: 'center' }}>
                <View style={{ width: 72, height: 110, borderRadius: 12, overflow: 'hidden', borderWidth: draft.kind === 'photo' ? 2 : StyleSheet.hairlineWidth, borderColor: draft.kind === 'photo' ? FEATURE.chats : t.colors.border }}>
                  <WallpaperLayer wallpaper={photo} width={72} height={110} />
                  {draft.kind === 'photo' && selectedMark(true)}
                </View>
                <View style={{ flex: 1, gap: 4 }}>
                  <Txt weight="700">{w('wallpaper.yourPhoto')}</Txt>
                  <Txt size="sm" muted>{rs('rset.wp.hint')} · {rs('rset.wp.brightness')}</Txt>
                </View>
                <Ionicons name="create-outline" size={20} color={FEATURE.chats} />
              </Pressable>
            )}
            <Txt size="xs" muted>{w('wallpaper.photoHint')}</Txt>
          </View>
        )}
      </ScrollView>

      <View style={{ padding: t.spacing.lg, gap: 10, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: t.colors.border }}>
        <Row gap={10}>
          <Button title={rs('rset.wp.preview')} variant="secondary" onPress={() => openEditor(draft)} disabled={busy} style={{ flex: 1 }} />
          <Button title={w('wallpaper.apply')} onPress={apply} disabled={!dirty || busy} loading={busy} color={FEATURE.chats} style={{ flex: 1 }} />
        </Row>
        {(convKey ? !!perChat : !!defaultWallpaper) && (
          <Button title={convKey ? w('wallpaper.useDefault') : w('wallpaper.remove')} variant="ghost" color={t.colors.textMuted} onPress={useDefault} />
        )}
      </View>

      <InAppGallery visible={galleryOpen} onClose={() => setGalleryOpen(false)} onPick={(uri) => { void onGalleryPick(uri) }} />
      <WallpaperEditor wallpaper={editing} subtitle={convKey ? (chatName ?? undefined) : w('wallpaper.allChats')}
        askScope={convKey ? { chatName, othersWithOwn, share: canShare } : null} onCancel={() => setEditing(null)} onSet={onEditorSet} />
      {/* 22 Dec (owner mockup): the same full "Set Chat Wallpaper" screen for the picker's Apply. */}
      <SetChatWallpaper visible={!!pendingApply} wallpaper={pendingApply} chatName={chatName} othersWithOwn={othersWithOwn} share={canShare} onCancel={() => setPendingApply(null)} onPick={(scope) => { if (pendingApply) commit(pendingApply, scope) }} />
    </Screen>
  )
}
