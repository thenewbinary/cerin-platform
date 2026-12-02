import { z } from 'zod'

import type { DashboardPanelOutput, DashboardPanelKind } from '@/models'

// The validated output contract a panel script must emit. The `chart` variant
// mirrors the desktop ChartPayload (apps/desktop/src/components/agent/Chart.tsx)
// verbatim so the renderer's tryParseChartPayload accepts a snapshot's output
// unchanged. Scripts print exactly one line `<SENTINEL><json>` to stdout; the
// exec service extracts and validates it against `panelOutputSchema`.

export const OUTPUT_SENTINEL = '__PANEL_OUTPUT__'
export const ERROR_SENTINEL = '__PANEL_ERROR__'

const cell = z.union([z.string(), z.number(), z.null()])
const seriesSpec = z.object({
  key: z.string().min(1).max(120),
  label: z.string().max(160).optional(),
})

// Plain ZodObject (no effects) so it can be a discriminatedUnion member; the
// per-row invariant is enforced on the union via superRefine below.
const chartOutput = z.object({
  kind: z.literal('chart'),
  type: z.enum(['area', 'bar', 'line']),
  title: z.string().min(1).max(200),
  description: z.string().max(2_000).optional(),
  xKey: z.string().min(1).max(120),
  series: z.array(seriesSpec).min(1).max(12),
  data: z.array(z.record(cell)).min(1).max(1_000),
  // Stack the series (whole-and-parts, e.g. total split by account) instead of
  // overlaying independent fills. Use for by-account / by-service breakdowns.
  stacked: z.boolean().optional(),
})

const scalarOutput = z.object({
  kind: z.literal('scalar'),
  title: z.string().min(1).max(200),
  value: z.number().finite(),
  unit: z.enum(['usd', 'count', 'percent']).default('usd'),
  deltaPct: z.number().finite().optional(),
  sublabel: z.string().max(200).optional(),
})

const tableOutput = z.object({
  kind: z.literal('table'),
  title: z.string().min(1).max(200),
  columns: z
    .array(
      z.object({
        key: z.string().min(1).max(120),
        label: z.string().max(160).optional(),
        numeric: z.boolean().optional(),
      }),
    )
    .min(1)
    .max(20),
  rows: z.array(z.record(cell)).max(1_000),
})

const statusListOutput = z.object({
  kind: z.literal('status_list'),
  title: z.string().min(1).max(200),
  items: z
    .array(
      z.object({
        id: z.string().min(1).max(120),
        label: z.string().min(1).max(160),
        sublabel: z.string().max(240).optional(),
        status: z.enum(['ok', 'warn', 'error', 'pending']),
        value: z.string().max(120).optional(),
        url: z.string().max(500).optional(),
      }),
    )
    .max(200),
})

const feedOutput = z.object({
  kind: z.literal('feed'),
  title: z.string().min(1).max(200),
  view: z.enum(['calendar', 'cards', 'list', 'media']),
  items: z
    .array(
      z.object({
        id: z.string().min(1).max(120),
        title: z.string().min(1).max(240),
        summary: z.string().max(1_000).optional(),
        channel: z.string().max(80).optional(),
        status: z.string().max(60).optional(),
        scheduledAt: z.string().max(64).optional(),
        publishedAt: z.string().max(64).optional(),
        author: z.string().max(120).optional(),
        metrics: z.record(z.union([z.string().max(80), z.number().finite()])).optional(),
        url: z.string().max(500).optional(),
        mediaUrl: z.string().max(500).optional(),
        format: z.enum(['reel', 'tiktok', 'short', 'carousel', 'thread', 'post']).optional(),
        aspectRatio: z.enum(['9:16', '4:5', '16:9', '1:1']).optional(),
        durationSec: z.number().int().min(0).max(36_000).optional(),
        slideCount: z.number().int().min(1).max(100).optional(),
        outlierMultiplier: z.number().finite().min(0).max(1_000).optional(),
        unread: z.boolean().optional(),
        tags: z.array(z.string().min(1).max(40)).max(12).optional(),
      }),
    )
    .max(200),
})

const briefOutput = z.object({
  kind: z.literal('brief'),
  title: z.string().min(1).max(200),
  headline: z.string().max(240).optional(),
  bodyMarkdown: z.string().min(1).max(12_000),
  highlights: z
    .array(
      z.object({
        label: z.string().min(1).max(100),
        value: z.string().min(1).max(120),
        tone: z.enum(['neutral', 'positive', 'warn', 'negative']).optional(),
      }),
    )
    .max(12)
    .optional(),
  sources: z
    .array(
      z.object({
        label: z.string().min(1).max(80),
        count: z.number().int().min(0).optional(),
        url: z.string().max(500).optional(),
      }),
    )
    .max(20)
    .optional(),
})

export const panelProvenanceSchema = z.object({
  reportedByBotId: z.string().trim().min(1).max(120).optional(),
  sourceUrls: z.array(z.string().trim().min(1).max(500)).max(30).optional(),
  note: z.string().trim().max(400).optional(),
})

export const panelOutputSchema = z
  .discriminatedUnion('kind', [
    chartOutput,
    scalarOutput,
    tableOutput,
    statusListOutput,
    feedOutput,
    briefOutput,
  ])
  .superRefine((v, ctx) => {
    if (v.kind !== 'chart') return
    // Every row must carry xKey and number|null for each declared series —
    // mirrors Chart.tsx isValidPayload so Recharts never flattens undefined→0.
    const keys = v.series.map((s) => s.key)

    v.data.forEach((row, i) => {
      if (!(v.xKey in row)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['data', i],
          message: `row missing xKey "${v.xKey}"`,
        })
      }
      for (const k of keys) {
        const val = row[k]

        if (typeof val !== 'number' && val !== null) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['data', i, k],
            message: `series "${k}" must be number|null`,
          })
        }
      }
    })
  })

// Compile-time guard: the inferred schema type must stay assignable to the
// hand-written model type (and vice versa) so the two never silently drift.
type Inferred = z.infer<typeof panelOutputSchema>
const _assertModelMatchesSchema: DashboardPanelOutput = {} as Inferred
const _assertSchemaMatchesModel: Inferred = {} as DashboardPanelOutput

/** A completed snapshot's output.kind must match the panel's declared kind, so
 *  an alert's metric extractor is well-defined. */
export function outputMatchesKind(output: Inferred, kind: DashboardPanelKind): boolean {
  return output.kind === kind
}
