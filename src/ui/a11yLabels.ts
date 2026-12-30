import type { Ionicons } from '@expo/vector-icons'
import { parNow, type ParKey } from '../core/i18n/extra/parity'

/**
 * Screen-reader names for icon-only buttons, from the icon they show. Every IconButton / AccentButton /
 * GlassIconButton gets one automatically (a `label` prop still wins), so TalkBack never says just "button".
 */
const BY_ICON: Partial<Record<string, ParKey>> = {
  'chevron-back': 'par.a11y.back', 'arrow-back': 'par.a11y.back',
  close: 'par.a11y.close', 'close-circle': 'par.a11y.close',
  'ellipsis-vertical': 'par.a11y.more', 'ellipsis-horizontal': 'par.a11y.more',
  call: 'par.a11y.call', 'call-outline': 'par.a11y.call',
  videocam: 'par.a11y.video', 'videocam-outline': 'par.a11y.video',
  add: 'par.a11y.add', 'add-circle': 'par.a11y.add', 'add-outline': 'par.a11y.add',
  'person-add': 'par.a11y.addPerson', 'person-add-outline': 'par.a11y.addPerson',
  'trash-outline': 'par.a11y.delete', trash: 'par.a11y.delete',
  'create-outline': 'par.a11y.edit', create: 'par.a11y.edit',
  'people-outline': 'par.a11y.members', people: 'par.a11y.members',
  'lock-closed-outline': 'par.a11y.lock',
  send: 'par.a11y.send', mic: 'par.a11y.record', checkmark: 'par.a11y.done',
  search: 'par.a11y.search', 'search-outline': 'par.a11y.search',
  'chatbubble-ellipses': 'par.a11y.chat', 'chatbubble-outline': 'par.a11y.chat',
  'share-social-outline': 'par.a11y.share', 'share-outline': 'par.a11y.share',
  camera: 'par.a11y.camera', 'camera-outline': 'par.a11y.camera',
  settings: 'par.a11y.settings', 'settings-outline': 'par.a11y.settings'
}

export function iconLabel(name: keyof typeof Ionicons.glyphMap, explicit?: string): string | undefined {
  if (explicit) return explicit
  const k = BY_ICON[name as string]
  return k ? parNow(k) : undefined
}
