// Dashboards domain types — mirror the backend serialization in
// apps/backend/src/routes/dashboards.ts. Dashboards are Grafana-style
// blank canvases; every panel is a stored JS script that re-executes on one of
// the team's agent runtimes and yields an immutable snapshot.

import type { AgentCredentialSelection } from '../api/agent-credential-types'

export type DashboardCadence = 'daily' | 'weekly' | 'monthly'

// Opens the right-side agent rail with a seed
// prompt. Mirrors the callback threaded through the desktop views.
export type OpenAgentChat = (
  prompt: string,
  options?: { send?: boolean; background?: boolean },
) => void

export type DashboardGranularity = 'day' | 'week' | 'month'
export type DashboardRangePreset = 'last7' | 'last14' | 'last30' | 'thisMonth' | 'prevMonth'
export type DashboardViewRange =
  | { preset: DashboardRangePreset }
  | { periodStart: string; periodEnd: string; granularity?: DashboardGranularity }

export type DashboardPanelKind = 'chart' | 'scalar' | 'table' | 'status_list' | 'feed' | 'brief'
/** Where a panel's data comes from: its stored script, its Bot's reports, or Cerin itself. */
export type DashboardPanelSourceMode = 'script' | 'agent' | 'live'
export type DashboardPanelLiveWidget = 'decisions' | 'board_queue' | 'bot_schedule'
export type DashboardPanelSpan = 'half' | 'full'
export type PanelSnapshotStatus = 'running' | 'complete' | 'failed'
export type PanelSnapshotErrorKind =
  | 'timeout'
  | 'oversize'
  | 'nonzero_exit'
  | 'invalid_output'
  | 'runtime_unavailable'
  | 'runtime_outdated'
  // No agent could run it: the team has none, and its author has no Box.
  | 'no_runtime'
  | 'author_unavailable'
  // The message's first line is "Not connected: <integration>".
  | 'not_connected'
  // Only on snapshots from the retired sandbox executor.
  | 'sandbox_expired'
  | 'internal'

// Validated panel output. The `chart` variant is ChartPayload-shaped so it feeds
// straight into components/agent/Chart.tsx via tryParseChartPayload.
export type DashboardPanelOutput =
  | {
      kind: 'chart'
      type: 'area' | 'bar' | 'line'
      title: string
      description?: string
      xKey: string
      series: { key: string; label?: string }[]
      data: Record<string, string | number | null>[]
      stacked?: boolean
    }
  | {
      kind: 'scalar'
      title: string
      value: number
      unit: 'usd' | 'count' | 'percent'
      deltaPct?: number
      sublabel?: string
    }
  | {
      kind: 'table'
      title: string
      columns: { key: string; label?: string; numeric?: boolean }[]
      rows: Record<string, string | number | null>[]
    }
  | {
      kind: 'status_list'
      title: string
      items: DashboardStatusListItem[]
    }
  | {
      kind: 'feed'
      title: string
      view: 'calendar' | 'cards' | 'list' | 'media'
      items: DashboardFeedItem[]
    }
  | {
      kind: 'brief'
      title: string
      headline?: string
      bodyMarkdown: string
      highlights?: { label: string; value: string; tone?: DashboardBriefTone }[]
      sources?: { label: string; count?: number; url?: string }[]
    }

export type DashboardStatusListItem = {
  id: string
  label: string
  sublabel?: string
  status: 'ok' | 'warn' | 'error' | 'pending'
  value?: string
  url?: string
}

export type DashboardFeedItem = {
  id: string
  title: string
  summary?: string
  channel?: string
  status?: string
  scheduledAt?: string
  publishedAt?: string
  author?: string
  metrics?: Record<string, string | number>
  url?: string
  mediaUrl?: string
  tags?: string[]
  format?: string // reel, carousel, thread, newsletter, or any other lowercase slug
  aspectRatio?: '9:16' | '4:5' | '16:9' | '1:1'
  durationSec?: number
  slideCount?: number
  outlierMultiplier?: number
  unread?: boolean
}

export type DashboardBriefTone = 'neutral' | 'positive' | 'warn' | 'negative'

/** Who reported an agent-mode snapshot, and from where. */
export type DashboardPanelProvenance = {
  source: DashboardPanelSourceMode
  reportedByBotId?: string
  reportedByUserId?: string
  sourceUrls?: string[]
  note?: string
}

export type DashboardPanelSnapshot = {
  id: string
  panelId: string
  dashboardId: string
  scriptVersion: number
  codeHash: string
  params: Record<string, unknown>
  paramsHash: string
  requestedAt: string
  executedAt: string | null
  finishedAt: string | null
  status: PanelSnapshotStatus
  output: DashboardPanelOutput | null
  /** Absent from a backend that predates agent-reported panels. */
  provenance?: DashboardPanelProvenance | null
  error: { message: string; kind: PanelSnapshotErrorKind } | null
  runtimeId: string | null
  sandboxId: string | null
  durationMs: number | null
  createdAt: string
}

