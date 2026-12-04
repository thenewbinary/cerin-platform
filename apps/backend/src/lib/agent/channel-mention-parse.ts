export type ChannelRouteAgent = {
  sessionId: string
  title: string
  instructions?: string
}

type HandleEntry = { sessionId: string; handle: string }

const BROADCAST_HANDLES = ['all', 'everyone', 'channel']
const AGENT_URL_RE = /\/agent\/([a-z0-9_-]{3,64})(?=$|[\s/?#),.:;!"'\]])/gi
const WORD_BEFORE_RE = /[\p{L}\p{N}_.+%-]/u
const WORD_AFTER_RE = /[\p{L}\p{N}_-]/u
const ALIAS_PUNCT_RE = /[·•|—–]/u

function splitTitleParts(title: string): string[] {
  return title.split(ALIAS_PUNCT_RE).flatMap((part) => part.split(' - '))
}

function isBoundaryBefore(ch: string): boolean {
  return ch === '' || !WORD_BEFORE_RE.test(ch)
}

function isBoundaryAfter(ch: string): boolean {
  return ch === '' || !WORD_AFTER_RE.test(ch)
}

function matchesAt(lowerText: string, atPos: number, handle: string): boolean {
  if (!lowerText.startsWith(handle, atPos + 1)) return false

  return isBoundaryAfter(lowerText[atPos + 1 + handle.length] ?? '')
}

function buildHandleTables(candidates: readonly ChannelRouteAgent[]): {
  full: HandleEntry[]
  aliases: HandleEntry[]
} {
  const full: HandleEntry[] = []
  const rawAliases: HandleEntry[] = []
  const owners = new Map<string, Set<string>>()
  const claim = (handle: string, sessionId: string) => {
    const set = owners.get(handle) ?? new Set<string>()

    set.add(sessionId)
    owners.set(handle, set)
  }

  for (const agent of candidates) {
    const clean = agent.title.trim()

    if (!clean) continue
    const fullLower = clean.toLowerCase()

    full.push({ sessionId: agent.sessionId, handle: fullLower })
    claim(fullLower, agent.sessionId)
    for (const part of splitTitleParts(clean)) {
      const alias = part.trim().toLowerCase()

      if (alias.length >= 2 && alias !== fullLower) {
        rawAliases.push({ sessionId: agent.sessionId, handle: alias })
        claim(alias, agent.sessionId)
      }
    }
  }

  const byLengthDesc = (a: HandleEntry, b: HandleEntry) => b.handle.length - a.handle.length
  const aliases = rawAliases
    .filter((entry) => (owners.get(entry.handle)?.size ?? 0) === 1)
    .toSorted(byLengthDesc)

  return { full: full.toSorted(byLengthDesc), aliases }
}

function scanAtMentions(
  lowerText: string,
  tables: { full: HandleEntry[]; aliases: HandleEntry[] },
  found: Set<string>,
): void {
  let pos = lowerText.indexOf('@')

  while (pos !== -1) {
    const before = pos === 0 ? '' : (lowerText[pos - 1] ?? '')

    if (isBoundaryBefore(before)) {
      const hit =
        tables.full.find((entry) => matchesAt(lowerText, pos, entry.handle)) ??
        tables.aliases.find((entry) => matchesAt(lowerText, pos, entry.handle))

      if (hit) {
        for (const entry of tables.full) {
          if (entry.handle === hit.handle) found.add(entry.sessionId)
        }
        found.add(hit.sessionId)
        pos = lowerText.indexOf('@', pos + 1 + hit.handle.length)
        continue
      }
    }
    pos = lowerText.indexOf('@', pos + 1)
  }
}

export function isBroadcastMention(text: string): boolean {
  if (!text.includes('@')) return false
  const lower = text.toLowerCase()
  let pos = lower.indexOf('@')

  while (pos !== -1) {
    const before = pos === 0 ? '' : (lower[pos - 1] ?? '')

    if (isBoundaryBefore(before) && BROADCAST_HANDLES.some((h) => matchesAt(lower, pos, h)))
      return true
    pos = lower.indexOf('@', pos + 1)
  }

  return false
}

/**
 * Extracts explicitly mentioned candidate bot session IDs from a message via
 * Cerin `/agent/<sessionId>` URLs, explicit metadata IDs, and `@BotName` handles.
 */
export function extractMentionedBotIds(
  text: string,
  candidates: readonly ChannelRouteAgent[],
  explicitIds: readonly string[] = [],
): string[] {
  if (candidates.length === 0) return []
  const valid = new Set(candidates.map((agent) => agent.sessionId))
  const found = new Set<string>(explicitIds.filter((id) => valid.has(id)))

  if (text) {
    for (const match of text.matchAll(AGENT_URL_RE)) {
      const id = match[1]

      if (id && valid.has(id)) found.add(id)
    }
    if (text.includes('@')) scanAtMentions(text.toLowerCase(), buildHandleTables(candidates), found)
  }

  return candidates.map((agent) => agent.sessionId).filter((id) => found.has(id))
}
