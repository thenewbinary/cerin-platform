import { attentionInputRequests } from '../../lib/agentInputRequests.ts'
import { runtimeBackgroundRunning, runtimeTurnActive } from '../../lib/runtimeExecution.ts'

import type { AgentTrigger } from '../../api/agent-trigger-types.ts'
import type { AgentConversation } from '../../api/agent-types.ts'
import type {
  CerinDashboardDetail,
  DashboardPanel,
  DashboardPanelSnapshot,
} from '../../dashboards/schema.ts'
import type { RuntimeExecution } from '../../lib/runtimeExecution.ts'

export type HomePeriod = '7d' | '30d'
export type HomeWorkState = 'running' | 'waiting' | 'attention' | 'recent' | 'idle'

/** Replies older than this are history, not work in motion. */
export const RECENT_REPLY_MS = 24 * 60 * 60_000

/** A quiet runtime is not proof that a task succeeded. */
export function homeWorkState(
  row: AgentConversation,
  live: RuntimeExecution | undefined,
  now: number,
): HomeWorkState {
  const runtime = live ?? row.runtimeState

  if (attentionInputRequests(row).length) return 'waiting'
  if (row.activeRun || runtimeTurnActive(runtime) || runtimeBackgroundRunning(runtime))
    return 'running'
  if (
    runtime &&
    (['disconnected', 'interrupted', 'unknown', 'unsupported'].includes(runtime.state) ||
      ['failed', 'resume_failed', 'resume_disconnected', 'stopped'].includes(runtime.phase ?? ''))
  )
    return 'attention'
  const last = Date.parse(row.lastActiveAt)

  if (
    (row.activitySeq ?? 0) > 0 &&
    runtime &&
    ['idle', 'dormant'].includes(runtime.state) &&
    Number.isFinite(last) &&
    now - last <= RECENT_REPLY_MS
  )
    return 'recent'

  return 'idle'
}

export function nextHomeTriggers(triggers: readonly AgentTrigger[], now: number) {
  return triggers
    .filter(
      (trigger) =>
        trigger.enabled &&
        trigger.triggerType === 'cron' &&
        trigger.executionAuthorizationStatus !== 'invalid' &&
        (!trigger.expiresAt || Date.parse(trigger.expiresAt) > now) &&
        trigger.nextRunAt &&
        Number.isFinite(Date.parse(trigger.nextRunAt)) &&
        Date.parse(trigger.nextRunAt) >= now,
    )
    .sort((a, b) => Date.parse(a.nextRunAt!) - Date.parse(b.nextRunAt!))
}

export type HomePanelState = {
  state: 'current' | 'stale' | 'running' | 'failed' | 'empty'
  snapshot: DashboardPanelSnapshot | null
}

/** Never replace a failed refresh with a silently successful-looking cached chart. */
export function homePanelState(panel: DashboardPanel, now: number): HomePanelState {
  const current = panel.currentSnapshot

  if (!current) return { state: 'empty', snapshot: null }
  if (current.status === 'failed') return { state: 'failed', snapshot: null }
  if (current.status === 'running') return { state: 'running', snapshot: null }
  if (!current.output || current.scriptVersion !== panel.scriptVersion)
    return { state: 'empty', snapshot: null }
  const at = snapshotTime(current)

  return {
    state: at === null || now - at > 60 * 60_000 ? 'stale' : 'current',
    snapshot: current,
  }
}

export function snapshotTime(snapshot: DashboardPanelSnapshot): number | null {
  const at = Date.parse(snapshot.finishedAt ?? snapshot.executedAt ?? snapshot.requestedAt)

  return Number.isFinite(at) ? at : null
}

/** The fields Home reads from a TanStack query; a plain object in tests. */
export type HomeRead<T> = {
  data?: T
  isError: boolean
  isPending: boolean
  dataUpdatedAt: number
}

export type HomeDashboardRead = {
  dashboard: { id: string; name: string }
  read: HomeRead<CerinDashboardDetail>
}

export type HomeBusinessPanel = {
  panel: DashboardPanel
  dashboard: { id: string; name: string }
  /** The dashboard read failed: anything it holds is a previous answer. */
  readFailed: boolean
  reading: HomePanelState
  /** The viewer may change this panel's dashboard, so Home offers to remove it. */
  canEdit: boolean
}

const PANEL_ORDER: Record<HomePanelState['state'], number> = {
  current: 0,
  stale: 1,
  running: 2,
  empty: 3,
  failed: 4,
}

/**
 * Charts lead Home; single values sit in a compact row beneath them. Panels
 * with verified data come first. Tables stay on their dashboard.
 */
