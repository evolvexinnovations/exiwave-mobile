import { View } from 'react-native'
import Svg, { Path } from 'react-native-svg'
import { useT } from '../../core/i18n'
import { useIsVerified } from './verified'

/** Sizes from the badge spec: list rows 15, chat header 18, profile 22, status 15. */
export const BADGE_SIZE = { list: 15, header: 18, profile: 22, status: 15, small: 13 } as const

/** Brand blue; same in light and dark (it sits on its own white check, so it reads on both). */
const BLUE = '#1D7CF2'
/** 11 Dec (owner): the scalloped "seal" outline - ten rounded lobes, drawn as arcs in a 24x24 box. */
export const SEAL_PATH = 'M15.03 2.68A3.70 3.70 0 0 1 19.93 6.24A3.70 3.70 0 0 1 21.80 12.00A3.70 3.70 0 0 1 19.93 17.76A3.70 3.70 0 0 1 15.03 21.32A3.70 3.70 0 0 1 8.97 21.32A3.70 3.70 0 0 1 4.07 17.76A3.70 3.70 0 0 1 2.20 12.00A3.70 3.70 0 0 1 4.07 6.24A3.70 3.70 0 0 1 8.97 2.68A3.70 3.70 0 0 1 15.03 2.68Z'

/**
 * The blue verified badge: a vector (SVG) blue scalloped seal with a white check - not an emoji or an icon font.
 * A fixed-size box with no margins of its own, so it never shifts the line it sits on; put it right after
 * the name in a row with a small gap.
 */
export function VerifiedBadge({ size = BADGE_SIZE.list }: { size?: number }) {
  const tr = useT()
  return (
    <View accessible accessibilityRole="image" accessibilityLabel={tr('verified.badge')} style={{ width: size, height: size, flexShrink: 0 }}>
      <Svg width={size} height={size} viewBox="0 0 24 24">
        <Path d={SEAL_PATH} fill={BLUE} />
        <Path d="M7.6 12.3l3 3 5.9-6.1" stroke="#FFFFFF" strokeWidth={2.3} strokeLinecap="round" strokeLinejoin="round" fill="none" />
      </Svg>
    </View>
  )
}

/** The badge for one account, shown only when the server says it is verified. Renders nothing otherwise. */
export function VerifiedMark({ userId, size }: { userId: string | null | undefined; size?: number }) {
  return useIsVerified(userId) ? <VerifiedBadge size={size} /> : null
}
