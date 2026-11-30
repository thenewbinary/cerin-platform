import { SERVER_MATCH_SCORE, matchScore, rankByScore } from './business-catalog-model.ts'

import type { ConnectorCatalogItem } from '../../types/business-connectors.ts'
import type { AddIntegrationKey, CatalogCategory, CatalogItem } from '../addIntegrationCatalog'
import type { PersonalConnector } from '../settings/personalCredentials'

// The connectors most teams add first. An empty search suggests these ahead of
// the rest of the catalog.
const POPULAR: readonly AddIntegrationKey[] = [
  'github',
  'aws',
  'gcp',
  'linear',
  'slack',
  'grafana',
  'sentry',
  'notion',
  'cloudflare',
  'jira',
]

export const SUGGESTION_LIMIT = 8

/** The words of a search, folded the way catalog haystacks are. */
export function searchTerms(filter: string): string[] {
  return filter.trim().toLowerCase().split(/\s+/).filter(Boolean)
}

/**
 * What the search field's dropdown lists. With nothing typed: connectors the
 * team has not added yet, popular first. While typing: every match, installed
 * or not, in catalog order.
 */
export function connectorSuggestions(
  catalog: readonly CatalogCategory[],
  filter: string,
  installed: ReadonlySet<string>,
): CatalogItem[] {
  const items = catalog.flatMap((category) => category.items)
  const terms = searchTerms(filter)

  if (terms.length > 0) {
    return items
      .filter((item) => terms.every((term) => item.haystack.includes(term)))
      .slice(0, SUGGESTION_LIMIT)
  }
  const rank = (item: CatalogItem) => {
    const index = POPULAR.indexOf(item.key)

    return index === -1 ? POPULAR.length : index
  }

  return items
    .filter((item) => !installed.has(item.key))
    .sort((a, b) => rank(a) - rank(b))
    .slice(0, SUGGESTION_LIMIT)
}

export type RankedSuggestion =
  | { kind: 'team'; key: string; name: string; item: CatalogItem }
  | { kind: 'personal'; key: string; name: string; item: PersonalConnector }
  | { kind: 'business'; key: string; name: string; item: ConnectorCatalogItem }

/**
 * What the dropdown lists while typing: every source scored together, then cut to the limit, so
 * an exact name from the catalog is never crowded out by weaker matches among Cerin's own
 * connectors. A service appears once. The page below keeps the complete results.
 */
export function rankedSuggestions(
  query: string,
  sources: {
    team: readonly CatalogItem[]
    personal: readonly { item: PersonalConnector; name: string }[]
    business: readonly ConnectorCatalogItem[]
  },
  limit = SUGGESTION_LIMIT,
): RankedSuggestion[] {
  const scored: { item: RankedSuggestion; score: number }[] = []
  const seen = new Set<string>()
  const push = (suggestion: RankedSuggestion, score: number | null) => {
    if (score === null || seen.has(suggestion.key)) return
    seen.add(suggestion.key)
    scored.push({ item: suggestion, score })
  }

  for (const item of sources.team) {
    push(
      { kind: 'team', key: item.key, name: item.name, item },
      matchScore(query, item.name, item.aliases ?? [], item.haystack),
    )
  }
  for (const { item, name } of sources.personal) {
    push(
      { kind: 'personal', key: `personal-${item.provider}`, name, item },
      matchScore(query, name, [], `${item.summary} ${item.keywords}`),
    )
  }
  for (const entry of sources.business) {
    // The server already matched it; one the client cannot explain still belongs, last.
    const score =
      matchScore(query, entry.displayName, [], `${entry.description} ${entry.keywords ?? ''}`) ??
      SERVER_MATCH_SCORE

    push({ kind: 'business', key: entry.providerId, name: entry.displayName, item: entry }, score)
  }

  return rankByScore(scored, limit)
}
