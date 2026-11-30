// What the Connectors catalog does with business catalog pages: grouping, state, the one service
// a catalog entry belongs to, and match ranking. No JSX, so `node --test` loads it directly.

import { t } from '../../i18n/index.ts'
import { BUSINESS_GROUP_IDS } from '../../types/business-connectors.ts'
import { isNativePersonalProvider } from '../../types/personal-credentials.ts'

import type {
  BusinessConnectorCatalogPage,
  BusinessGroupId,
  ConnectorCatalogItem,
} from '../../types/business-connectors.ts'

export function isBusinessGroup(value: unknown): value is BusinessGroupId {
  return (BUSINESS_GROUP_IDS as readonly unknown[]).includes(value)
}

/** The group an entry is filed under; one the client does not know reads as Other. */
export function groupOf(entry: Pick<ConnectorCatalogItem, 'group'>): BusinessGroupId {
  return isBusinessGroup(entry.group) ? entry.group : 'other'
}

export function groupLabel(group: BusinessGroupId): string {
  switch (group) {
    case 'social':
      return t('Social media')
    case 'finance':
      return t('Finance & payments')
    case 'accounting':
      return t('Accounting')
    case 'crm':
      return t('Sales & CRM')
    case 'files':
      return t('Files & storage')
    case 'productivity':
      return t('Productivity')
    case 'commerce':
      return t('Commerce')
    case 'support':
      return t('Customer support')
    case 'other':
      return t('Other business tools')
  }
}

export type EntryState = 'connected' | 'available' | 'setup_required' | 'unavailable'

/**
 * The server's verdict, never a guess from auth modes or categories. Any saved account means
 * there is something to manage; a status this client does not know offers information only.
 */
export function entryState(entry: ConnectorCatalogItem): EntryState {
  if (entry.status === 'connected' || entry.connectedAccounts.length > 0) return 'connected'
  if (entry.status === 'available') return 'available'
  if (entry.status === 'setup_required') return 'setup_required'

  return 'unavailable'
}

/** Whether a new connection may start: the server said so in both status and action. */
export function canStart(entry: ConnectorCatalogItem): boolean {
  if (!entry.connect.mode) return false
  if (entryState(entry) === 'available') return entry.connect.action === 'connect'

  return (
    entryState(entry) === 'connected' &&
    entry.connect.canAddAnother &&
    entry.connect.action === 'add_another'
  )
}

/** Any account the server says needs attention, even beside a healthy one. */
export function needsAttention(entry: ConnectorCatalogItem): boolean {
  return entry.connectedAccounts.some((account) => account.status === 'needs_attention')
}

/** The row's action word: what opening it leads to. */
export function rowActionLabel(entry: ConnectorCatalogItem): string {
  const state = entryState(entry)

  if (state === 'connected') return t('Manage')
  if (state === 'available' && canStart(entry)) return t('Connect')

  return t('Details')
}

/** The one-line state a row shows under its name. */
export function stateLine(entry: ConnectorCatalogItem): string | null {
  switch (entryState(entry)) {
    case 'setup_required':
      return t('Setup required')
    case 'unavailable':
      return t('Unavailable')
    case 'connected':
    case 'available':
      return null
  }
}

/** A reason that clears by itself: reading the catalog again may help. */
export function reasonIsTransient(entry: ConnectorCatalogItem): boolean {
  return (
    entryState(entry) === 'unavailable' &&
    (entry.statusReasonCode === 'source_unavailable' || entry.statusReasonCode === 'catalog_stale')
  )
}

/**
 * Why a service cannot be connected yet, one approved line per state, without blaming the member
 * or naming internals (auth modes, configs and reason codes stay out of the text).
 */
export function reasonText(entry: ConnectorCatalogItem): string | null {
  switch (entryState(entry)) {
    case 'setup_required':
      return t('This app needs setup before you can connect it.')
    case 'unavailable':
      return reasonIsTransient(entry)
        ? t('Not available right now.')
        : t("Cerin can't connect to this app yet.")
    case 'connected':
    case 'available':
      return null
  }
}

/** What the service's data access amounts to, when the server says. */
export function capabilityText(entry: ConnectorCatalogItem): string | null {
  switch (entry.capability?.summary) {
    case 'data_access':
      return t('Read access')
    case 'limited':
      return t('Limited access')
    case 'writes_need_approval':
      return t('Changes need approval')
    case 'unavailable':
      return t('Unavailable')
    case 'unknown':
    case undefined:
      return null
  }
}

/** Every entry of a page sequence once, in server order. Pages may repeat a service. */
export function entriesOf(pages: readonly BusinessConnectorCatalogPage[]): ConnectorCatalogItem[] {
  const seen = new Set<string>()
  const out: ConnectorCatalogItem[] = []

  for (const page of pages) {
    for (const entry of page.entries) {
      if (seen.has(entry.providerId)) continue
      seen.add(entry.providerId)
      out.push(entry)
    }
  }

  return out
}

