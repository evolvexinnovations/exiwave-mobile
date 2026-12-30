import { Redirect } from 'expo-router'

/** Email/password sign-in was removed — ExiWave signs in with phone number + OTP only. */
export default function LegacyRoute() { return <Redirect href="/onboarding/phone" /> }
