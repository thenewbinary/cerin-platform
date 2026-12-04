// The bot-avatar catalog, by name (the file in each client without its extension).
// Keep in step with apps/desktop/src/lib/botAvatars.ts: same order, append only.
export const BOT_AVATARS = [
  '01-vermeer-girl',
  '02-leonardo',
  '03-mona-lisa',
  '04-venus',
  '05-rembrandt',
  '06-beethoven',
  '07-ada',
  '08-socrates',
  '09-frida',
  '10-van-gogh',
  '11-mozart',
  '12-newton',
  '13-shakespeare',
  '14-napoleon',
  '15-cleopatra',
  '16-athena',
  '17-the-scream',
  '18-american-gothic',
  '19-the-fifer',
  '20-son-of-man',
  '21-the-milkmaid',
  '22-lady-with-an-ermine',
  '23-girl-with-peaches',
  '24-the-blue-boy',
  '25-infanta',
  '26-the-swing',
  '27-the-astronomer',
  '28-the-sleeping-gypsy',
  '29-amelia-earhart',
  '30-ops',
  '31-finance',
  '32-marketing',
  '33-product',
  '34-assistant',
  '35-research',
  '36-engineering',
  '37-design',
  '38-sales',
  '39-support',
  '40-legal',
  '41-growth',
  '42-data',
  '43-security',
  '44-people',
  '45-content',
  '46-strategy',
  '47-devops',
  '48-qa',
  '49-mobile',
  '50-founder',
  '51-accounting',
  '52-partnerships',
  '53-community',
  '54-video',
  '55-brand',
  '56-analytics',
  '57-supply',
  '58-comms',
] as const

export type BotAvatar = (typeof BOT_AVATARS)[number]

// The tints a Bot's character may sit on, by name; clients own the colors.
// `none` (or no value) puts the character on a white disc; clients own the colors.
export const BOT_AVATAR_BACKGROUNDS = [
  'none',
  'sand',
  'peach',
  'rose',
  'lilac',
  'sky',
  'mint',
  'sage',
  'slate',
] as const

export type BotAvatarBackground = (typeof BOT_AVATAR_BACKGROUNDS)[number]

/** The 29 current Cerin role sprites, matching `apps/desktop/src/lib/botAvatars.ts`. */
const DERIVED_AVATARS = BOT_AVATARS.slice(29)

/** The face clients show for a conversation with no `avatar` (FNV-1a of the id). */
export function derivedAvatar(sessionId: string): BotAvatar {
  let hash = 2166136261

  for (const char of sessionId) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619) >>> 0

  return DERIVED_AVATARS[hash % DERIVED_AVATARS.length] ?? '30-ops'
}
