/**
 * Pure: who to show on a reply's quote. The sender's app writes the quoted person's name as IT sees them
 * (its own contact name, or its own "You"), which is wrong on the other phones. So each phone works it out:
 *  1. the quoted message is here → "You" if it's mine, else that sender's name as this phone knows them;
 *  2. otherwise the quoted person's id (newer apps send it) → "You" or their name;
 *  3. otherwise (old app, message gone) the name that came with the reply.
 */
export function replyAuthorLabel(
  reply: { author?: string; authorId?: string },
  target: { fromMe: boolean; senderId: string } | undefined,
  myId: string | null,
  you: string,
  nameOf: (userId: string) => string
): string {
  if (target) return target.fromMe ? you : nameOf(target.senderId)
  if (reply.authorId) return myId && reply.authorId === myId ? you : nameOf(reply.authorId)
  return reply.author ?? ''
}
