import { useState } from 'react'
import { View, Modal, Pressable, ScrollView, useWindowDimensions } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { LinearGradient } from 'expo-linear-gradient'
import { Ionicons } from '@expo/vector-icons'
import { Txt } from '../../ui/components'
import { useTheme } from '../../ui/theme'
import { WallpaperLayer, bubbleShadow } from '../chat/WallpaperLayer'
import type { Wallpaper } from '../chat/wallpaper'
import type { ApplyScope } from './wallpaperFrame'
import { scopeChoices, otherSees } from './scopeChoices'
import { useU1222T, type U1222Key } from '../../core/i18n/extra/ui1222'

const SCOPE_TEXT: Record<ApplyScope, { icon: keyof typeof Ionicons.glyphMap; title: U1222Key; hint: U1222Key }> = {
  chat: { icon: 'person', title: 'u22.wp.me', hint: 'u22.wp.meHint' },
  both: { icon: 'people', title: 'u22.wp.both', hint: 'u22.wp.bothHint' },
  all: { icon: 'chatbubble-ellipses', title: 'u22.wp.all', hint: 'u22.wp.allHint' },
  everywhere: { icon: 'layers', title: 'u22.wp.everywhere', hint: 'u22.wp.everywhereHint' }
}

/**
 * 22 Dec (owner mockup): "Set Chat Wallpaper" — what you will see and what the other person will see, side by
 * side, then For me only / For this chat (Both) / For all chats, and Set Wallpaper. Nothing changes until then.
 */
export function SetChatWallpaper({ visible, wallpaper, chatName, share, othersWithOwn, onPick, onCancel }: {
  visible: boolean; wallpaper: Wallpaper | null; chatName: string | null; share: boolean; othersWithOwn: number
  onPick: (scope: ApplyScope) => void; onCancel: () => void
}) {
  return (
    <Modal visible={visible && !!wallpaper} animationType="slide" onRequestClose={onCancel} statusBarTranslucent>
      {wallpaper && <Body wallpaper={wallpaper} chatName={chatName} share={share} othersWithOwn={othersWithOwn} onPick={onPick} onCancel={onCancel} />}
    </Modal>
  )
}

function Body({ wallpaper, chatName, share, othersWithOwn, onPick, onCancel }: { wallpaper: Wallpaper; chatName: string | null; share: boolean; othersWithOwn: number; onPick: (s: ApplyScope) => void; onCancel: () => void }) {
  const t = useTheme()
  const u = useU1222T()
  const insets = useSafeAreaInsets()
  const win = useWindowDimensions()
  const { choices, initial } = scopeChoices({ share, othersWithOwn })
  const [scope, setScope] = useState<ApplyScope>(initial)
  const name = chatName || u('u22.wp.them')
  const phoneW = share ? Math.min(170, (win.width - 32 - 24 - 40) / 2) : Math.min(200, win.width - 120)
  const phoneH = phoneW * 1.72
  const info = scope === 'both' ? u('u22.wp.infoBoth', { name }) : scope === 'chat' ? (share ? u('u22.wp.infoMe', { name }) : u('u22.wp.infoMeOnly')) /* 23 Dec: own notes chat / groups have no "other person" */ : u('u22.wp.infoAll')
  return (
    <View style={{ flex: 1, backgroundColor: t.colors.bg, paddingTop: insets.top }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 8, paddingVertical: 8 }}>
        <Pressable onPress={onCancel} accessibilityRole="button" accessibilityLabel={u('u22.back')} style={{ padding: 10 }}>
          <Ionicons name="arrow-back" size={24} color={t.colors.text} />
        </Pressable>
        <View style={{ flex: 1 }}>
          <Txt weight="800" size="lg" accessibilityRole="header">{u('u22.wp.title')}</Txt>
          <Txt size="sm" muted>{u('u22.wp.subtitle')}</Txt>
        </View>
      </View>
      <ScrollView contentContainerStyle={{ padding: 16, gap: 14, paddingBottom: insets.bottom + 110 }}>
        <View style={{ borderRadius: 20, backgroundColor: t.colors.surface, padding: 14, gap: 12 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 12 }}>
            <PhoneShot label={u('u22.wp.you')} labelBg={t.colors.accentSoft} wallpaper={wallpaper} name={name} width={phoneW} height={phoneH} />
            {share && <>
              <View style={{ width: 36, height: 36, borderRadius: 18, backgroundColor: t.colors.primary, alignItems: 'center', justifyContent: 'center' }}>
                <Ionicons name="swap-horizontal" size={20} color="#fff" />
              </View>
              <PhoneShot label={u(otherSees(scope) ? 'u22.wp.willSee' : 'u22.wp.wontSee', { name })} labelBg={otherSees(scope) ? 'rgba(16,185,129,0.35)' : t.colors.surfaceAlt}
                wallpaper={otherSees(scope) ? wallpaper : null} name={u('u22.wp.youShort')} width={phoneW} height={phoneH} />
            </>}
          </View>
          <View style={{ flexDirection: 'row', gap: 10, alignItems: 'center', padding: 12, borderRadius: 14, backgroundColor: t.colors.accentSoft, borderWidth: 1, borderColor: t.colors.glassBorder }}>
            <Ionicons name="information-circle-outline" size={22} color={t.colors.primary} />
            <Txt size="sm" style={{ flex: 1 }}>{info}</Txt>
          </View>
        </View>
        <Txt weight="800" size="lg" accessibilityRole="header">{u('u22.wp.applyTo')}</Txt>
        <View role="radiogroup" style={{ gap: 10 }}>
          {choices.map((c) => {
            const on = c === scope
            const txt = SCOPE_TEXT[c]
            return (
              <Pressable key={c} onPress={() => setScope(c)} accessibilityRole="radio" accessibilityState={{ selected: on, checked: on }} accessibilityLabel={u(txt.title)}
                style={({ pressed }) => [{ flexDirection: 'row', alignItems: 'center', gap: 14, padding: 14, borderRadius: 16, backgroundColor: on ? t.colors.accentSoft : t.colors.surface, borderWidth: on ? 1.5 : 1, borderColor: on ? t.colors.primary : t.colors.border }, pressed && { opacity: 0.85 }]}>
                <View style={{ width: 42, height: 42, borderRadius: 21, backgroundColor: t.colors.surfaceAlt, alignItems: 'center', justifyContent: 'center' }}>
                  <Ionicons name={txt.icon} size={20} color={t.colors.text} />
                </View>
                <View style={{ flex: 1 }}>
                  <Txt weight="700">{u(txt.title)}</Txt>
                  <Txt size="sm" muted>{u(txt.hint, { name })}</Txt>
                </View>
                <View style={{ width: 24, height: 24, borderRadius: 12, borderWidth: 2, borderColor: on ? t.colors.primary : t.colors.textMuted, alignItems: 'center', justifyContent: 'center' }}>
                  {on && <View style={{ width: 12, height: 12, borderRadius: 6, backgroundColor: t.colors.primary }} />}
                </View>
              </Pressable>
            )
          })}
        </View>
      </ScrollView>
      <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0, padding: 16, paddingBottom: insets.bottom + 16, backgroundColor: t.colors.bg }}>
        <Pressable onPress={() => onPick(scope)} accessibilityRole="button" style={({ pressed }) => [{ borderRadius: 28, overflow: 'hidden' }, pressed && { opacity: 0.85 }]}>
          <LinearGradient colors={t.colors.accentGradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={{ height: 56, alignItems: 'center', justifyContent: 'center' }}>
            <Txt weight="800" size="lg" color="#fff">{u('u22.wp.set')}</Txt>
          </LinearGradient>
        </Pressable>
      </View>
    </View>
  )
}

