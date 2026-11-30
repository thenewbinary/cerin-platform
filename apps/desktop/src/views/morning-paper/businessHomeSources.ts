import { homePanelState, snapshotTime } from './businessHomeModel.ts'

import type { HomeDashboardRead, HomePeriod, HomeRead } from './businessHomeModel.ts'
import type { HomeCalendarReading } from './homeCalendarTypes.ts'
import type { DashboardPanelSnapshot, DashboardViewRange } from '../../dashboards/schema.ts'
import type { MonitoringOverview } from '../../types/app-misc.ts'

export type HomeSourceState = 'current' | 'stale' | 'running' | 'empty' | 'loading' | 'failed'
/**
 * Why a read failed, only as far as its contract says. A calendar account
 * reports just current or failed, so its failure is a generic check failure.
 */
export type HomeSourceReason = 'read' | 'not_connected' | 'runtime' | 'check'
export type HomeSourceTarget =
  | { kind: 'dashboard'; id: string; name: string }
  | { kind: 'hetzner'; accountId: string }
  | { kind: 'monitoring' }
  | { kind: 'connectors' }
export type HomeSourceKind =
  | 'dashboards'
  | 'dashboard'
  | 'panel'
  | 'hetzner'
  | 'monitoring'
  | 'monitoring-provider'
  | 'calendar'
  | 'calendar-account'
  | 'schedules'
  | 'tasks'
  | 'decisions'
  | 'activity'
export type HomeSource = {
  id: string
  group: 'business' | 'services' | 'work'
  kind: HomeSourceKind
  /** A record's own name: dashboard, panel, account. Empty for Home's fixed reads. */
  name: string
  parent?: string
  state: HomeSourceState
  reason?: HomeSourceReason
  /** The last successful read; for a failed source, the previous success if any. */
  checkedAt: number | null
  target?: HomeSourceTarget
}

export type HomeSourceInput = {
  now: number
  dashboards: HomeRead<unknown>
  details: readonly HomeDashboardRead[]
  accounts: readonly { id: string; label: string }[]
  servers: readonly HomeRead<unknown>[]
  connectors: HomeRead<unknown>
  monitoring: HomeRead<MonitoringOverview>
  calendar: HomeRead<HomeCalendarReading>
  triggers: HomeRead<unknown>
  sessions: HomeRead<unknown>
  inbox: HomeRead<unknown>
  activity: HomeRead<unknown>
}

function readSource(read: HomeRead<unknown>): Pick<HomeSource, 'state' | 'reason' | 'checkedAt'> {
  const checkedAt = read.dataUpdatedAt > 0 ? read.dataUpdatedAt : null

  if (read.isError) return { state: 'failed', reason: 'read', checkedAt }
  if (read.isPending) return { state: 'loading', checkedAt: null }

  return { state: 'current', checkedAt }
}

function snapshotReason(snapshot: DashboardPanelSnapshot | null): HomeSourceReason {
  const kind = snapshot?.error?.kind

  if (kind === 'not_connected') return 'not_connected'
  if (
    kind === 'runtime_unavailable' ||
    kind === 'runtime_outdated' ||
    kind === 'no_runtime' ||
    kind === 'author_unavailable'
  )
    return 'runtime'

  return 'check'
}

/**
 * Every read Home makes, each with its own state and time. A failed read keeps
 * its identity here even when a neighbouring read succeeded.
 */
