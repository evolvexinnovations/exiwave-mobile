/** The chat a tray notification belongs to ("direct:<id>" / "group:<id>"), or null when it isn't a chat message. */
export function trayKeyOf(d: Record<string, unknown> | undefined): string | null {
  if (!d || d.type !== 'message.new') return null
  const group = typeof d.groupId === 'string' && d.groupId ? d.groupId : null
  if (group) return 'group:' + group
  const sender = typeof d.senderId === 'string' && d.senderId ? d.senderId : null
  return sender ? 'direct:' + sender : null
}
