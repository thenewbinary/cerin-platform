import type { AgentTrigger } from '../../api/agent-trigger-types.ts'
import type { AgentConversation } from '../../api/agent-types.ts'
import type { InboxQuestion } from '../inbox/inboxItems.ts'

/** Home's scope: every Bot, or the one Bot a venture runs under. */
export type HomeScope = { id: 'all' } | { id: string; bot: AgentConversation }

export const HOME_SCOPE_ALL = 'all'

const scopeKey = (teamId: string) => `cerin.home.scope.${teamId}`

/**
 * All, then each named Bot, in the sidebar's order. Empty below two Bots, where
 * a scope would only repeat the whole of Home.
 */
export function homeScopes(
  rows: readonly AgentConversation[],
  isBot: (row: AgentConversation) => boolean,
): HomeScope[] {
  const seen = new Set<string>()
  const bots = rows.filter((row) => {
    if (row.archivedAt || !isBot(row) || !row.title.trim() || seen.has(row.sessionId)) return false
    seen.add(row.sessionId)

    return true
  })

  if (bots.length < 2) return []

  return [{ id: HOME_SCOPE_ALL }, ...bots.map((bot) => ({ id: bot.sessionId, bot }))]
}

/** The picked scope while its Bot is still listed, else All. */
export function homeScopeId(picked: string | null, scopes: readonly HomeScope[]): string {
  return picked && scopes.some((scope) => scope.id === picked) ? picked : HOME_SCOPE_ALL
}

export function homeStoredScope(
  teamId: string,
  storage: Pick<Storage, 'getItem'> = localStorage,
): string | null {
  try {
    return storage.getItem(scopeKey(teamId))
  } catch {
    return null
  }
}

export function homeRememberScope(
  teamId: string,
  scopeId: string,
  storage: Pick<Storage, 'setItem'> = localStorage,
) {
  try {
    storage.setItem(scopeKey(teamId), scopeId)
  } catch {
    // Storage can be unavailable; the choice then lasts for this visit.
  }
}

/** The Bot itself and the tasks filed directly under it. */
export function filterHomeRows<T extends AgentConversation>(
  rows: readonly T[],
  scopeId: string,
): readonly T[] {
  if (scopeId === HOME_SCOPE_ALL) return rows

  return rows.filter((row) => row.sessionId === scopeId || row.parentSessionId === scopeId)
}

export function filterHomeQuestions(
  questions: readonly InboxQuestion[] | null,
  scopeId: string,
  rows: readonly AgentConversation[],
): readonly InboxQuestion[] | null {
  if (!questions || scopeId === HOME_SCOPE_ALL) return questions
  const byId = new Map(rows.map((row) => [row.sessionId, row]))

  return questions.filter(
    ({ bot, conversation }) =>
      bot?.sessionId === scopeId ||
      conversation.sessionId === scopeId ||
      (conversation.parentSessionId ?? byId.get(conversation.sessionId)?.parentSessionId) ===
        scopeId,
  )
}

/** Schedules delivered into, or set up from, the Bot or one of its tasks. */
export function filterHomeTriggers(
  triggers: readonly AgentTrigger[],
  scopeId: string,
  rows: readonly AgentConversation[],
): readonly AgentTrigger[] {
  if (scopeId === HOME_SCOPE_ALL) return triggers
  const scoped = new Set(filterHomeRows(rows, scopeId).map((row) => row.sessionId))

  scoped.add(scopeId)

  return triggers.filter((trigger) => {
    const sessionId = trigger.targetSessionId ?? trigger.sourceContext?.sessionId

    return sessionId !== undefined && scoped.has(sessionId)
  })
}
