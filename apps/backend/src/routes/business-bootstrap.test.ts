import { describe, expect, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { AppError } from '@/lib/errors'
import { createBusinessContextRoutes } from '@/routes/business-context'
import { createGrowthToolsRoutes } from '@/routes/growth-tools'

import type { CerinDashboard } from '@/models'
import type { BusinessContextRecord } from '@/models/business-context'
import type { TeamAuthVariables } from '@/middleware/auth'

function makeApp(role: 'VIEWER' | 'EDITOR' | 'ADMINISTRATOR' = 'EDITOR') {
  const teamOid = new ObjectId()
  const storeMap = new Map<string, BusinessContextRecord>()
  let createdDash: CerinDashboard | null = null

  const app = new Hono<{ Variables: TeamAuthVariables }>()

  app.onError((err, c) =>
    err instanceof AppError
      ? c.json({ error: err.code, message: err.message }, err.status as 400)
      : c.json({ error: 'internal', message: err.message }, 500),
  )
  app.use('*', async (c, next) => {
    c.set('teamId', teamOid.toHexString())
    c.set('teamRole', role)
    c.set('userId', 'user-founder')
    await next()
  })

  app.route(
    '/business-context',
    createBusinessContextRoutes({
      collection: () => ({
        findOne: ({ teamId }) => Promise.resolve(storeMap.get(teamId) ?? null),
        updateOne: ({ teamId }, { $set, $setOnInsert }) => {
          const prev = storeMap.get(teamId)

          storeMap.set(teamId, {
            ...(prev ?? { teamId: $setOnInsert.teamId, createdAt: $setOnInsert.createdAt }),
            ...$set,
          } as BusinessContextRecord)

          return Promise.resolve()
        },
      }),
      extractFromUrl: (url) =>
        Promise.resolve({
          companyName: 'Northwind Studio',
          websiteUrl: url,
          tagline: 'Calm software for teams that ship loud work',
          brandKit: { colors: { primary: '#18181B', accent: '#C2410C' } },
        }),
      ensureSocialDashboard: ({ teamId, userId, name, now }) => {
        if (createdDash) return Promise.resolve({ dashboard: createdDash, created: false })
        const ts = now ?? new Date()

        createdDash = {
          _id: new ObjectId(),
          teamId,
          name: name ?? 'Social Command Center',
          description: 'Live studio',
          icon: 'calendar',
          pinnedToSidebar: true,
          template: 'social-command-center',
          layout: [],
          timeRange: {
            periodStart: ts,
            periodEnd: ts,
            granularity: 'day',
          },
          rangePreset: 'last30',
          visibility: 'team',
          createdBy: userId,
          createdAt: ts,
          updatedAt: ts,
        }

        return Promise.resolve({ dashboard: createdDash, created: true })
      },
      readCredits: () =>
        Promise.resolve({ enabled: true, grantedUsd: 25, usedUsd: 3.5, remainingUsd: 21.5 }),
      growthConfig: () => ({
        scrapeCreators: { apiUrl: 'https://api.scrapecreators.com', apiKey: 'secret-sc' },
        treg: { apiUrl: 'https://api.treg.io', apiKey: 'secret-treg' },
        phonic: { apiUrl: 'https://api.phonic.co', apiKey: 'secret-phonic' },
        openCommerce: { apiUrl: 'https://api.opencommerce.dev', apiKey: 'secret-oc' },
      }),
    }),
  )

  app.route(
    '/growth-tools',
    createGrowthToolsRoutes({
      growthConfig: () => ({
        scrapeCreators: { apiUrl: 'https://api.scrapecreators.com', apiKey: 'secret-sc' },
        treg: null,
        phonic: { apiUrl: 'https://api.phonic.co', apiKey: 'secret-phonic' },
        openCommerce: null,
      }),
      cloudProvider: () => 'fly',
      readCredits: () =>
        Promise.resolve({ enabled: true, grantedUsd: 50, usedUsd: 10, remainingUsd: 40 }),
      readBusinessContext: (teamId) => {
        const rec = storeMap.get(teamId)

        return Promise.resolve(
          rec ? { companyName: rec.companyName, websiteUrl: rec.websiteUrl } : null,
        )
      },
    }),
  )

  return { app, storeMap, teamId: teamOid.toHexString() }
}

describe('60-second business bootstrap & growth overview', () => {
  test('Bootstraps Brand Kit + idempotent Social Command Center + tailored Growth Bot prompt', async () => {
    const { app, storeMap, teamId } = makeApp('EDITOR')

    // Pre-seed founder-authored tagline to verify non-destructive merge
    storeMap.set(teamId, {
      teamId,
      tagline: 'Founder custom tagline',
      createdAt: new Date(),
      updatedAt: new Date(),
    })

    const first = await app.request('/business-context/bootstrap', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        url: 'https://northwind.studio',
        channels: ['tiktok', 'instagram'],
      }),
    })

    expect(first.status).toBe(200)
    const body1 = (await first.json()) as {
      context: { companyName: string; tagline: string }
      dashboard: { id: string; name: string }
      createdDashboard: boolean
      growthBotMissionPrompt: string
      credits: { remainingUsd: number }
      growthRails: { socialIntel: boolean; phonicVoice: boolean }
    }

    expect(body1.context.companyName).toBe('Northwind Studio')
    expect(body1.context.tagline).toBe('Founder custom tagline')
    expect(body1.createdDashboard).toBe(true)
    expect(body1.dashboard.name).toBe('Social Command Center')
    expect(body1.growthBotMissionPrompt).toContain('Northwind Studio')
    expect(body1.growthBotMissionPrompt).toContain('tiktok, instagram')
    expect(body1.growthBotMissionPrompt).toContain(body1.dashboard.id)
    expect(body1.credits.remainingUsd).toBe(21.5)
    expect(body1.growthRails.socialIntel).toBe(true)
    expect(body1.growthRails.phonicVoice).toBe(true)

    // Second call is idempotent — reuses existing Social Command Center
    const second = await app.request('/business-context/bootstrap', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ url: 'https://northwind.studio' }),
    })

    expect(second.status).toBe(200)
    const body2 = (await second.json()) as { createdDashboard: boolean; dashboard: { id: string } }

    expect(body2.createdDashboard).toBe(false)
    expect(body2.dashboard.id).toBe(body1.dashboard.id)
  })

  test('Blocks VIEWER from bootstrapping business context', async () => {
    const { app } = makeApp('VIEWER')
    const res = await app.request('/business-context/bootstrap', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ url: 'https://northwind.studio' }),
    })

    expect(res.status).toBe(403)
  })

  test('Growth overview reports Fly provider, credits, rails, and brand status with zero secrets', async () => {
    const { app } = makeApp('EDITOR')
    const res = await app.request('/growth-tools/overview')

    expect(res.status).toBe(200)
    const raw = await res.text()

    expect(raw).not.toContain('secret-')
    const data = JSON.parse(raw) as {
      rails: { socialIntel: boolean; treg: boolean; phonicVoice: boolean; openCommerce: boolean }
      cloudComputerProvider: string
      modelRouter: { remainingUsd: number }
      businessContext: { configured: boolean }
    }

    expect(data.cloudComputerProvider).toBe('fly')
    expect(data.modelRouter.remainingUsd).toBe(40)
    expect(data.rails).toEqual({
      socialIntel: true,
      treg: false,
      phonicVoice: true,
      openCommerce: false,
    })
    expect(data.businessContext.configured).toBe(false)
  })
})
