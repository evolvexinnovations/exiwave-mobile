import { apiGet, apiPost, apiPatch, apiDelete, apiPut } from '../core/http/client'
import type { ListView, ListDetail, ListItemView, ListShareView, ReminderView, ReminderKind, ReminderRecurrence, Page } from './types'

export const listsApi = {
  create: (name: string) => apiPost<ListView>('/lists', { name }),
  mine: (page = 0, size = 50) => apiGet<Page<ListView>>('/lists', { params: { page, size } }),
  get: (id: string) => apiGet<ListDetail>(`/lists/${id}`),
  rename: (id: string, name: string) => apiPatch<ListView>(`/lists/${id}`, { name }),
  remove: (id: string) => apiDelete<void>(`/lists/${id}`),
  addItem: (id: string, body: { text: string; quantity?: string; clientItemId?: string }) => apiPost<ListItemView>(`/lists/${id}/items`, body),
  updateItem: (id: string, itemId: string, body: { text?: string; quantity?: string; completed?: boolean }) => apiPatch<ListItemView>(`/lists/${id}/items/${itemId}`, body),
  removeItem: (id: string, itemId: string) => apiDelete<void>(`/lists/${id}/items/${itemId}`),
  share: (id: string, userId: string, permission: 'VIEW' | 'EDIT') => apiPut<ListShareView>(`/lists/${id}/shares`, { userId, permission }),
  unshare: (id: string, userId: string) => apiDelete<void>(`/lists/${id}/shares/${userId}`)
}

export const remindersApi = {
  create: (body: { label: string; dueAt: string; timezone: string; clientReminderId?: string; kind?: ReminderKind; recurrence?: ReminderRecurrence }) => apiPost<ReminderView>('/reminders', body),
  get: (id: string) => apiGet<ReminderView>(`/reminders/${id}`),
  list: (state?: string, page = 0, size = 100) => apiGet<Page<ReminderView>>('/reminders', { params: { state, page, size } }),
  update: (id: string, body: { label?: string; dueAt?: string; timezone?: string; kind?: ReminderKind; recurrence?: ReminderRecurrence }) => apiPatch<ReminderView>(`/reminders/${id}`, body),
  cancel: (id: string) => apiDelete<void>(`/reminders/${id}`)
}
