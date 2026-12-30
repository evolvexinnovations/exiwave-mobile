import { Redirect, useLocalSearchParams } from 'expo-router'

/** exiwave://g/<token> (the short form inside shared links) opens the same join screen. */
export default function GroupLinkAlias() {
  const { token } = useLocalSearchParams<{ token: string }>()
  return <Redirect href={{ pathname: '/join/[token]', params: { token: token ?? '' } } as never} />
}
