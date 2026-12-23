/**
 * Emoji search for the editor's Emoji panel (row 102): English keywords plus the common Hindi/Telugu/Tamil
 * romanised words people type ("pyaar", "navvu", "sirippu"…). Pure, tested in test/r1123-editor.test.ts.
 */
const K: [string, string][] = [
  ['smile happy navvu sirippu khush muskaan', '😀 😃 😄 😁 😊 🙂 ☺️'],
  ['laugh lol haha funny hasna navvu sirippu', '😂 🤣 😆 😹'],
  ['love heart pyaar prema anbu kadhal ishq', '❤️ 😍 🥰 😘 💕 💖 💗 💞 💓 🫶 😻'],
  ['kiss chumma muddu', '😘 😗 😚 😙 💋'],
  ['wink', '😉'],
  ['cool sunglasses swag', '😎 🆒'],
  ['sad cry rona edupu azhugai dukh', '😢 😭 😞 😔 🥺 😿 💔'],
  ['angry gussa kopam kobam mad', '😠 😡 🤬 👿 💢'],
  ['shock surprise wow omg', '😮 😲 😯 😱 🤯'],
  ['think hmm soch', '🤔 🧐'],
  ['sleep tired neend nidra thookam', '😴 🥱 💤'],
  ['sick ill bimar', '🤒 🤢 🤮 🤧 😷'],
  ['party celebrate birthday janmadin puttinaroju', '🥳 🎉 🎊 🎂 🎈 🎁 🍰'],
  ['fire hot lit aag', '🔥'],
  ['hundred perfect', '💯'],
  ['thumbs ok yes good like', '👍 👌 ✅'],
  ['no dislike bad', '👎 ❌ 🙅'],
  ['pray please thanks dhanyavad namaste vanakkam', '🙏'],
  ['clap applause', '👏 🙌'],
  ['strong muscle power', '💪'],
  ['wave hello hi bye', '👋'],
  ['eyes look see', '👀'],
  ['star sparkle', '⭐ 🌟 ✨ 💫'],
  ['sun sunny surya', '☀️ 🌞 🌅'],
  ['moon night raat', '🌙 🌛 🌚 🌃'],
  ['rain baarish varsham mazhai umbrella', '🌧️ ☔ ⛈️ 🌈'],
  ['flower phool puvvu poo rose', '🌹 🌸 🌺 🌻 🌼 💐 🌷'],
  ['tree plant nature', '🌳 🌴 🌱 🍀 🌿'],
  ['dog kutta kukka naai', '🐶 🐕'],
  ['cat billi pilli poonai', '🐱 🐈'],
  ['monkey', '🐵 🙈 🙉 🙊'],
  ['elephant haathi enugu yaanai', '🐘'],
  ['peacock mor nemali mayil', '🦚'],
  ['food khana annam saapadu', '🍛 🍲 🍕 🍔 🍜 🍱'],
  ['tea chai coffee', '☕ 🫖'],
  ['mango aam mamidi maambazham', '🥭'],
  ['sweet mithai cake', '🍬 🍭 🍰 🧁 🍩'],
  ['cricket bat', '🏏'],
  ['football soccer', '⚽'],
  ['music song gaana paata paattu', '🎵 🎶 🎧 🎤 🎸'],
  ['dance naach', '💃 🕺'],
  ['diwali diya deepam festival', '🪔 🎆 🎇 ✨'],
  ['car gaadi', '🚗 🚙'],
  ['auto rickshaw', '🛺'],
  ['plane travel flight', '✈️ 🛫 🧳'],
  ['home house ghar illu veedu', '🏠 🏡'],
  ['money paisa dabbu panam rupee', '💰 💸 💵 🪙'],
  ['phone mobile call', '📱 📞'],
  ['camera photo', '📷 📸'],
  ['gift present', '🎁'],
  ['time clock', '⏰ ⌚ ⏳'],
  ['book study read', '📚 📖 ✏️'],
  ['work office laptop', '💻 🧑‍💻 💼'],
  ['baby child bachcha', '👶 🍼'],
  ['family parivar', '👨‍👩‍👧‍👦 👪'],
  ['ok check done', '✅ ✔️ 👌'],
  ['warning alert', '⚠️ 🚨'],
  ['question', '❓ ❔'],
  ['idea light bulb', '💡'],
  ['ghost scary', '👻 💀'],
  ['poop', '💩'],
  ['clown', '🤡'],
  ['devil', '😈 👿'],
  ['angel', '😇 👼'],
  ['india flag', '🇮🇳'],
  ['hug', '🤗 🫂'],
  ['shy blush sharma', '😊 ☺️ 🫣'],
  ['money mouth rich', '🤑'],
  ['nerd', '🤓'],
  ['silent quiet secret', '🤫 🤐'],
  ['rocket launch', '🚀'],
  ['trophy win', '🏆 🥇'],
  ['victory peace', '✌️ ☮️']
]

const INDEX: { words: string[]; emojis: string[] }[] = K.map(([w, e]) => ({ words: w.split(' '), emojis: e.split(' ').filter(Boolean) }))

/** Emoji for a search: keyword prefixes ("lau" → 😂), or emoji pasted directly. At most `limit`, no repeats. */
export function searchEmoji(query: string, all: string[], limit = 120): string[] {
  const q = query.trim().toLowerCase()
  if (!q) return []
  const out: string[] = []
  const add = (e: string) => { if (!out.includes(e) && out.length < limit) out.push(e) }
  for (const row of INDEX) if (row.words.some((w) => w.startsWith(q) || (q.length >= 4 && w.includes(q)))) row.emojis.forEach(add)
  // An emoji typed or pasted into the search box.
  for (const e of all) if (q.includes(e)) add(e)
  return out
}

/** Shapes tab: plain glyphs drawn in the chosen colour (rendered by the system font, like the text tool). */
export const SHAPES = ['★', '♥', '●', '■', '▲', '◆', '⬟', '✚', '➜', '⬅', '⬆', '⬇', '✔', '✖', '☁', '☀', '⚡', '♪', '✿', '❝', '❞', '○', '□', '△'] as const
export const SHAPE_COLORS = ['#FFFFFF', '#000000', '#EF4444', '#F97316', '#FACC15', '#22C55E', '#3B82F6', '#A855F7', '#EC4899'] as const

/** Recently placed stickers (most recent first, unique by key, capped). */
export type RecentSticker = { key: string; kind: 'emoji' | 'shape' | 'image'; text?: string; color?: string; uri?: string; thumb?: string; aspect?: number }
export function pushRecentSticker(list: RecentSticker[], s: RecentSticker, max = 24): RecentSticker[] {
  return [s, ...list.filter((x) => x.key !== s.key)].slice(0, max)
}