export function homeSources(input: HomeSourceInput): HomeSource[] {
  const sources: HomeSource[] = [
    {
      id: 'dashboards',
      group: 'business',
      kind: 'dashboards',
      name: '',
      ...readSource(input.dashboards),
    },
  ]

  for (const { dashboard, read } of input.details) {
    const target = { kind: 'dashboard' as const, id: dashboard.id, name: dashboard.name }

    sources.push({
      id: `dashboard:${dashboard.id}`,
      group: 'business',
      kind: 'dashboard',
      name: dashboard.name,
      target,
      ...readSource(read),
    })
    if (read.isError || !read.data) continue
    for (const panel of read.data.panels) {
      const reading = homePanelState(panel, input.now)
      const current = panel.currentSnapshot

      sources.push({
        id: `panel:${panel.id}`,
        group: 'business',
        kind: 'panel',
        name: panel.title,
        parent: dashboard.name,
        state: reading.state,
        reason: reading.state === 'failed' ? snapshotReason(current) : undefined,
        checkedAt: reading.snapshot ? snapshotTime(reading.snapshot) : null,
        target,
      })
    }
  }
  if (input.connectors.isError)
    sources.push({
      id: 'connections',
      group: 'services',
      kind: 'hetzner',
      name: '',
      target: { kind: 'connectors' },
      ...readSource(input.connectors),
    })
  input.accounts.forEach((account, index) => {
    const read = input.servers[index]

    if (!read) return
    sources.push({
      id: `hetzner:${account.id}`,
      group: 'services',
      kind: 'hetzner',
      name: account.label,
      target: { kind: 'hetzner', accountId: account.id },
      ...readSource(read),
    })
  })
  sources.push({
    id: 'monitoring',
    group: 'services',
    kind: 'monitoring',
    name: '',
    target: { kind: 'monitoring' },
    ...readSource(input.monitoring),
  })
  if (!input.monitoring.isError)
    for (const error of input.monitoring.data?.providerErrors ?? [])
      sources.push({
        id: `monitoring:${error.provider}:${error.integrationId}`,
        group: 'services',
        kind: 'monitoring-provider',
        name: error.integrationLabel,
        state: 'failed',
        reason: 'check',
        checkedAt: null,
        target: { kind: 'monitoring' },
      })
  sources.push(
    { id: 'tasks', group: 'work', kind: 'tasks', name: '', ...readSource(input.sessions) },
    { id: 'decisions', group: 'work', kind: 'decisions', name: '', ...readSource(input.inbox) },
    { id: 'activity', group: 'work', kind: 'activity', name: '', ...readSource(input.activity) },
    { id: 'schedules', group: 'work', kind: 'schedules', name: '', ...readSource(input.triggers) },
    { id: 'calendar', group: 'work', kind: 'calendar', name: '', ...readSource(input.calendar) },
  )
  if (!input.calendar.isError)
    for (const source of input.calendar.data?.sources ?? []) {
      const at = source.checkedAt ? Date.parse(source.checkedAt) : NaN

      sources.push({
        id: `calendar:${source.id}`,
        group: 'work',
        kind: 'calendar-account',
        name: source.account,
        state: source.state === 'failed' ? 'failed' : 'current',
        reason: source.state === 'failed' ? 'check' : undefined,
        checkedAt: source.state === 'failed' || !Number.isFinite(at) ? null : at,
        target: { kind: 'connectors' },
      })
    }

  return sources
}

/** The oldest successful read among sources that answered: what "checked" can honestly claim. */
export function oldestCheck(sources: readonly Pick<HomeSource, 'state' | 'checkedAt'>[]) {
  const times = sources
    .filter((source) => source.state !== 'failed' && source.state !== 'loading')
    .map((source) => source.checkedAt)
    .filter((at): at is number => at !== null)

  return times.length ? Math.min(...times) : null
}

export type HomeDestinations = {
  period: HomePeriod
  onOpenDashboard: (id?: string, name?: string, range?: DashboardViewRange) => void
  onOpenHetznerAccount?: (accountId: string) => void
  onOpenMonitoring?: () => void
  /** Opens the existing Connectors dialog over Home. */
  onOpenConnectors: () => void
}

/** Where a source's link goes: its dashboard, account, Monitoring, or Connectors. */
export function homeOpenTarget(target: HomeSourceTarget, to: HomeDestinations) {
  if (target.kind === 'dashboard')
    to.onOpenDashboard(target.id, target.name, {
      preset: to.period === '7d' ? 'last7' : 'last30',
    })
  else if (target.kind === 'hetzner' && to.onOpenHetznerAccount)
    to.onOpenHetznerAccount(target.accountId)
  else if (target.kind === 'monitoring' && to.onOpenMonitoring) to.onOpenMonitoring()
  else to.onOpenConnectors()
}
