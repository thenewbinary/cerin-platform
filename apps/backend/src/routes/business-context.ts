import { Hono } from 'hono'

import { extractBusinessContextFromUrl } from '@/lib/business-context/extract'
import { zv } from '@/lib/validate'
import {
  businessContextInputSchema,
  extractBusinessContextSchema,
  teamBusinessContext,
} from '@/models/business-context'

import type { ExtractFetchFn } from '@/lib/business-context/extract'
import type { TeamAuthVariables } from '@/middleware/auth'
import type { BusinessContextInput, BusinessContextRecord } from '@/models/business-context'

export type BusinessContextStore = {
  findOne(filter: { teamId: string }): Promise<BusinessContextRecord | null>
  updateOne(
    filter: { teamId: string },
    update: {
      $set: Partial<BusinessContextRecord>
      $setOnInsert: { teamId: string; createdAt: Date }
    },
    options: { upsert: true },
  ): Promise<unknown>
}

export type BusinessContextRouteDeps = {
  collection?: () => BusinessContextStore
  extractFromUrl?: (url: string, fetchFn?: ExtractFetchFn) => Promise<BusinessContextInput>
  now?: () => Date
}

const defaultDeps = {
  collection: teamBusinessContext as () => BusinessContextStore,
  extractFromUrl: extractBusinessContextFromUrl,
  now: () => new Date(),
}

function preferNonEmpty(existing?: string, fallback?: string): string | undefined {
  return existing && existing.length > 0 ? existing : fallback
}

function preferList<T>(existing?: T[], fallback?: T[]): T[] | undefined {
  return existing && existing.length > 0 ? existing : fallback
}

function mergeDraftIntoExisting(
  existing: BusinessContextRecord | null,
  draft: BusinessContextInput,
): BusinessContextInput {
  if (!existing) return draft

  return {
    companyName: preferNonEmpty(existing.companyName, draft.companyName),
    websiteUrl: draft.websiteUrl ?? existing.websiteUrl,
    tagline: preferNonEmpty(existing.tagline, draft.tagline),
    overview: preferNonEmpty(existing.overview, draft.overview),
    icp: existing.icp ?? draft.icp,
    brandKit: {
      ...draft.brandKit,
      ...existing.brandKit,
      colors: { ...draft.brandKit?.colors, ...existing.brandKit?.colors },
      fonts: { ...draft.brandKit?.fonts, ...existing.brandKit?.fonts },
      neverSay: preferList(existing.brandKit?.neverSay, draft.brandKit?.neverSay),
    },
    products: preferList(existing.products, draft.products),
    socialHandles: preferList(existing.socialHandles, draft.socialHandles),
    competitors: existing.competitors,
    assets: preferList(existing.assets, draft.assets),
  }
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

  routes.post('/extract', zv('json', extractBusinessContextSchema), async (c) => {
    const teamId = c.get('teamId')
    const userId = c.get('userId')
    const { url, apply } = c.req.valid('json')
    const draft = await deps.extractFromUrl(url)

    if (!apply) {
      return c.json({ applied: false, draft })
    }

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

  return routes
}

export const businessContextRoutes = createBusinessContextRoutes()
