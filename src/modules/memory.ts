import { apiGet, apiPost, apiPatch, apiDelete, apiPut } from '../core/http/client'
import type { MemorySetting, MemoryEntry, Page } from './types'

export const memoryApi = {
  setting: () => apiGet<MemorySetting>('/memory/setting'),
  setEnabled: (enabled: boolean) => apiPut<MemorySetting>('/memory/setting', { enabled }),
  list: (page = 0, size = 50) => apiGet<Page<MemoryEntry>>('/memory/entries', { params: { page, size } }),
  add: (content: string) => apiPost<MemoryEntry>('/memory/entries', { content }),
  correct: (id: string, content: string) => apiPatch<MemoryEntry>(`/memory/entries/${id}`, { content }),
  remove: (id: string) => apiDelete<void>(`/memory/entries/${id}`)
}
