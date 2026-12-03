import { describe, expect, test } from 'bun:test'
import { Hono } from 'hono'

import { formatBusinessContextPrompt } from '@/lib/business-context/prompt'
import { AppError } from '@/lib/errors'
import { conversationTeamApiRoute } from '@/routes/teams/conversation-api-routes'

import { createBusinessContextRoutes } from './business-context'

import type { BusinessContextRouteDeps, BusinessContextStore } from './business-context'
import type { TeamAuthVariables } from '@/middleware/auth'
import type { BusinessContextRecord } from '@/models/business-context'

function applyDottedSet(
  base: Record<string, unknown>,
  $set: Record<string, unknown>,
): Record<string, unknown> {
  const out = structuredClone(base)

  for (const [key, value] of Object.entries($set)) {
    const parts = key.split('.')
    const leaf = parts.pop()

    if (!leaf) continue
    let cursor = out

    for (const segment of parts) {
      const current = cursor[segment]

      if (!current || typeof current !== 'object' || Array.isArray(current)) {
        cursor[segment] = {}
      }
      cursor = cursor[segment] as Record<string, unknown>
    }
    cursor[leaf] = value
  }

  return out
}

function makeFakeStore() {
  const map = new Map<string, BusinessContextRecord>()
  const store: BusinessContextStore = {
    findOne: ({ teamId }) => Promise.resolve(map.get(teamId) ?? null),
    updateOne: ({ teamId }, { $set, $setOnInsert }) => {
      const existing = map.get(teamId)
      const seed: Record<string, unknown> = existing
        ? (existing as unknown as Record<string, unknown>)
        : { ...$setOnInsert, updatedAt: $set.updatedAt ?? $setOnInsert.createdAt }
      const next = applyDottedSet(seed, $set) as unknown as BusinessContextRecord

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

  test('PATCH deep-merges Brand Kit and ICP without wiping sibling fields, and prompt keeps logo/assets/neverSay', async () => {
    const fake = makeFakeStore()
    const app = buildApp({ collection: fake.collection })

    await app.request('/', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        companyName: 'Northwind',
        overview: 'A'.repeat(1800),
        icp: { audience: 'Founders', painPoints: ['Slow growth'] },
        brandKit: {
          colors: { primary: '#18181B', accent: '#C2410C' },
          fonts: { heading: 'Space Grotesk', body: 'Inter' },
          logoUrl: 'https://northwind.studio/logo.svg',
          toneOfVoice: ['Direct'],
        },
        assets: [
          {
            id: 'a1',
            name: 'Hero Product Shot',
            kind: 'product',
            url: 'https://northwind.studio/hero.png',
          },
        ],
      }),
    })

    const patchRes = await app.request('/', {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        icp: { buyingTriggers: ['Launched new tier'] },
        brandKit: {
          colors: { secondary: '#F5F2EC' },
          neverSay: ['Game-changer', 'Synergy'],
        },
        competitors: [{ name: 'Acme', handle: 'acmehq' }],
      }),
    })

    expect(patchRes.status).toBe(200)
    const { context } = (await patchRes.json()) as { context: BusinessContextRecord }

    expect(context.brandKit?.colors).toEqual({
      primary: '#18181B',
      secondary: '#F5F2EC',
      accent: '#C2410C',
    })
    expect(context.brandKit?.fonts).toEqual({ heading: 'Space Grotesk', body: 'Inter' })
    expect(context.brandKit?.logoUrl).toBe('https://northwind.studio/logo.svg')
    expect(context.brandKit?.neverSay).toEqual(['Game-changer', 'Synergy'])
    expect(context.icp).toEqual({
      audience: 'Founders',
      painPoints: ['Slow growth'],
      buyingTriggers: ['Launched new tier'],
    })

    const prompt = formatBusinessContextPrompt(context) ?? ''

    expect(prompt).toContain('Logo URL: https://northwind.studio/logo.svg')
    expect(prompt).toContain('Hero Product Shot (product): https://northwind.studio/hero.png')
    expect(prompt).toContain('NEVER say (anti-slop rules): Game-changer | Synergy')
    expect(prompt).toContain('Acme (@acmehq)')
  })

  test('conversation tokens can read, update, deep-merge, extract, and bootstrap business context', () => {
    expect(conversationTeamApiRoute('GET', '/business-context')).toBe('canonical')
    expect(conversationTeamApiRoute('PUT', '/business-context')).toBe('canonical')
    expect(conversationTeamApiRoute('PATCH', '/business-context')).toBe('canonical')
    expect(conversationTeamApiRoute('POST', '/business-context/extract')).toBe('canonical')
    expect(conversationTeamApiRoute('POST', '/business-context/bootstrap')).toBe('canonical')
    expect(conversationTeamApiRoute('DELETE', '/business-context')).toBeNull()
  })
})
