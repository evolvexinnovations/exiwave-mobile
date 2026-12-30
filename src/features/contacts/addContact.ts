import { contactsApi, phoneDigest } from '../../modules/contacts'
import type { ContactView, DiscoveredContact } from '../../modules/types'
import { queryClient } from '../../core/query'
import { toE164 } from '../../shared/phone'
import { ensureOwnCountry } from './ownCountry'
import { useSavedContacts } from './savedContacts'
import { rememberPhonebookName } from './phonebook'
import { savePhoneContact } from './phoneSync'
import { cleanName, type SaveOutcome } from './phoneSyncModel'

/** Is this one number on ExiWave? (hashed on the phone). null = not on ExiWave. */
export async function lookupNumber(phone: string): Promise<DiscoveredContact | null> {
  await ensureOwnCountry()
  const e164 = toE164(phone)
  if (!e164) return null
  const [m] = await contactsApi.discover([e164])
  if (!m) return null
  return m.digest === (await phoneDigest(e164)) ? m : null
}

/**
 * Save a contact EVERYWHERE, in one step (rows 43, 44, 77–80, 121–125, 23 Nov):
 *  1. on ExiWave → your ExiWave contacts under this name (the name then shows in chats, the chat header,
 *     group messages and calls); not on ExiWave → kept in ExiWave (New Chat lists it with Invite),
 *  2. the phone's address book (added, or the existing entry with the same number renamed — no duplicate),
 *  3. the app-wide "name from your phone book" map, so every screen shows the new name at once.
 * `userId` skips the lookup when the caller already knows who it is (Contact Info). A failure on the
 * phone side never undoes the ExiWave save; the outcome says what happened on each side.
 */
export async function saveContactEverywhere(input: {
  name: string
  phone: string
  userId?: string | null
  note?: string
  emails?: string[]
  org?: string
  toPhone?: boolean
  /** When the number is already in the phone under another name: rename it, or keep it as it is. */
  existing?: 'rename' | 'keep'
}): Promise<SaveOutcome> {
  await ensureOwnCountry()
  const name = cleanName(input.name)
  const e164 = toE164(input.phone) ?? input.phone
  let userId = input.userId ?? null
  if (input.userId === undefined) { try { userId = (await lookupNumber(e164))?.userId ?? null } catch { userId = null } }

  let exi: SaveOutcome['exi'] = 'local'
  let exiExisted = false
  if (userId) {
    exiExisted = (queryClient.getQueryData<ContactView[]>(['contacts']) ?? []).some((c) => c.userId === userId)
    try {
      await contactsApi.add(userId, name)
      exi = 'contact'
    } catch { exi = 'failed' }
    void queryClient.invalidateQueries({ queryKey: ['contacts'] })
  }
  // Kept on this phone too: the note, and numbers that aren't on ExiWave yet (also a fallback when offline).
  const kept = useSavedContacts.getState().items.find((x) => x.phone === e164)?.note
  useSavedContacts.getState().save({ phone: e164, name, note: input.note ?? kept, userId })

  const phone = input.toPhone === false ? null : await savePhoneContact({ name, phone: e164, emails: input.emails, note: input.note, org: input.org, existing: input.existing })
  // In the phone book now under this name: every screen that shows phone-book names updates at once.
  if (userId && (phone === 'added' || phone === 'updated' || phone === 'unchanged')) rememberPhonebookName(userId, name)
  return { exi, exiExisted, phone, userId, e164, name }
}
