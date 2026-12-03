import { createHash } from 'node:crypto'

import { ObjectId } from 'mongodb'
import { z } from 'zod'

import { config } from '@/config'
import { createSocialCommandCenterTemplate } from '@/lib/dashboards/social-template'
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
import type { DashboardPanelSnapshot } from '@/models'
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

      const { dashboard, panels } = await createSocialCommandCenterTemplate({
        teamId,
        userId: c.get('userId'),
        name: input.name,
        visibility,
        pinnedToSidebar: input.pinnedToSidebar,
        ownerBotSessionId: input.ownerBotSessionId,
      })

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
