import { useState } from 'react'

import {
  filterHomeQuestions,
  filterHomeRows,
  filterHomeTriggers,
  homeRememberScope,
  homeScopeId,
  homeScopes,
  homeStoredScope,
} from './businessHomeScope.ts'

import type { AgentTrigger } from '../../api/agent-trigger-types.ts'
import type { AgentConversation } from '../../api/agent-types.ts'
import type { InboxQuestion } from '../inbox/inboxItems.ts'

/**
 * The team's Home scope, kept per team; All until a stored Bot is listed
 * again. Its filters narrow what Home shows to that Bot and its work.
 */
export function useHomeScope<T extends AgentConversation>(
  teamId: string,
  rows: readonly T[],
  isBot: (row: AgentConversation) => boolean,
) {
  const [picked, setPicked] = useState<Record<string, string>>({})
  const scopes = homeScopes(rows, isBot)
  const scopeId = homeScopeId(picked[teamId] ?? homeStoredScope(teamId), scopes)
  const pick = (id: string) => {
    homeRememberScope(teamId, id)
    setPicked((current) => ({ ...current, [teamId]: id }))
  }

  return {
    scopes,
    scopeId,
    pick,
    rows: filterHomeRows(rows, scopeId),
    questions: (questions: readonly InboxQuestion[] | null) =>
      filterHomeQuestions(questions, scopeId, rows),
    triggers: (triggers: readonly AgentTrigger[]) => filterHomeTriggers(triggers, scopeId, rows),
  }
}