/** A small phone showing the chat with a wallpaper (null: the chat's usual background). */
function PhoneShot({ label, labelBg, wallpaper, name, width, height }: { label: string; labelBg: string; wallpaper: Wallpaper | null; name: string; width: number; height: number }) {
  const t = useTheme()
  const u = useU1222T()
  return (
    <View style={{ alignItems: 'center', gap: 8 }}>
      <View style={{ paddingHorizontal: 12, paddingVertical: 5, borderRadius: 14, backgroundColor: labelBg }}>
        <Txt size="xs" weight="700" numberOfLines={1} style={{ maxWidth: width }}>{label}</Txt>
      </View>
      <View pointerEvents="none" style={{ width, height, borderRadius: 18, borderWidth: 3, borderColor: t.colors.glassBorder, overflow: 'hidden', backgroundColor: t.colors.bg }}>
        {wallpaper && <WallpaperLayer wallpaper={wallpaper} width={width - 6} height={height - 6} />}
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 7, paddingVertical: 6, backgroundColor: t.colors.surface }}>
          <Ionicons name="arrow-back" size={10} color={t.colors.text} />
          <View style={{ width: 14, height: 14, borderRadius: 7, backgroundColor: t.colors.accentSoft }} />
          <Txt style={{ fontSize: 9, flex: 1 }} weight="700" numberOfLines={1}>{name}</Txt>
        </View>
        <View style={{ flex: 1, justifyContent: 'center', paddingHorizontal: 7, gap: 7 }}>
          <View style={[{ alignSelf: 'flex-start', maxWidth: '85%', backgroundColor: t.colors.bubbleTheirs, borderRadius: 9, paddingHorizontal: 7, paddingVertical: 5 }, bubbleShadow]}>
            <Txt style={{ fontSize: 9 }} color={t.colors.bubbleInText}>{u('u22.wp.sampleIn')}</Txt>
          </View>
          <LinearGradient colors={t.colors.bubbleMine} style={[{ alignSelf: 'flex-end', maxWidth: '85%', borderRadius: 9, paddingHorizontal: 7, paddingVertical: 5 }, bubbleShadow]}>
            <Txt style={{ fontSize: 9 }} color={t.colors.bubbleOutText}>{u('u22.wp.sampleOut')}</Txt>
          </LinearGradient>
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, padding: 6 }}>
          <View style={{ flex: 1, height: 18, borderRadius: 9, backgroundColor: t.colors.surface }} />
          <View style={{ width: 18, height: 18, borderRadius: 9, backgroundColor: t.colors.primary }} />
        </View>
      </View>
    </View>
  )
}