// Reviewed exact toolkit slugs that are the same service as a connector Cerin already lists.
// It only decides which existing row a catalog entry joins, never whether an entry exists: an
// unmapped toolkit renders as its own service. A suffixed variant (`notion_mcp`) is a different
// toolkit and stays separate.
const SAME_SERVICE: Record<string, string> = {
  asana: 'asana',
  betterstack: 'betterstack',
  cloudflare: 'cloudflare',
  discord: 'discord',
  github: 'github',
  gitlab: 'gitlab',
  gmail: 'gmail',
  googlecalendar: 'google-calendar',
  googledrive: 'google-drive',
  grafana: 'grafana',
  jira: 'jira',
  linear: 'linear',
  mongodb: 'mongodb',
  notion: 'notion',
  posthog: 'posthog',
  resend: 'resend',
  sentry: 'sentry',
  slack: 'slack',
  trello: 'trello',
  upstash: 'upstash',
  vanta: 'vanta',
}

/**
 * The existing Cerin service a catalog entry belongs to, if that service is listed here. The
 * entry keeps its own provider id; it is only shown inside that service rather than beside it.
 */
export function serviceKeyOf(
  entry: Pick<ConnectorCatalogItem, 'providerId' | 'toolkit' | 'collision'>,
  listed: ReadonlySet<string>,
): string | null {
  // A legacy alias (Gmail, Drive, Calendar) is that service's own personal path.
  if (isNativePersonalProvider(entry.providerId) && listed.has(entry.providerId)) {
    return entry.providerId
  }
  const declared = entry.collision?.nativeServiceKey

  if (declared && listed.has(declared)) return declared
  const reviewed = SAME_SERVICE[entry.toolkit]

  return reviewed && listed.has(reviewed) ? reviewed : null
}

/** A set with one member added or removed. */
export function toggled<T>(set: ReadonlySet<T>, member: T, on: boolean): Set<T> {
  const next = new Set(set)

  if (on) next.add(member)
  else next.delete(member)

  return next
}

const STATE_ORDER: Record<EntryState, number> = {
  connected: 0,
  available: 1,
  setup_required: 2,
  unavailable: 3,
}

export const PREVIEW_ROWS = 6

/**
 * A group's resting preview: connected and connectable services first, by the server's rank.
 * Setup-required and unavailable ones wait for Show all or a search, unless the group has
 * nothing else: then they preview as they are, so the group never shows a heading alone.
 */
export function previewOf(
  entries: readonly ConnectorCatalogItem[],
  limit = PREVIEW_ROWS,
): ConnectorCatalogItem[] {
  const byRank = [...entries].sort(
    (a, b) => STATE_ORDER[entryState(a)] - STATE_ORDER[entryState(b)] || a.rank - b.rank,
  )
  const ready = byRank.filter((entry) => {
    const state = entryState(entry)

    return state === 'connected' || state === 'available'
  })

  return (ready.length > 0 ? ready : byRank).slice(0, limit)
}

/** Fold text the way search terms are folded. */
export function fold(text: string): string {
  return text.normalize('NFKD').toLowerCase().replace(/\s+/g, ' ').trim()
}

/**
 * How well a query names a service: 0 is the exact name or a listed alias, then a name that
 * starts with it, a name word that does, the name containing every word, and last the rest of
 * its text. null: no match here. Lower is better, whatever the source.
 */
export function matchScore(
  query: string,
  name: string,
  aliases: readonly string[],
  haystack: string,
): number | null {
  const q = fold(query)

  if (!q) return null
  const n = fold(name)

  if (n === q || aliases.some((alias) => fold(alias) === q)) return 0
  if (n.startsWith(q)) return 1
  if (n.split(/[\s/&()-]+/).some((word) => word.startsWith(q))) return 2
  const terms = q.split(' ')

  if (terms.every((term) => n.includes(term))) return 3
  const all = `${n} ${aliases.map(fold).join(' ')} ${fold(haystack)}`

  return terms.every((term) => all.includes(term)) ? 4 : null
}

/** A server match the client cannot explain still ranks, after everything it can. */
export const SERVER_MATCH_SCORE = 5

/** Sort by score, keeping each source's own order among equals; then cut to the limit. */
export function rankByScore<T>(items: readonly { item: T; score: number }[], limit: number): T[] {
  return items
    .map((entry, index) => ({ ...entry, index }))
    .sort((a, b) => a.score - b.score || a.index - b.index)
    .slice(0, limit)
    .map((entry) => entry.item)
}