export type DashboardPanelVersionMeta = {
  version: number
  codeHash: string
  authoredBy: string
  createdAt: string
}

export type DashboardPanel = {
  id: string
  dashboardId: string
  title: string
  kind: DashboardPanelKind
  /** Absent from a backend that predates agent-reported panels: every panel was a script. */
  sourceMode?: DashboardPanelSourceMode
  /** What the owning Bot gathers and reports for an agent panel. */
  agentPrompt?: string | null
  liveWidget?: DashboardPanelLiveWidget | null
  span?: DashboardPanelSpan
  scriptVersion: number
  code: string
  versions: DashboardPanelVersionMeta[]
  staticParams: Record<string, unknown> | null
  // null: the panel uses what a new conversation starts with.
  credentialAccess: AgentCredentialSelection | null
  currentSnapshot: DashboardPanelSnapshot | null
  lastSuccessfulSnapshot: DashboardPanelSnapshot | null
  createdBy: string
  createdAt: string
  updatedAt: string
}

export type CerinDashboardLayoutItem = {
  panelId: string
  x: number
  y: number
  w: number
  h: number
}

/** Who sees a dashboard: only its creator, or the whole team. */
export type DashboardVisibility = 'personal' | 'team'

export type CerinDashboard = {
  id: string
  teamId: string
  name: string
  /** Custom Page fields; absent from a backend that predates them. */
  description?: string | null
  icon?: string | null
  pinnedToSidebar?: boolean
  template?: string | null
  ownerBotSessionId?: string | null
  layout: CerinDashboardLayoutItem[]
  // Saved default / scheduled range. Browsing uses request-local view parameters.
  timeRange: { periodStart: string; periodEnd: string; granularity: DashboardGranularity | null }
  // When set, the range rolls: the server recomputes + advances it on refresh.
  rangePreset: DashboardRangePreset | null
  cadence: DashboardCadence | null
  nextRefreshAt: string | null
  lastScheduledRefreshAt: string | null
  /** Absent from a backend that predates personal dashboards: they were all the team's. */
  visibility?: DashboardVisibility
  createdBy: string
  createdAt: string
  updatedAt: string
}

export type CerinDashboardDetail = {
  canEdit?: boolean
  dashboard: CerinDashboard
  viewTimeRange?: CerinDashboard['timeRange']
  panels: DashboardPanel[]
}

// ---- Alerts ----

export type PanelAlertExtract = 'scalar' | 'series-last' | 'series-sum' | 'column-sum'
export type PanelAlertOp = 'gt' | 'gte' | 'lt' | 'increase_pct'
export type DashboardPanelAlertChannel =
  | { type: 'slack'; channelId: string }
  | { type: 'discord'; webhookUrl: string }
  | { type: 'email'; to: string[] }

export type DashboardPanelAlertInput = {
  enabled: boolean
  metric: { extract: PanelAlertExtract; ref?: string }
  condition: { op: PanelAlertOp; threshold: number }
  channels: DashboardPanelAlertChannel[]
}

export type DashboardPanelAlert = DashboardPanelAlertInput & {
  id: string
  panelId: string
  state: { breached: boolean; lastValue: number | null; lastEvaluatedAt: string } | null
  createdAt: string
  updatedAt: string
}

// ---- Request payloads ----

export type DashboardTimeRangeInput = {
  periodStart: string
  periodEnd: string
  granularity?: DashboardGranularity
}

export type CreateDashboardInput = {
  name: string
  timeRange: DashboardTimeRangeInput
  rangePreset?: DashboardRangePreset
  visibility?: DashboardVisibility
}

/** A Custom Page from a template; the backend names, describes and pins it. */
export type CreateFromTemplateInput = {
  name?: string
  ownerBotSessionId?: string
  visibility?: DashboardVisibility
  pinnedToSidebar?: boolean
}

export type UpdateDashboardInput = {
  name?: string
  timeRange?: DashboardTimeRangeInput
  // A preset makes the range roll; null switches back to the fixed timeRange.
  rangePreset?: DashboardRangePreset | null
  layout?: CerinDashboardLayoutItem[]
  cadence?: DashboardCadence | null
  visibility?: DashboardVisibility
}

export type CreatePanelInput = {
  title: string
  kind: DashboardPanelKind
  code: string
  staticParams?: Record<string, unknown>
  credentialAccess?: AgentCredentialSelection
}

export type UpdatePanelInput = {
  title?: string
  kind?: DashboardPanelKind
  code?: string
  staticParams?: Record<string, unknown> | null
  credentialAccess?: AgentCredentialSelection | null
}
