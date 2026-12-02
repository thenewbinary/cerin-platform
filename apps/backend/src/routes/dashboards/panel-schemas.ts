import { z } from 'zod'

import { cadenceSchema } from './dashboards'

export const panelKindSchema = z.enum(['chart', 'scalar', 'table', 'status_list', 'feed', 'brief'])
export const panelSourceModeSchema = z.enum(['script', 'agent', 'live'])
export const panelLiveWidgetSchema = z.enum(['decisions', 'board_queue', 'bot_schedule'])
export const panelSpanSchema = z.enum(['half', 'full'])

export const createPanelSchema = z
  .object({
    title: z.string().trim().min(1).max(200),
    kind: panelKindSchema,
    sourceMode: panelSourceModeSchema.optional(),
    agentPrompt: z.string().trim().max(4_000).optional(),
    liveWidget: panelLiveWidgetSchema.optional(),
    span: panelSpanSchema.optional(),
    code: z.string().min(1).max(200_000).optional(),
    // Panel-specific non-time config (provider, accountId, filters…). The time
    // window is NOT settable here — it always comes from the dashboard.
    staticParams: z.record(z.unknown()).optional(),
    /** Sets the dashboard's schedule; accepted for desktops that still edit it per panel. */
    cadence: cadenceSchema.optional(),
    credentialAccess: z.record(z.unknown()).optional(),
  })
  .refine((v) => (v.sourceMode ?? 'script') !== 'script' || Boolean(v.code), {
    message: 'code is required for script panels',
    path: ['code'],
  })

export const updatePanelSchema = z.object({
  title: z.string().trim().min(1).max(200).optional(),
  kind: panelKindSchema.optional(),
  sourceMode: panelSourceModeSchema.optional(),
  agentPrompt: z.string().trim().max(4_000).nullable().optional(),
  liveWidget: panelLiveWidgetSchema.nullable().optional(),
  span: panelSpanSchema.optional(),
  code: z.string().min(1).max(200_000).optional(),
  staticParams: z.record(z.unknown()).nullable().optional(),
  /** Sets the dashboard's schedule; accepted for desktops that still edit it per panel. */
  cadence: cadenceSchema.nullable().optional(),
  /** null restores the default: what a new conversation starts with. */
  credentialAccess: z.record(z.unknown()).nullable().optional(),
})

export const snapshotListSchema = z.object({
  limit: z.coerce.number().int().min(1).max(200).default(50),
})
