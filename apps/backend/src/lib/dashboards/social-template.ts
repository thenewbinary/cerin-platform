import { ObjectId } from 'mongodb'

import { presetWindow } from '@/lib/dashboards/exec-service'
import { cerinDashboards, dashboardPanels } from '@/models'

import type {
  CerinDashboard,
  DashboardPanel,
  DashboardPanelKind,
  DashboardPanelSpan,
  DashboardVisibility,
} from '@/models'

export type TemplatePanelSpec = {
  title: string
  kind: DashboardPanelKind
  span: DashboardPanelSpan
  agentPrompt: string
}

export const SOCIAL_COMMAND_CENTER_PANELS: TemplatePanelSpec[] = [
  {
    title: 'Weekly Strategy & KPI Brief',
    kind: 'brief',
    span: 'full',
    agentPrompt:
      'Report the top-level 5 KPI highlights (Reach, Video Views, Engagement / Save Rate, Scheduled This Week, Pending Replies) with deltas, what won this week, and concrete adjustments for next week, citing real source counts.',
  },
  {
    title: 'Content Calendar',
    kind: 'feed',
    span: 'full',
    agentPrompt:
      'Report upcoming scheduled, awaiting-approval, published, and draft posts across X, Instagram, TikTok, LinkedIn, and YouTube using view="calendar" with scheduledAt, channel, format, aspectRatio, mediaUrl, durationSec/slideCount, status, and summary.',
  },
  {
    title: 'Best Performing Videos & Top Posts',
    kind: 'feed',
    span: 'full',
    agentPrompt:
      'Showcase top-performing Reels, TikToks, Shorts, and carousels using view="media" with mediaUrl cover artwork, format, aspectRatio ("9:16" or "4:5"), durationSec or slideCount, outlierMultiplier (e.g. 4.2), views/saves metrics, hook title, and post url.',
  },
  {
    title: 'Comments, Mentions & DMs Triage',
    kind: 'feed',
    span: 'half',
    agentPrompt:
      'Surface high-signal comments, buying-intent replies, and DMs needing a founder response or bot reply using view="list" with author, channel, unread, status, publishedAt, and summary.',
  },
  {
    title: 'Winning Hooks & Competitor Radar',
    kind: 'feed',
    span: 'half',
    agentPrompt:
      'List outlier viral hooks, formats, and competitor posts discovered via ScrapeCreators using view="cards" with channel, author, mediaUrl, format, aspectRatio, durationSec, outlierMultiplier, metrics, tags, and url.',
  },
  {
    title: 'Connected Channels & Sources',
    kind: 'status_list',
    span: 'full',
    agentPrompt:
      'Report connection health, follower counts, and sync status for X, Instagram, TikTok, LinkedIn, YouTube, and ScrapeCreators.',
  },
]

export async function createSocialCommandCenterTemplate(opts: {
  teamId: ObjectId
  userId: string
  name?: string
  visibility?: DashboardVisibility
  pinnedToSidebar?: boolean
  ownerBotSessionId?: string
  now?: Date
}): Promise<{ dashboard: CerinDashboard; panels: DashboardPanel[] }> {
  const now = opts.now ?? new Date()
  const dashboardId = new ObjectId()
  const panels: DashboardPanel[] = SOCIAL_COMMAND_CENTER_PANELS.map((spec) => ({
    _id: new ObjectId(),
    teamId: opts.teamId,
    dashboardId,
    title: spec.title,
    kind: spec.kind,
    sourceMode: 'agent',
    agentPrompt: spec.agentPrompt,
    span: spec.span,
    scriptVersion: 0,
    versions: [],
    createdBy: opts.userId,
    createdAt: now,
    updatedAt: now,
  }))

  const dashboard: CerinDashboard = {
    _id: dashboardId,
    teamId: opts.teamId,
    name: opts.name ?? 'Social Command Center',
    description:
      'Live social calendar, connected channels, post performance, comments/DMs triage, and competitor hook intelligence reported by your Marketing Bot.',
    icon: 'calendar',
    pinnedToSidebar: opts.pinnedToSidebar ?? true,
    template: 'social-command-center',
    ...(opts.ownerBotSessionId ? { ownerBotSessionId: opts.ownerBotSessionId } : {}),
    layout: panels.map((panel, idx) => ({
      panelId: panel._id,
      x: 0,
      y: idx,
      w: panel.span === 'full' ? 12 : 6,
      h: 8,
    })),
    timeRange: presetWindow('last30', now),
    rangePreset: 'last30',
    visibility: opts.visibility ?? 'team',
    createdBy: opts.userId,
    createdAt: now,
    updatedAt: now,
  }

  await cerinDashboards().insertOne(dashboard)
  await dashboardPanels().insertMany(panels)

  return { dashboard, panels }
}

/** Idempotently returns the team's active Social Command Center or creates it once. */
export async function ensureTeamSocialCommandCenter(opts: {
  teamId: ObjectId
  userId: string
  name?: string
  now?: Date
}): Promise<{ dashboard: CerinDashboard; created: boolean }> {
  const existing = await cerinDashboards().findOne({
    teamId: opts.teamId,
    template: 'social-command-center',
    visibility: 'team',
    archivedAt: null,
  })

  if (existing) return { dashboard: existing, created: false }

  const { dashboard } = await createSocialCommandCenterTemplate({
    teamId: opts.teamId,
    userId: opts.userId,
    name: opts.name,
    visibility: 'team',
    pinnedToSidebar: true,
    now: opts.now,
  })

  return { dashboard, created: true }
}
