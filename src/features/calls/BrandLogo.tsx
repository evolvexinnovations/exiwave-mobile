import { Image } from 'react-native'

/** The ExiWave mark (same artwork as the app icon: two dots over a wave "W" on the violet tile). */
export function BrandLogo({ size = 40 }: { size?: number }) {
  return <Image source={require('../../../assets/logo-mark.png')} style={{ width: size, height: size }} resizeMode="contain" accessibilityLabel="ExiWave" />
}
