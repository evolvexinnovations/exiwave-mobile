import { useRef, useState } from 'react'
import { Modal, Pressable, View } from 'react-native'
import { useRouter, type Href } from 'expo-router'
import { Ionicons } from '@expo/vector-icons'
import { Txt, Row } from '../../ui/components'
import { useTheme } from '../../ui/theme'
import { useParT } from '../../core/i18n/extra/parity'
import { useW8T } from '../../core/i18n/extra/wave8'
import { useRStatusT } from '../../core/i18n/extra/r1116Status'

/**
 * The Status three-dot menu (WhatsApp Updates ⋮): Status privacy and Status archive live here instead of
 * as rows on the Status screen, so they never move down when many people post. The popup opens right
 * under the button.
 */
export function StatusMenuButton({ color, size = 22 }: { color?: string; size?: number }) {
  const t = useTheme()
  const rs = useRStatusT()
  const par = useParT()
  const w = useW8T()
  const router = useRouter()
  const btn = useRef<View>(null)
  const [at, setAt] = useState<{ top: number; right: number } | null>(null)

  const open = () => {
    const node = btn.current
    if (!node) { setAt({ top: 56, right: 10 }); return }
    node.measureInWindow((x, y, w2, h) => {
      // Unknown position (not laid out yet): top-right corner like the home menu.
      if (!Number.isFinite(y) || (x === 0 && y === 0 && w2 === 0)) { setAt({ top: 56, right: 10 }); return }
      setAt({ top: y + h + 4, right: 10 })
    })
  }
  const go = (href: Href) => { setAt(null); router.push(href) }
  const items: { icon: keyof typeof Ionicons.glyphMap; label: string; href: Href }[] = [
    { icon: 'lock-closed-outline', label: w('w8.privacy.entry'), href: '/status/privacy' },
    { icon: 'archive-outline', label: par('par.sa.title'), href: '/status/archive' as Href }
  ]

  return (
    <>
      <View ref={btn} collapsable={false}>
        <Pressable onPress={open} hitSlop={10} accessibilityRole="button" accessibilityLabel={rs('rstatus.menu')}
          style={({ pressed }) => [{ width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' }, pressed && { backgroundColor: t.colors.surfaceAlt }]}>
          <Ionicons name="ellipsis-vertical" size={size} color={color ?? t.colors.text} />
        </Pressable>
      </View>
      <Modal visible={at !== null} transparent animationType="fade" statusBarTranslucent onRequestClose={() => setAt(null)}>
        <Pressable onPress={() => setAt(null)} style={{ flex: 1, backgroundColor: t.colors.overlay }} accessibilityRole="button" accessibilityLabel={rs('rstatus.menu')}>
          <View style={{ position: 'absolute', top: at?.top ?? 56, right: at?.right ?? 10, minWidth: 220, backgroundColor: t.colors.card, borderRadius: 16, borderWidth: 1, borderColor: t.colors.border, paddingVertical: 6, shadowColor: '#000', shadowOpacity: 0.3, shadowRadius: 16, shadowOffset: { width: 0, height: 6 }, elevation: 8 }}>
            {items.map((it) => (
              <Pressable key={it.label} onPress={() => go(it.href)} accessibilityRole="menuitem"
                style={({ pressed }) => [{ paddingHorizontal: 16, paddingVertical: 13 }, pressed && { backgroundColor: t.colors.surfaceAlt }]}>
                <Row gap={14}>
                  <Ionicons name={it.icon} size={20} color={t.colors.text} />
                  <Txt weight="600">{it.label}</Txt>
                </Row>
              </Pressable>
            ))}
          </View>
        </Pressable>
      </Modal>
    </>
  )
}
