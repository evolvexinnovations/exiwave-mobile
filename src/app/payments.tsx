import { Redirect } from 'expo-router'

/** Payments were removed from ExiWave (UPI apps decline person-to-person requests started by other apps). Old links land on Chats. */
export default function PaymentsRemoved() {
  return <Redirect href={'/(tabs)' as never} />
}
