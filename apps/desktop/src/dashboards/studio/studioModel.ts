// Sorts a Custom Page's agent panels into the Social Studio's surfaces: the
// content calendar, the top posts, the competitor radar, the inbox, the brief
// and the connected channels. Any other panel goes to the Analytics tab.

import { t } from '../../i18n'
import { isAgentPanel } from '../agentPanel.ts'
import { needsSignOff, safeHref, validDate } from '../outputs/outputFormat.ts'

import type {
  DashboardFeedItem,
  DashboardPanel,
  DashboardPanelOutput,
  DashboardStatusListItem,
} from '../schema'

export type StudioSource = 'calendar' | 'top' | 'radar' | 'inbox'

/** One post, message or hook, with the panel whose Bot reported it. */
export type StudioEntry = { item: DashboardFeedItem; panel: DashboardPanel; source: StudioSource }

export const entryKey = (entry: StudioEntry) => `${entry.panel.id}:${entry.item.id}`

export type StudioTab = 'calendar' | 'top' | 'inbox' | 'brief' | 'analytics'

type BriefOutput = Extract<DashboardPanelOutput, { kind: 'brief' }>

export type StudioData = {
  calendar: StudioEntry[]
  top: StudioEntry[]
  radar: StudioEntry[]
  inbox: StudioEntry[]
  brief: { panel: DashboardPanel; output: BriefOutput } | null
  channels: { panel: DashboardPanel; items: DashboardStatusListItem[] } | null
  /** Panels the studio has no surface for (charts, tables, scripts, a second brief), shown as cards. */
  extras: DashboardPanel[]
  /** When the last of these panels was reported, for the one "Synced" stamp. */
  syncedAt: string | null
}

const METRIC_LABELS: Record<string, () => string> = {
  views: () => t('Views'),
  likes: () => t('Likes'),
  saves: () => t('Saves'),
  comments: () => t('Comments'),
  shares: () => t('Shares'),
}

/** A metric's label in the app's language when it is a standard one, else as reported. */
export const metricLabel = (metric: { key: string; label: string }) =>
  METRIC_LABELS[metric.key]?.() ?? metric.label

/** "4.2×" for an outlier multiplier. */
export const outlier = (multiplier: number) => `${String(multiplier)}×`

/** A thread or a post with no picture is shown as its words, not as stand-in art. */
export const isTextOnly = (item: DashboardFeedItem) =>
  !safeHref(item.mediaUrl) && (item.format === 'thread' || item.format === 'post')

const outputOf = (panel: DashboardPanel) =>
  (panel.currentSnapshot ?? panel.lastSuccessfulSnapshot)?.output ?? null

const FEED_SOURCES: Partial<Record<string, StudioSource>> = {
  calendar: 'calendar',
  media: 'top',
  cards: 'radar',
  list: 'inbox',
}

const agentOutput = (panel: DashboardPanel) => (isAgentPanel(panel) ? outputOf(panel) : null)

/**
 * A page reads as one studio, not a grid, once a Bot reports a content calendar
 * or top posts to it. Panels the studio has no surface for stay on the page
 * under the Analytics tab rather than turning the studio back into a grid.
 */
export function isSocialStudioDashboard(panels: DashboardPanel[]): boolean {
  return panels.some((panel) => {
    const output = agentOutput(panel)

    return output?.kind === 'feed' && (output.view === 'calendar' || output.view === 'media')
  })
}

/** Puts one panel on its studio surface, or with the extras when it has none. */
function place(data: StudioData, panel: DashboardPanel) {
  const output = agentOutput(panel)
  const source = output?.kind === 'feed' ? FEED_SOURCES[output.view] : undefined

  if (output?.kind === 'feed' && source)
    data[source].push(...output.items.map((item) => ({ item, panel, source })))
  else if (output?.kind === 'brief' && !data.brief) data.brief = { panel, output }
  else if (output?.kind === 'status_list' && !data.channels)
    data.channels = { panel, items: output.items }
  else data.extras.push(panel)
}

export function studioData(panels: DashboardPanel[]): StudioData {
  const data: StudioData = {
    calendar: [],
    top: [],
    radar: [],
    inbox: [],
    brief: null,
    channels: null,
    extras: [],
    syncedAt: null,
  }

  for (const panel of panels) {
    const finishedAt = (panel.currentSnapshot ?? panel.lastSuccessfulSnapshot)?.finishedAt

    if (finishedAt && (!data.syncedAt || finishedAt > data.syncedAt)) data.syncedAt = finishedAt
    place(data, panel)
  }
  const at = (e: StudioEntry) =>
    validDate(e.item.scheduledAt ?? e.item.publishedAt)?.getTime() ?? Infinity

  data.calendar.sort((a, b) => at(a) - at(b))
  data.top.sort((a, b) => (b.item.outlierMultiplier ?? 0) - (a.item.outlierMultiplier ?? 0))

  return data
}

/** The tabs that have something to show, each with its count. */
export function studioTabs(data: StudioData): { tab: StudioTab; count: number }[] {
  const tabs: { tab: StudioTab; count: number }[] = [
    { tab: 'calendar', count: data.calendar.length },
    { tab: 'top', count: data.top.length + data.radar.length },
    { tab: 'inbox', count: data.inbox.filter((e) => e.item.unread).length || data.inbox.length },
    { tab: 'brief', count: data.channels?.items.length ?? 0 },
    { tab: 'analytics', count: data.extras.length },
  ]

  return tabs.filter(({ tab, count }) => count > 0 || (tab === 'brief' && data.brief))
}

/** What the inspector opens on: the first post waiting for sign-off, else the next one going out. */
export function defaultSelection(data: StudioData): StudioEntry | null {
  return (
    pendingEntries(data)[0] ??
    data.calendar.find((e) => e.item.status?.toLowerCase() === 'scheduled') ??
    data.top[0] ??
    data.calendar[0] ??
    null
  )
}

export const pendingEntries = (data: StudioData) =>
  data.calendar.filter((e) => needsSignOff(e.item.status))

/** Connections that are failing or about to, worst first. */
export function channelWarnings(data: StudioData): DashboardStatusListItem[] {
  const items = data.channels?.items ?? []

  return [...items.filter((i) => i.status === 'error'), ...items.filter((i) => i.status === 'warn')]
}

/** The hostname a source link is labelled with. */
export function hostOf(href: string): string {
  try {
    return new URL(href).hostname.replace(/^www\./, '')
  } catch {
    return href
  }
}

/** Two letters for an author's monogram. */
export function monogram(name: string | undefined): string {
  const words = (name ?? '')
    .replace(/^@/, '')
    .split(/[\s._-]+/)
    .filter(Boolean)

  return (
    words.length > 1 ? `${words[0][0]}${words[1][0]}` : (words[0] ?? '?').slice(0, 2)
  ).toUpperCase()
}

/** A post the backend stores in `social_posts`; a Bot-only calendar item has some other id. */
export function isMongoObjectId(id: string): boolean {
  return /^[0-9a-f]{24}$/i.test(id)
}
