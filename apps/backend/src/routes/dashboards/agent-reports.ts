import { createHash } from 'node:crypto'

import { ObjectId } from 'mongodb'
import { z } from 'zod'

import { config } from '@/config'
import { presetWindow } from '@/lib/dashboards/exec-service'
import {
  outputMatchesKind,
  panelOutputSchema,
  panelProvenanceSchema,
} from '@/lib/dashboards/panel-output'
import { canCreateDashboard } from '@/lib/dashboards/visibility'
import { AppError } from '@/lib/errors'
import { parseObjectId } from '@/lib/objectid'
import { zv } from '@/lib/validate'
import { cerinDashboards, dashboardPanels, dashboardPanelSnapshots } from '@/models'

import { loadPanel, viewerOf, WRITE_ROLES } from './access'
import { serializeDashboard, serializePanel, serializeSnapshot } from './serialize'

import type { TeamAuthVariables } from '@/middleware/auth'
import type {
  CerinDashboard,
  DashboardPanel,
  DashboardPanelKind,
  DashboardPanelSnapshot,
  DashboardPanelSpan,
} from '@/models'
import type { Hono } from 'hono'

const reportPanelSchema = z.object({
  output: panelOutputSchema,
  provenance: panelProvenanceSchema.optional(),
})

const socialTemplateSchema = z.object({
  name: z.string().trim().min(1).max(200).optional(),
  ownerBotSessionId: z.string().trim().min(1).max(120).optional(),
  visibility: z.enum(['personal', 'team']).optional(),
  pinnedToSidebar: z.boolean().optional(),
})

type TemplatePanelSpec = {
  title: string
  kind: DashboardPanelKind
  span: DashboardPanelSpan
  agentPrompt: string
}

const SOCIAL_COMMAND_CENTER_PANELS: TemplatePanelSpec[] = [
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
      'Report top-performing outlier posts and hooks scraped from niche leaders and competitors using view="cards" with mediaUrl preview, author, outlierMultiplier, metrics, tags, and url.',
  },
  {
    title: 'Connected Social Channels',
    kind: 'status_list',
    span: 'full',
    agentPrompt:
      'List every connected social channel, publishing account, and analytics source with live health status (ok/warn/error/pending), follower count, and last sync note.',
  },
]

export function registerDashboardAgentReportRoutes(
  cerinDashboardsRoutes: Hono<{ Variables: TeamAuthVariables }>,
): void {
  /** Agents push structured panel outputs directly with provenance metadata. */
  cerinDashboardsRoutes.post(
    '/:dashboardId/panels/:panelId/report',
    zv('json', reportPanelSchema),
    async (c) => {
      const { teamId, dashboard, panel } = await loadPanel(
        c.get('teamId'),
        c.req.param('dashboardId'),
        c.req.param('panelId'),
        viewerOf(c),
        'edit',
      )

      if ((panel.sourceMode ?? 'script') !== 'agent') {
        throw new AppError(
          400,
          'panel_not_agent_reported',
          'Only agent-reported panels accept direct report updates.',
        )
      }

      const { output, provenance } = c.req.valid('json')

      if (!outputMatchesKind(output, panel.kind)) {
        throw new AppError(
          400,
          'panel_output_kind_mismatch',
          `Panel expects output kind "${panel.kind}", received "${output.kind}".`,
        )
      }

      const now = new Date()
      const conversationAgent = (
        c as unknown as { get(key: 'conversationAgent'): { sessionId?: string } | undefined }
      ).get('conversationAgent')
      const params = {
        teamId: teamId.toHexString(),
        source: 'agent',
        reportedAt: now.toISOString(),
      }
      const snapshot: DashboardPanelSnapshot = {
        _id: new ObjectId(),
        teamId,
        dashboardId: dashboard._id,
        panelId: panel._id,
        scriptVersion: panel.scriptVersion,
        codeHash: 'agent-report',
        params,
        paramsHash: createHash('sha256').update(JSON.stringify(params)).digest('hex'),
        requestedAt: now,
        executedAt: now,
        finishedAt: now,
        status: 'complete',
        output,
        provenance: {
          source: 'agent',
          reportedByUserId: c.get('userId'),
          ...(provenance?.reportedByBotId || conversationAgent?.sessionId
            ? { reportedByBotId: provenance?.reportedByBotId ?? conversationAgent?.sessionId }
            : {}),
          ...(provenance?.sourceUrls?.length ? { sourceUrls: provenance.sourceUrls } : {}),
          ...(provenance?.note ? { note: provenance.note } : {}),
        },
        expiresAt: new Date(
          now.getTime() + config.dashboards.snapshotTtlDays * 24 * 60 * 60 * 1000,
        ),
        createdAt: now,
      }

      await dashboardPanelSnapshots().insertOne(snapshot)
      await Promise.all([
        dashboardPanels().updateOne({ _id: panel._id, teamId }, { $set: { updatedAt: now } }),
        cerinDashboards().updateOne({ _id: dashboard._id, teamId }, { $set: { updatedAt: now } }),
      ])

      return c.json(serializeSnapshot(snapshot), 201)
    },
  )

  /** 1-click creation of a pinned Social Command Center Custom Page with 6 agent-reported panels. */
  cerinDashboardsRoutes.post(
    '/templates/social-command-center',
    zv('json', socialTemplateSchema),
    async (c) => {
      const teamId = parseObjectId(c.get('teamId'), 'teamId')
      const input = c.req.valid('json')
      const visibility = input.visibility ?? 'team'

      if (!canCreateDashboard(viewerOf(c), visibility)) {
        throw new AppError(403, 'forbidden', WRITE_ROLES)
      }

      const now = new Date()
      const dashboardId = new ObjectId()
      const panels: DashboardPanel[] = SOCIAL_COMMAND_CENTER_PANELS.map((spec) => ({
        _id: new ObjectId(),
        teamId,
        dashboardId,
        title: spec.title,
        kind: spec.kind,
        sourceMode: 'agent',
        agentPrompt: spec.agentPrompt,
        span: spec.span,
        scriptVersion: 0,
        versions: [],
        createdBy: c.get('userId'),
        createdAt: now,
        updatedAt: now,
      }))

      const dashboard: CerinDashboard = {
        _id: dashboardId,
        teamId,
        name: input.name ?? 'Social Command Center',
        description:
          'Live social calendar, connected channels, post performance, comments/DMs triage, and competitor hook intelligence reported by your Marketing Bot.',
        icon: 'calendar',
        pinnedToSidebar: input.pinnedToSidebar ?? true,
        template: 'social-command-center',
        ...(input.ownerBotSessionId ? { ownerBotSessionId: input.ownerBotSessionId } : {}),
        layout: panels.map((panel, idx) => ({
          panelId: panel._id,
          x: 0,
          y: idx,
          w: panel.span === 'full' ? 12 : 6,
          h: 8,
        })),
        timeRange: presetWindow('last30', now),
        rangePreset: 'last30',
        visibility,
        createdBy: c.get('userId'),
        createdAt: now,
        updatedAt: now,
      }

      await cerinDashboards().insertOne(dashboard)
      await dashboardPanels().insertMany(panels)

      return c.json(
        {
          dashboard: serializeDashboard(dashboard),
          panels: panels.map((panel) =>
            serializePanel(panel, dashboard, null, null, c.get('userId')),
          ),
        },
        201,
      )
    },
  )
}
