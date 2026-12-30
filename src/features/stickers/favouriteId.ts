import nacl from 'tweetnacl'

/** Pure: the same sticker always gets the same id (a hash of its bytes), so it's saved to Favourites once. */
export function favouriteIdForBytes(bytes: Uint8Array): string {
  const h = nacl.hash(bytes)
  let hex = ''
  for (let i = 0; i < 16; i++) hex += h[i].toString(16).padStart(2, '0')
  return `sha_${hex}`
}

/** Pure: emoji stickers are saved by the emoji itself. */
export function favouriteIdForEmoji(emoji: string): string {
  return `emoji_${emoji.trim()}`
}

export function favouriteExt(mime?: string): string {
  if (mime === 'image/gif') return 'gif'
  if (mime === 'image/png') return 'png'
  return 'webp'
}
