import { useState } from 'react'
import { View, Image } from 'react-native'
import { Txt } from '../../ui/components'
import { notoCode } from './emojiCode'

export { notoCode, isSingleEmoji } from './emojiCode'

/**
 * Animated emoji (Google Noto Emoji animations, free to use, served from Google's CDN — no key). Shows
 * the plain emoji until the animation has loaded and falls back to it for any emoji Google has no
 * animation for, so it is always safe to use in place of text.
 */
const BASE = 'https://fonts.gstatic.com/s/e/notoemoji/latest'

export function AnimatedEmoji({ emoji, size, thumb }: { emoji: string; size: number; thumb?: boolean }) {
  const [attempt, setAttempt] = useState(0)   // 0: with FE0F, 1: without, 2: give up (plain emoji)
  const [loaded, setLoaded] = useState(false)
  const url = attempt < 2 ? `${BASE}/${notoCode(emoji, attempt === 0)}/512.webp` : null
  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      <Txt style={{ fontSize: size * 0.82, lineHeight: size, opacity: loaded ? 0 : 1, textAlign: 'center' }}>{emoji}</Txt>
      {url && (
        <Image key={url} source={{ uri: url }} style={{ position: 'absolute', width: size, height: size, opacity: loaded ? 1 : 0 }} resizeMode="contain" resizeMethod={thumb ? 'resize' : 'auto'}
          onLoad={() => setLoaded(true)} onError={() => { setLoaded(false); setAttempt((a) => a + 1) }} />
      )}
    </View>
  )
}
