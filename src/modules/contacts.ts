import { apiGet, apiPost, apiDelete, apiPut } from '../core/http/client'
import * as Crypto from 'expo-crypto'
import type { ContactView, BlockView, DiscoveredContact, Page } from './types'

/** SHA-256 hex of an E.164 number, computed on-device for privacy-preserving discovery. */
export async function phoneDigest(e164: string): Promise<string> {
  return Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, e164)
}

const DISCOVER_CHUNK = 500 // backend caps each /contacts/discover call at 500 digests

export const contactsApi = {
  /** Discover which of the given E.164 numbers are on ExiWave. Hashes on-device; chunks to the cap. */
  async discover(phoneNumbers: string[]): Promise<DiscoveredContact[]> {
    return (await contactsApi.discoverFull(phoneNumbers)).matches
  },
  /**
   * Same, plus which of the asked numbers is the caller's OWN registered number (TC-324: `selfDigest` from the
   * server — your own account is never a "match", which must not be read as "not on ExiWave").
   */
  async discoverFull(phoneNumbers: string[]): Promise<{ matches: DiscoveredContact[]; selfDigests: string[] }> {
    const digests = await Promise.all(phoneNumbers.map(phoneDigest))
    const matches: DiscoveredContact[] = []
    const selfDigests: string[] = []
    for (let i = 0; i < digests.length; i += DISCOVER_CHUNK) {
      const chunk = digests.slice(i, i + DISCOVER_CHUNK)
      const res = await apiPost<{ matches: DiscoveredContact[]; selfDigest?: string | null }>('/contacts/discover', { digests: chunk })
      matches.push(...res.matches)
      if (res.selfDigest) selfDigests.push(res.selfDigest.toLowerCase())
    }
    return { matches, selfDigests }
  },
  /** Discover pre-hashed digests in server-sized chunks, reporting each chunk as it succeeds (a later failure keeps earlier results). */
  async discoverDigests(digests: string[], onChunk: (chunk: string[], found: DiscoveredContact[]) => void): Promise<void> {
    for (let i = 0; i < digests.length; i += DISCOVER_CHUNK) {
      const chunk = digests.slice(i, i + DISCOVER_CHUNK)
      const res = await apiPost<{ matches: DiscoveredContact[] }>('/contacts/discover', { digests: chunk })
      onChunk(chunk, res.matches)
    }
  },
  list: (page = 0, size = 50) => apiGet<Page<ContactView>>('/contacts', { params: { page, size } }),
  add: (userId: string, alias?: string) => apiPost<ContactView>('/contacts', { userId, alias }),
  remove: (userId: string) => apiDelete<void>(`/contacts/${userId}`),
  blocks: (page = 0, size = 50) => apiGet<Page<BlockView>>('/contacts/blocks', { params: { page, size } }),
  block: (userId: string) => apiPut<void>(`/contacts/blocks/${userId}`),
  unblock: (userId: string) => apiDelete<void>(`/contacts/blocks/${userId}`)
}
