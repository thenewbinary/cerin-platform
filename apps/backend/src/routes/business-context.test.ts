import { describe, expect, test } from 'bun:test'
import { Hono } from 'hono'

import { AppError } from '@/lib/errors'
import { conversationTeamApiRoute } from '@/routes/teams/conversation-api-routes'

import { createBusinessContextRoutes } from './business-context'

import type { BusinessContextRouteDeps, BusinessContextStore } from './business-context'
import type { TeamAuthVariables } from '@/middleware/auth'
import type { BusinessContextRecord } from '@/models/business-context'

function makeFakeStore() {
  const map = new Map<string, BusinessContextRecord>()
  const store: BusinessContextStore = {
    findOne: ({ teamId }) => Promise.resolve(map.get(teamId) ?? null),
    updateOne: ({ teamId }, { $set, $setOnInsert }) => {
      const existing = map.get(teamId)
      const next: BusinessContextRecord = existing
        ? { ...existing, ...$set }
        : {
            ...$setOnInsert,
            ...$set,
            updatedAt: $set.updatedAt ?? $setOnInsert.createdAt,
          }

      map.set(teamId, next)

      return Promise.resolve({ acknowledged: true })
    },
  }

  return { map, collection: () => store }
}

function buildApp(deps: BusinessContextRouteDeps = {}) {
  const app = new Hono<{ Variables: TeamAuthVariables }>()

  app.onError((err, c) => {
    if (err instanceof AppError) {
      return c.json({ error: { code: err.code, message: err.message } }, err.status as never)
    }

    return c.json({ error: { code: 'internal', message: err.message } }, 500)
  })
  app.use('*', async (c, next) => {
    c.set('teamId', 'team-growth')
    c.set('userId', 'user-founder')
    c.set('teamRole', 'ADMINISTRATOR')
    await next()
  })
  app.route('/', createBusinessContextRoutes(deps))

  return app
}

describe('business-context routes', () => {
  test('GET, PUT, and POST /extract (preview + apply) preserve hand-edited ICP and voice rules', async () => {
    const store = makeFakeStore()
    const app = buildApp({
      collection: store.collection,
      now: () => new Date('2026-12-02T15:00:00Z'),
      extractFromUrl: () =>
        Promise.resolve({
          companyName: 'Extracted Co',
          websiteUrl: 'https://cerin.ai',
          tagline: 'Agents run your business',
          brandKit: {
            colors: { primary: '#112233', secondary: '#445566' },
            fonts: { heading: 'Space Grotesk', body: 'Inter' },
            neverSay: ['Game-changer'],
          },
        }),
    })

    const initial = await app.request('/')

    expect(initial.status).toBe(200)
    expect(await initial.json()).toEqual({ configured: false, context: null })

    // Founder sets hand-edited ICP + neverSay rules.
    const putRes = await app.request('/', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        companyName: 'Cerin',
        icp: { audience: 'Bootstrapped SaaS founders' },
        brandKit: {
          toneOfVoice: ['sharp', 'direct'],
          neverSay: ['Synergy', 'Unlock your potential'],
        },
      }),
    })

    expect(putRes.status).toBe(200)

    // Preview extract without applying leaves stored record intact.
    const previewRes = await app.request('/extract', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ url: 'https://cerin.ai', apply: false }),
    })

    expect(previewRes.status).toBe(200)
    const preview = (await previewRes.json()) as {
      applied: boolean
      draft: { companyName: string }
    }

    expect(preview.applied).toBe(false)
    expect(preview.draft.companyName).toBe('Extracted Co')

    // Applying extract fills missing colors/fonts/tagline without wiping companyName/ICP/neverSay.
    const applyRes = await app.request('/extract', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ url: 'https://cerin.ai', apply: true }),
    })

    expect(applyRes.status).toBe(200)
    const applied = (await applyRes.json()) as {
      applied: boolean
      context: BusinessContextRecord
    }

    expect(applied.applied).toBe(true)
    expect(applied.context.companyName).toBe('Cerin')
    expect(applied.context.tagline).toBe('Agents run your business')
    expect(applied.context.icp?.audience).toBe('Bootstrapped SaaS founders')
    expect(applied.context.brandKit?.colors?.primary).toBe('#112233')
    expect(applied.context.brandKit?.neverSay).toEqual(['Synergy', 'Unlock your potential'])
  })

  test('conversation tokens can read, update, and extract business context', () => {
    expect(conversationTeamApiRoute('GET', '/business-context')).toBe('canonical')
    expect(conversationTeamApiRoute('PUT', '/business-context')).toBe('canonical')
    expect(conversationTeamApiRoute('POST', '/business-context/extract')).toBe('canonical')
    expect(conversationTeamApiRoute('DELETE', '/business-context')).toBeNull()
  })
})
