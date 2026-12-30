import { useEffect } from 'react'
import { View } from 'react-native'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { Screen, Header, Loader, Txt } from '../../../ui/components'
import { useTheme } from '../../../ui/theme'
import { useChallenge, useGamesT, MatchGate } from '../../../features/games/ui'
import { GAME_ROUTES } from '../../../features/games/types'

/**
 * /game/challenge/:id — resolves a challenge (from a push tap, a chat card or a deep link) and opens
 * the right game screen in online mode. Shows a loader while the challenge is fetched.
 */
export default function ChallengeRouter() {
  const { id } = useLocalSearchParams<{ id: string }>()
  const router = useRouter()
  const t = useTheme()
  const g = useGamesT()
  const { challenge, error, reload } = useChallenge(id)

  useEffect(() => {
    if (challenge) router.replace(`${GAME_ROUTES[challenge.game]}?challenge=${challenge.id}` as never)
  }, [challenge?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <Screen>
      <Header title={g('games.challenges')} onBack={() => (router.canGoBack() ? router.back() : router.replace('/(tabs)/games' as never))} />
      <MatchGate error={error} onRetry={reload}>
        {challenge ? <View style={{ padding: t.spacing.lg }}><Txt muted>{g('games.online')}</Txt></View> : <Loader />}
      </MatchGate>
    </Screen>
  )
}
