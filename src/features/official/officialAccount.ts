/**
 * The reserved "ExiWave" system account (backend V93 / OfficialAccount.java). Pure, no React, so stores and
 * models can use it too.
 *
 * 11 Dec security: only this account's broadcast carries plain (unencrypted) media links. A message or
 * status body is written by its SENDER, so any other account could put a link of its choosing there and
 * make everyone who opens it load that address (an IP/read-tracking leak). Plain media links are therefore
 * honoured only from this sender, and only over https.
 */
export const OFFICIAL_ACCOUNT_ID = '00000000-0000-0000-0000-00000000ff1c'

export function officialMediaUrl(senderId: string | null | undefined, url: unknown): string | undefined {
  return senderId === OFFICIAL_ACCOUNT_ID && typeof url === 'string' && url.startsWith('https://') ? url : undefined
}

/** A decoded status/message body with its plain mediaUrl kept only when the author is the official account. */
export function withTrustedMedia<T extends { mediaUrl?: string }>(body: T | null, authorId: string | null | undefined): T | null {
  if (!body || body.mediaUrl === undefined) return body
  return officialMediaUrl(authorId, body.mediaUrl) ? body : { ...body, mediaUrl: undefined }
}

/** The official "ExiWave" channel (backend V93). Its posts may carry a plain https picture/video from the console. */
export const OFFICIAL_CHANNEL_ID = '00000000-0000-0000-0000-00000000ff1d'

/** A channel post's console media link, kept only on the official channel and only over https. */
export function officialPostMedia(channelId: string | null | undefined, url: unknown): string | undefined {
  return channelId === OFFICIAL_CHANNEL_ID && typeof url === 'string' && url.startsWith('https://') ? url : undefined
}
