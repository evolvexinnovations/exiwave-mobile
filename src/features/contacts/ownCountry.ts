import { queryClient } from '../../core/query'
import { usersApi } from '../../modules/users'
import type { Me } from '../../modules/types'
import { setOwnPhone } from '../../shared/phone'
import { useAuthStore } from '../../core/auth/authStore'
import { listAccounts } from '../../core/auth/accounts'

let known = false

/**
 * Numbers saved without a country code ("98480 12345") are read in the user's OWN country. That country
 * was only learned once the profile loaded on the home screen — so the address-book match at start-up,
 * and every name lookup from a notification while the app was closed (no home screen), read them in the
 * phone's language region instead (an "English (US)" phone → +1…): no match, "Invite" for people who are
 * on ExiWave, and a bare number as the notification title. Load it first: the saved account (offline,
 * instant), else the profile.
 */
export async function ensureOwnCountry(): Promise<void> {
  if (known) return
  const uid = useAuthStore.getState().userId
  let phone: string | null | undefined = queryClient.getQueryData<Me>(['me'])?.phoneNumber
  if (!phone && uid) {
    try { phone = (await listAccounts()).find((a) => a.userId === uid)?.phone } catch { /* keychain locked */ }
  }
  if (!phone && uid) {
    try { phone = (await queryClient.fetchQuery({ queryKey: ['me'], queryFn: usersApi.me, staleTime: 5 * 60_000 })).phoneNumber } catch { /* offline */ }
  }
  if (phone) { setOwnPhone(phone); known = true }
}
