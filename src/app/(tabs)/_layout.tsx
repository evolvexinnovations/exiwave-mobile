import { Tabs } from 'expo-router'
import { View, Pressable } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Ionicons } from '@expo/vector-icons'
import { useTheme, BRAND } from '../../ui/theme'
import { Aurora, AuroraHost } from '../../ui/Aurora'
import { Txt } from '../../ui/components'
import { MadeInIndiaStrip } from '../../ui/MadeInIndia'
import { useMemo } from 'react'
import { useMessageStore } from '../../features/chat/messageStore'
import { useChatPrefs, isMuted } from '../../features/chat/chatPrefs'
import { useT } from '../../core/i18n'
import { useHome1202T } from '../../core/i18n/extra/home1202'
import { useParT } from '../../core/i18n/extra/parity'
import { useHomeTab, BOTTOM_TABS, bottomTabActive } from '../../features/home/homeTab'
import { useCircleChatIds } from '../../features/communities/circleChats'
import { withoutCircleChats } from '../../features/communities/circleChatsModel'

// 2 Dec: "Home" (the top bar already says Chats | Status | Groups | Circle). No Settings tab: it opens from the ⋮ menu.
// 17 Dec (tester TC19–23): Home · Calls · Channels · Settings. 14 Dec (owner): Home · Calls · Mentions · Unknown. 17 Dec (tester TC16): Mentions left the bar (purple @ beside the chat instead). Mentions / Unknown were filter chips on Home; Games and Exi
// moved to floating buttons on Home (like Meta AI on WhatsApp). Their screens stay as routes.

export default function TabsLayout() {
  const t = useTheme()
  const tr = useT()
  const h12 = useHome1202T()
  const par = useParT()
  const homeTab = useHomeTab((s) => s.tab)
  const setHomeTab = useHomeTab((s) => s.setTab)
  // Muted chats stay quiet: they don't add to the Chats badge.
  const conversations = useMessageStore((s) => s.conversations())
  const mutedUntil = useChatPrefs((s) => s.mutedUntil)
  // 21 Dec: a circle's own chat counts on the Circle tab, not on Home's Chats badge.
  const circleChats = useCircleChatIds()
  const unread = useMemo(() => withoutCircleChats(conversations, circleChats).reduce((n, c) => (isMuted(c.key) ? n : n + c.unread), 0), [conversations, mutedUntil, circleChats]) // eslint-disable-line react-hooks/exhaustive-deps
  const insets = useSafeAreaInsets()
  return (
    // The glowing backdrop is painted ONCE here, behind every tab and behind the frosted tab bar, so the
    // bottom light-wave glows through the bar like the approved mockup. Tab screens are transparent.
    <AuroraHost.Provider value>
    <View style={{ flex: 1, backgroundColor: t.colors.bg, overflow: 'hidden' }}>
    {/* 3 Dec (owner): the bottom bar and header stay still; only the home screen's content slides between its top tabs. */}
    <View style={{ flex: 1 }}>
    <Aurora dark={t.dark} />
    <Tabs
      screenOptions={{ headerShown: false, sceneStyle: { backgroundColor: 'transparent' } }}
      tabBar={({ state, navigation }) => {
        const current = state.routes[state.index]?.name ?? 'index'
        // 15 Dec (owner): Games and Exi open from the floating buttons on Home, full screen — no bottom bar,
        // no footer. Their back arrow (or the phone's Back) returns to Home.
        if (current === 'games' || current === 'exi') return null
        const item = (tab: (typeof BOTTOM_TABS)[number]) => {
          const focused = bottomTabActive(tab.key, current, homeTab)
          const color = focused ? BRAND.purple : t.colors.textMuted
          const badge = tab.key === 'home' ? unread : 0
          const label = tab.key === 'home' ? h12('h12.home') : tab.key === 'calls' ? tr('tab.calls') : tab.key === 'channels' ? par('par.ch.title') : tr('menu.settings')
          return (
            <Pressable key={tab.key} onPress={() => { if (tab.key === 'home') setHomeTab('home'); navigation.navigate(tab.route) }}
              accessibilityRole="tab" accessibilityLabel={badge > 0 ? `${label}, ${badge}` : label} accessibilityState={{ selected: focused }} style={{ flex: 1, alignItems: 'center', gap: 2, paddingTop: 4 }}>
              {/* 21 Dec (owner's reference): the selected tab sits in a soft glowing violet pill. */}
              {/* collapsable={false}: the pill style comes and goes with focus — never let the view be flattened away (23 Dec, see Button) */}
              <View collapsable={false} style={[{ width: 52, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center' }, focused && { backgroundColor: t.colors.accentSoft, borderWidth: 1, borderColor: t.colors.glassBorder, shadowColor: BRAND.violet, shadowOpacity: 0.6, shadowRadius: 10, shadowOffset: { width: 0, height: 0 }, elevation: 4 }]}>
                <Ionicons name={(focused ? tab.icon : tab.iconOutline) as keyof typeof Ionicons.glyphMap} size={23} color={color} />
                {badge > 0 && (
                  <View style={{ position: 'absolute', top: -3, right: 2, minWidth: 18, height: 18, borderRadius: 9, backgroundColor: BRAND.purple, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 5, borderWidth: 2, borderColor: t.colors.bg }}>
                    <Txt size="xs" color="#fff" weight="800" style={{ fontSize: 9, lineHeight: 12 }}>{badge > 99 ? '99+' : badge}</Txt>
                  </View>
                )}
              </View>
              <Txt size="xs" weight={focused ? '800' : '500'} color={color} numberOfLines={1} style={{ fontSize: 11, lineHeight: 15, textAlign: 'center' }}>{label}</Txt>
            </Pressable>
          )
        }
        return (
          /* Floating rounded bar (like the approved mockup). */
          <View style={{ paddingHorizontal: 10, paddingBottom: Math.max(insets.bottom, 4) + 6, backgroundColor: 'transparent' }}>
            <View style={{ flexDirection: 'row', alignItems: 'flex-end', backgroundColor: t.colors.glass, borderWidth: 1, borderColor: t.colors.glassBorder, borderRadius: 26, paddingVertical: 8, paddingHorizontal: 4, shadowColor: BRAND.violet, shadowOpacity: 0.45, shadowRadius: 16, shadowOffset: { width: 0, height: 0 }, elevation: 8 }}>
              {/* 3 Dec (owner): no raised "+" in the middle any more. Its items are in the home ⋮ menu (Channels,
                  Broadcasts, Call links), the header + (New chat) and the Status tab (My status). */}
              {BOTTOM_TABS.map(item)}
            </View>
            {/* 4 Dec (owner): "Made in India • Made by Evolve X Innovations" under the bar, on every tab. */}
            <MadeInIndiaStrip color={t.colors.text} faint={t.colors.textMuted} />
          </View>
        )
      }}
    >
      <Tabs.Screen name="index" />
      <Tabs.Screen name="calls" />
      <Tabs.Screen name="games" options={{ href: null }} />
      <Tabs.Screen name="exi" options={{ href: null }} />
      <Tabs.Screen name="updates" />
      <Tabs.Screen name="more" />
      <Tabs.Screen name="circles" options={{ href: null }} />
    </Tabs>
    </View>
    </View>
    </AuroraHost.Provider>
  )
}
