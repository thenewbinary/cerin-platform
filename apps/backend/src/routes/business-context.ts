import { Hono } from 'hono'

import { config } from '@/config'
import {
  bootstrapBusinessSchema,
  buildBusinessContextPatchSet,
  buildGrowthBotMissionPrompt,
  mergeDraftIntoExisting,
} from '@/lib/business-context/bootstrap'
import { extractBusinessContextFromUrl } from '@/lib/business-context/extract'
import { ensureTeamSocialCommandCenter } from '@/lib/dashboards/social-template'
import { readTeamCreditBalance } from '@/lib/model-router/team-credits'
import { parseObjectId } from '@/lib/objectid'
import { zv } from '@/lib/validate'
import { requireTeamRole } from '@/middleware/auth'
import {
  businessContextInputSchema,
  extractBusinessContextSchema,
  teamBusinessContext,
} from '@/models/business-context'
import { serializeDashboard } from '@/routes/dashboards/serialize'

import type { GrowthToolsConfig } from '@/config/growth-tools'
import type { ExtractFetchFn } from '@/lib/business-context/extract'
import type { TeamCreditBalance } from '@/lib/model-router/team-credits'
import type { TeamAuthVariables } from '@/middleware/auth'
import type { BusinessContextInput, BusinessContextRecord } from '@/models/business-context'

export type BusinessContextStore = {
  findOne(filter: { teamId: string }): Promise<BusinessContextRecord | null>
  updateOne(
    filter: { teamId: string },
    update: {
      $set: Record<string, unknown>
      $setOnInsert: { teamId: string; createdAt: Date }
    },
    options: { upsert: true },
  ): Promise<unknown>
}

export type BusinessContextRouteDeps = {
  collection?: () => BusinessContextStore
  extractFromUrl?: (url: string, fetchFn?: ExtractFetchFn) => Promise<BusinessContextInput>
  ensureSocialDashboard?: typeof ensureTeamSocialCommandCenter
  readCredits?: (teamId: string) => Promise<TeamCreditBalance>
  growthConfig?: () => GrowthToolsConfig
  now?: () => Date
}

const defaultDeps = {
  collection: teamBusinessContext as () => BusinessContextStore,
  extractFromUrl: extractBusinessContextFromUrl,
  ensureSocialDashboard: ensureTeamSocialCommandCenter,
  readCredits: readTeamCreditBalance,
  growthConfig: () => config.growthTools,
  now: () => new Date(),
}

export function createBusinessContextRoutes(overrides: BusinessContextRouteDeps = {}) {
  const deps = { ...defaultDeps, ...overrides }
  const routes = new Hono<{ Variables: TeamAuthVariables }>()

  routes.get('/', async (c) => {
    const record = await deps.collection().findOne({ teamId: c.get('teamId') })

    return c.json({ configured: Boolean(record), context: record })
  })

  routes.put('/', zv('json', businessContextInputSchema), async (c) => {
    const teamId = c.get('teamId')
    const userId = c.get('userId')
    const input = c.req.valid('json')
    const now = deps.now()
    const store = deps.collection()

    await store.updateOne(
      { teamId },
      {
        $set: { ...input, updatedBy: userId, updatedAt: now },
        $setOnInsert: { teamId, createdAt: now },
      },
      { upsert: true },
    )
    const saved = await store.findOne({ teamId })

    return c.json({ configured: Boolean(saved), context: saved })
  })

  /** Atomic dotted-path update so concurrent Bot PATCHes never overwrite sibling Brand Kit or ICP leaves. */
  routes.patch('/', zv('json', businessContextInputSchema), async (c) => {
    const teamId = c.get('teamId')
    const userId = c.get('userId')
    const patch = c.req.valid('json')
    const now = deps.now()
    const store = deps.collection()
    const patchSet = buildBusinessContextPatchSet(patch)

    await store.updateOne(
      { teamId },
      {
        $set: { ...patchSet, updatedBy: userId, updatedAt: now },
        $setOnInsert: { teamId, createdAt: now },
      },
      { upsert: true },
    )
    const saved = await store.findOne({ teamId })

    return c.json({ configured: Boolean(saved), context: saved })
  })

  routes.post('/extract', zv('json', extractBusinessContextSchema), async (c) => {
    const teamId = c.get('teamId')
    const userId = c.get('userId')
    const { url, apply } = c.req.valid('json')
    const draft = await deps.extractFromUrl(url)

    if (!apply) return c.json({ applied: false, draft })

    const store = deps.collection()
    const existing = await store.findOne({ teamId })
    const merged = mergeDraftIntoExisting(existing, draft)
    const now = deps.now()

    await store.updateOne(
      { teamId },
      {
        $set: {
          ...merged,
          extractedFromUrl: draft.websiteUrl ?? url,
          extractedAt: now,
          updatedBy: userId,
          updatedAt: now,
        },
        $setOnInsert: { teamId, createdAt: now },
      },
      { upsert: true },
    )
    const saved = await store.findOne({ teamId })

    return c.json({ applied: true, draft, context: saved })
  })

  /** 60-second business bootstrap: 1 URL -> Brand Kit + Social Command Center + Growth Bot mission. */
  routes.post(
    '/bootstrap',
    requireTeamRole('EDITOR', 'ADMINISTRATOR'),
    zv('json', bootstrapBusinessSchema),
    async (c) => {
      const teamId = c.get('teamId')
      const userId = c.get('userId')
      const input = c.req.valid('json')
      const draft = await deps.extractFromUrl(input.url)
      const store = deps.collection()
      const existing = await store.findOne({ teamId })
      const merged = mergeDraftIntoExisting(existing, draft)
      const now = deps.now()

      await store.updateOne(
        { teamId },
        {
          $set: {
            ...merged,
            extractedFromUrl: draft.websiteUrl ?? input.url,
            extractedAt: now,
            updatedBy: userId,
            updatedAt: now,
          },
          $setOnInsert: { teamId, createdAt: now },
        },
        { upsert: true },
      )
      const saved = await store.findOne({ teamId })

      let dashboardResult: {
        dashboard: ReturnType<typeof serializeDashboard>
        created: boolean
      } | null = null

      if (input.createSocialDashboard) {
        const ensured = await deps.ensureSocialDashboard({
          teamId: parseObjectId(teamId, 'teamId'),
          userId,
          name: input.dashboardName,
          now,
        })

        dashboardResult = {
          dashboard: serializeDashboard(ensured.dashboard),
          created: ensured.created,
        }
      }

      const credits = await deps
        .readCredits(teamId)
        .catch(() => ({ enabled: false, grantedUsd: 0, usedUsd: 0, remainingUsd: 0 }))
      const cfg = deps.growthConfig()
      const growthBotMissionPrompt = buildGrowthBotMissionPrompt({
        companyName: saved?.companyName ?? merged.companyName,
        websiteUrl: saved?.websiteUrl ?? input.url,
        tagline: saved?.tagline ?? merged.tagline,
        channels: input.channels,
        dashboardId: dashboardResult?.dashboard.id,
      })

      return c.json({
        context: saved,
        dashboard: dashboardResult?.dashboard ?? null,
        createdDashboard: dashboardResult?.created ?? false,
        growthBotMissionPrompt,
        credits,
        growthRails: {
          socialIntel: Boolean(cfg.scrapeCreators),
          treg: Boolean(cfg.treg),
          phonicVoice: Boolean(cfg.phonic),
          openCommerce: Boolean(cfg.openCommerce),
        },
      })
    },
  )

  return routes
}

export const businessContextRoutes = createBusinessContextRoutes()
