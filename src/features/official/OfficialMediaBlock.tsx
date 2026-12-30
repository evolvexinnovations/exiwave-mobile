import { Image } from 'react-native'
import { VideoView, useVideoPlayer } from 'expo-video'

/**
 * 10 Dec: the official ExiWave announcement's image/video, in Chat. Plain (non-E2E) media at a public
 * CloudFront URL - see MessageBody.mediaUrl - so this renders the URL directly with no transfer/decrypt
 * step, unlike every other attachment in chat.
 */
export function OfficialMediaBlock({ uri, kind }: { uri: string; kind: 'image' | 'video' }) {
  if (kind === 'video') return <OfficialVideo uri={uri} />
  return <Image source={{ uri }} style={{ width: 240, height: 240, borderRadius: 12, marginBottom: 4, backgroundColor: '#0002' }} resizeMode="cover" />
}

function OfficialVideo({ uri }: { uri: string }) {
  const player = useVideoPlayer({ uri }, (p) => { p.loop = false })
  return <VideoView player={player} style={{ width: 240, height: 240, borderRadius: 12, marginBottom: 4, backgroundColor: '#000' }} contentFit="cover" nativeControls />
}