export function homeBusinessPanels(details: readonly HomeDashboardRead[], now: number) {
  const all = details.flatMap(({ dashboard, read }) =>
    (read.data?.panels ?? []).map((panel) => ({
      panel,
      dashboard,
      readFailed: read.isError,
      canEdit: read.data?.canEdit === true,
      reading: read.isError
        ? { state: 'failed' as const, snapshot: null }
        : homePanelState(panel, now),
    })),
  )
  const order = (a: HomeBusinessPanel, b: HomeBusinessPanel) =>
    PANEL_ORDER[a.reading.state] - PANEL_ORDER[b.reading.state]

  return {
    charts: all.filter((item) => item.panel.kind === 'chart').sort(order),
    values: all.filter((item) => item.panel.kind === 'scalar').sort(order),
    /** Dashboards whose read failed with nothing previously read to show. */
    unreadable: details
      .filter(({ read }) => read.isError && !read.data)
      .map(({ dashboard }) => dashboard),
  }
}

export type HomeActivityDay = { date: string; active: number }

/**
 * What the daily counts say on their own: the latest day, the busiest day and
 * how many days had any activity. Days are never summed: a conversation active
 * on several days is counted on each of them.
 */
export function homeActivitySummary(days: readonly HomeActivityDay[]) {
  const valid = days.filter((day) => Number.isFinite(day.active) && day.active >= 0)

  if (!valid.length) return null
  const latest = valid[valid.length - 1]
  // The most recent of equally busy days.
  const busiest = valid.reduce((best, day) => (day.active >= best.active ? day : best), valid[0])
  const activeDays = valid.filter((day) => day.active > 0).length

  return {
    first: valid[0].date,
    latest,
    busiest: busiest.active > 0 ? busiest : null,
    activeDays,
    days: valid.length,
    allZero: activeDays === 0,
  }
}

/** The local calendar day of `at`, as the activity read writes it. */
export function homeLocalDate(at: number) {
  const date = new Date(at)
  const pad = (n: number) => String(n).padStart(2, '0')

  return `${String(date.getFullYear())}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

/**
 * The calendar day of `at` in `timeZone`, written as the activity read writes
 * its days. Null when the zone cannot be resolved: then no day is called today.
 */
export function homeZoneDate(at: number, timeZone: string | undefined): string | null {
  if (!timeZone || !Number.isFinite(at)) return null
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(new Date(at))
    const part = (type: Intl.DateTimeFormatPartTypes) =>
      parts.find((item) => item.type === type)?.value
    const [year, month, day] = [part('year'), part('month'), part('day')]

    return year && month && day ? `${year}-${month}-${day}` : null
  } catch {
    return null
  }
}

/** Whether saved business panels (or their failures) have anything to show, so they lead Home. */
export function homeHasBusiness(
  feed: { dashboards: Pick<HomeRead<unknown>, 'isError'>; details: readonly HomeDashboardRead[] },
  now: number,
) {
  const { charts, values, unreadable } = homeBusinessPanels(feed.details, now)

  return feed.dashboards.isError || charts.length + values.length + unreadable.length > 0
}

const PERIOD_KEY = 'cerin.home.period'

/** Home opens on the last 7 days, where recent activity has a shape; a range the member picked is kept. */
export function homeStoredPeriod(storage: Pick<Storage, 'getItem'> = localStorage): HomePeriod {
  try {
    return storage.getItem(PERIOD_KEY) === '30d' ? '30d' : '7d'
  } catch {
    return '7d'
  }
}

export function homeRememberPeriod(
  period: HomePeriod,
  storage: Pick<Storage, 'setItem'> = localStorage,
) {
  try {
    storage.setItem(PERIOD_KEY, period)
  } catch {
    // Storage can be unavailable; the choice then lasts for this visit.
  }
}

/** A briefing draft that names the period and what Home can and cannot see right now. */
export function homeBriefingDraft({
  period,
  sources,
  unavailable,
  decisions,
  intro,
  sourcesLine,
  unavailableLine,
  decisionsLine,
}: {
  period: HomePeriod
  sources: readonly string[]
  unavailable: readonly string[]
  decisions: readonly string[]
  intro: (days: string) => string
  sourcesLine: (list: string) => string
  unavailableLine: (list: string) => string
  decisionsLine: (list: string) => string
}) {
  const unique = (items: readonly string[]) => [...new Set(items.filter(Boolean))]

  return [
    intro(period === '7d' ? '7' : '30'),
    unique(sources).length ? sourcesLine(unique(sources).join('; ')) : '',
    unique(unavailable).length ? unavailableLine(unique(unavailable).join('; ')) : '',
    decisions.length
      ? decisionsLine(
          decisions
            .slice(0, 5)
            .map((q) => `"${q}"`)
            .join('; '),
        )
      : '',
  ]
    .filter(Boolean)
    .join('\n')
}
