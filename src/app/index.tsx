import { Redirect } from 'expo-router'
import { useAuthStore } from '../core/auth/authStore'

export default function Index() {
  const status = useAuthStore((s) => s.status)
  if (status === 'signedIn') return <Redirect href="/(tabs)" />
  return <Redirect href="/onboarding/welcome" />
}
