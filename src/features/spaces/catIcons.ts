import type { Ionicons } from '@expo/vector-icons'
import type { ChannelCat } from './spaceModel'

/** Channel category tiles (same icons and colours as the Channels screen's categories). */
export const CAT_ICON: Record<ChannelCat, { icon: keyof typeof Ionicons.glyphMap; tint: string }> = {
  TECH: { icon: 'laptop-outline', tint: '#818CF8' },
  NEWS: { icon: 'newspaper-outline', tint: '#FB923C' },
  SPORTS: { icon: 'football', tint: '#22C55E' },
  MOVIES: { icon: 'film', tint: '#F472B6' },
  MUSIC: { icon: 'musical-notes', tint: '#A855F7' },
  COMEDY: { icon: 'happy-outline', tint: '#FACC15' }
}
