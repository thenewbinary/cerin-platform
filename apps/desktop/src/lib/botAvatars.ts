// Keep this order stable and only append: existing Agents derive their character from their ID.
export const BOT_AVATARS = [
  '30-ops.png',
  '31-finance.png',
  '32-marketing.png',
  '33-product.png',
  '34-assistant.png',
  '35-research.png',
  '36-engineering.png',
  '37-design.png',
  '38-sales.png',
  '39-support.png',
  '40-legal.png',
  '41-growth.png',
  '42-data.png',
  '43-security.png',
  '44-people.png',
  '45-content.png',
  '46-strategy.png',
  '47-devops.png',
  '48-qa.png',
  '49-mobile.png',
  '50-founder.png',
  '51-accounting.png',
  '52-partnerships.png',
  '53-community.png',
  '54-video.png',
  '55-brand.png',
  '56-analytics.png',
  '57-supply.png',
  '58-comms.png',
] as const

/** Only the first 29 are derived from an ID, so appending a character never changes an Agent's face. */
export const DEFAULT_BOT_AVATAR_COUNT = 29

export type BotAvatarFile = (typeof BOT_AVATARS)[number]

/** The picker's order: every character in catalog order. */
export const BOT_AVATAR_CHOICES: readonly BotAvatarFile[] = BOT_AVATARS

/** The name an Agent stores when someone picks a character: the file without its extension. */
export function botAvatarName(file: BotAvatarFile): string {
  return file.slice(0, -4)
}

// Sentence case would lowercase an acronym ("Qa").
const NAME_LABELS: Partial<Record<BotAvatarFile, string>> = {
  '47-devops.png': 'DevOps',
  '48-qa.png': 'QA',
}

/** "30-ops.png" → "Ops"; acronyms keep their capitals. */
export function botAvatarLabel(file: BotAvatarFile): string {
  const words = botAvatarName(file).slice(3).replaceAll('-', ' ')

  return NAME_LABELS[file] ?? words.charAt(0).toUpperCase() + words.slice(1)
}

export function derivedBotAvatar(agentId: string): BotAvatarFile {
  let hash = 2166136261

  for (const char of agentId) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619) >>> 0

  return BOT_AVATARS[hash % DEFAULT_BOT_AVATAR_COUNT]
}

/** The picked character when this build ships it, else the one the ID selects. */
export function botAvatarFile(agentId: string, picked?: string | null): BotAvatarFile {
  return BOT_AVATARS.find((file) => botAvatarName(file) === picked) ?? derivedBotAvatar(agentId)
}

export function botAvatarUrl(agentId: string, picked?: string | null): string {
  return `/bot-avatars/${botAvatarFile(agentId, picked)}`
}
