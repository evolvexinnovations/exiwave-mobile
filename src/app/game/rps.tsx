import { Redirect } from 'expo-router'

/** Rock-Paper-Scissors was retired. Old links (notifications, history) land on the Games tab instead. */
export default function RpsRetired() {
  return <Redirect href={'/(tabs)/games' as never} />
}
