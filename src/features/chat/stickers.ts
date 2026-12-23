/**
 * Stickers. Two kinds, both carried in the normal E2E message body:
 *  - emoji stickers: a single big emoji (`body.text`, `body.sticker = true`) — zero assets, always
 *    available, renders at 120px with no bubble (WhatsApp "large emoji" feel);
 *  - image stickers: a PNG/WebP picked from the phone (`body.sticker = true` + an image attachment),
 *    rendered at 160px with no bubble. Users build their own packs ("My stickers") from any photo.
 */
import { tNow } from '../../core/i18n'

// `title` is a getter so it always reflects the current app language (the chat screen re-renders on change).
export const STICKER_PACKS: { key: string; readonly title: string; emojis: string[] }[] = [
  { key: 'love', get title() { return tNow('stickers.love') }, emojis: ['❤️', '😍', '🥰', '😘', '💕', '💖', '💝', '😻', '🫶', '💋', '🌹', '💐', '🧸', '💞', '💘', '🥹'] },
  { key: 'happy', get title() { return tNow('stickers.happy') }, emojis: ['😂', '🤣', '😁', '😄', '🤩', '😎', '🥳', '🎉', '🙌', '👏', '💃', '🕺', '🎊', '✨', '🌟', '😜'] },
  { key: 'mood', get title() { return tNow('stickers.mood') }, emojis: ['😴', '🥱', '😤', '😭', '😢', '🥺', '😡', '🤯', '🫠', '😶‍🌫️', '🤔', '🙄', '😬', '🫣', '😇', '🤫'] },
  { key: 'react', get title() { return tNow('stickers.react') }, emojis: ['👍', '👎', '👌', '🙏', '🤝', '💪', '🔥', '💯', '✅', '❌', '🫡', '👀', '🤞', '🤌', '👋', '🙋'] },
  { key: 'india', get title() { return tNow('stickers.desi') }, emojis: ['🪔', '🙏🏽', '🥭', '🍛', '🫖', '☕', '🏏', '🛺', '🐘', '🦚', '🌺', '🎆', '🪁', '🧿', '🥥', '🍬'] },
  { key: 'work', get title() { return tNow('stickers.work') }, emojis: ['💻', '📱', '📞', '📅', '✍️', '📊', '🚀', '🧠', '⏰', '📌', '📣', '🏆', '🎯', '🧾', '💸', '🛠️'] }
]

export const QUICK_REACTIONS = ['❤️', '😂', '😮', '😢', '🙏', '👍']
