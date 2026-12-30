import { Platform } from 'react-native'
import * as Contacts from 'expo-contacts/legacy' // SDK 57: the root module's functions throw at runtime
import { toE164 } from '../../shared/phone'
import { withSystemDialog } from '../security/systemDialogs'
import { ensureOwnCountry } from './ownCountry'
import { cleanName, planPhoneWrite, splitName, type PhoneBookContact, type PhoneSyncResult } from './phoneSyncModel'

export type { PhoneSyncResult }

/**
 * Write a contact saved in ExiWave into the phone's own address book (rows 44, 80, 121–125, 23 Nov):
 *  - asks for contacts access when it can; denied → 'denied' (the ExiWave save still stands, the caller
 *    says clearly that phone sync did not happen),
 *  - finds an existing phone contact with the same number (normalised to E.164, so any format matches)
 *    and renames it instead of creating a duplicate; same name → nothing to do,
 *  - otherwise adds a new phone contact with the name and number (no system form, no app switch).
 * Never throws.
 */
export async function savePhoneContact(input: { name: string; phone: string; emails?: string[]; note?: string; org?: string; existing?: 'rename' | 'keep' }): Promise<PhoneSyncResult> {
  if (Platform.OS === 'web') return 'unavailable'
  const name = cleanName(input.name)
  try {
    await ensureOwnCountry()
    const e164 = toE164(input.phone)
    if (!name || !e164) return 'failed'
    let perm = await Contacts.getPermissionsAsync()
    // A system dialog of ours: marked so the app lock doesn't treat it as leaving ExiWave and put a fingerprint
    // prompt over the save (TC-319: the prompt shown while the app was still paused crashed it).
    if (perm.status !== 'granted' && perm.canAskAgain !== false) perm = await withSystemDialog(() => Contacts.requestPermissionsAsync())
    if (perm.status !== 'granted') return 'denied'

    const { data } = await Contacts.getContactsAsync({ fields: [Contacts.Fields.PhoneNumbers, Contacts.Fields.Name, Contacts.Fields.FirstName, Contacts.Fields.LastName] })
    const entries: PhoneBookContact[] = []
    for (const c of data) {
      if (!c.id) continue
      const numbers = (c.phoneNumbers ?? []).map((p) => (p.number ?? p.digits ?? '').trim()).filter(Boolean)
      if (numbers.length) entries.push({ id: c.id, name: (c.name || [c.firstName, c.lastName].filter(Boolean).join(' ')).trim(), numbers })
    }
    const plan = planPhoneWrite(entries, name, e164, (raw) => toE164(raw))
    const parts = splitName(name)
    if (plan.action === 'none') return 'unchanged'
    if (plan.action === 'update') {
      // The person chose "Keep '<existing name>'" when asked: the phone's entry is not touched (TC-319: never
      // overwrite silently — the caller asks first, see phoneDuplicate).
      if (input.existing === 'keep') return 'unchanged'
      await Contacts.updateContactAsync({ id: plan.id, name, firstName: parts.firstName, middleName: '', lastName: parts.lastName ?? '' })
      return 'updated'
    }
    await Contacts.addContactAsync({
      contactType: Contacts.ContactTypes.Person,
      name,
      firstName: parts.firstName,
      ...(parts.lastName ? { lastName: parts.lastName } : {}),
      phoneNumbers: [{ number: e164, label: 'mobile', isPrimary: true }],
      ...(input.emails?.length ? { emails: input.emails.map((email) => ({ email, label: 'home' })) } : {}),
      ...(input.note?.trim() ? { note: input.note.trim() } : {}),
      ...(input.org?.trim() ? { company: input.org.trim() } : {})
    } as Contacts.Contact)
    return 'added'
  } catch {
    return 'failed'
  }
}

/**
 * TC-319: is this number already in the phone's contacts, and under which name? Asked BEFORE saving so the person
 * decides (update the name / keep the existing one / cancel) instead of an entry being overwritten silently.
 * null = not there (or no access — then nothing will be written to the phone anyway).
 */
export async function phoneDuplicate(phone: string, name: string): Promise<{ id: string; name: string; sameName: boolean } | null> {
  if (Platform.OS === 'web') return null
  try {
    await ensureOwnCountry()
    const e164 = toE164(phone)
    if (!e164) return null
    let perm = await Contacts.getPermissionsAsync()
    if (perm.status !== 'granted' && perm.canAskAgain !== false) perm = await withSystemDialog(() => Contacts.requestPermissionsAsync())
    if (perm.status !== 'granted') return null
    const { data } = await Contacts.getContactsAsync({ fields: [Contacts.Fields.PhoneNumbers, Contacts.Fields.Name, Contacts.Fields.FirstName, Contacts.Fields.LastName] })
    const entries: PhoneBookContact[] = []
    for (const c of data) {
      if (!c.id) continue
      const numbers = (c.phoneNumbers ?? []).map((p) => (p.number ?? p.digits ?? '').trim()).filter(Boolean)
      if (numbers.length) entries.push({ id: c.id, name: (c.name || [c.firstName, c.lastName].filter(Boolean).join(' ')).trim(), numbers })
    }
    const plan = planPhoneWrite(entries, cleanName(name), e164, (raw) => toE164(raw))
    if (plan.action === 'add') return null
    const found = entries.find((x) => x.id === plan.id)
    return { id: plan.id, name: found?.name ?? '', sameName: plan.action === 'none' }
  } catch { return null }
}
