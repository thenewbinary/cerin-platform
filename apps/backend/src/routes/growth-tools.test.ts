import { describe, expect, test } from 'bun:test'
import { Hono } from 'hono'

import { growthToolsConfig } from '@/config/growth-tools'
import { AppError } from '@/lib/errors'
import { conversationTeamApiRoute } from '@/routes/teams/conversation-api-routes'

import { createGrowthToolsRoutes } from './growth-tools'

import type { GrowthToolsDeps } from './growth-tools'
import type { GrowthToolsConfig } from '@/config/growth-tools'
import type { ExternalUsageDeps, ExternalUsageRecord } from '@/lib/billing/external-usage'
import type { PhonicScopeStore } from '@/lib/growth-tools/phonic-scope'
import type { TeamAuthVariables } from '@/middleware/auth'

type FetchInput = Parameters<typeof fetch>[0]

function makeMemoryUsageDeps(): { rows: Map<string, ExternalUsageRecord>; deps: ExternalUsageDeps } {
  const rows = new Map<string, ExternalUsageRecord>()
  const deps: ExternalUsageDeps = {
    collection: () => ({
      insertOne: async (doc) => {
        rows.set(doc._id, { ...doc })
      },
      findOneAndUpdate: async (filter, update) => {
        const cur = rows.get(filter._id)

        if (!cur || cur.status !== filter.status) return null
        const next = { ...cur, ...update.$set }

        rows.set(filter._id, next)

        return next
      },
      aggregate: () => ({ toArray: async () => [] }),
    }),
    assertCredits: async () => undefined,
    debitCredits: async () => true,
    upstreamRatio: () => 0.74,
  }

  return { rows, deps }
}

function makeMemoryPhonicScope(): PhonicScopeStore {
  const keys = new Set<string>()

  return {
    record: (teamId, kind, externalId) => {
      keys.add(`${teamId}:${kind}:${externalId}`)

      return Promise.resolve()
    },
    owns: (teamId, kind, externalId) =>
      Promise.resolve(keys.has(`${teamId}:${kind}:${externalId}`)),
    listIds: (teamId, kind) => {
      const prefix = `${teamId}:${kind}:`
      const out = new Set<string>()

      for (const k of keys) {
        if (k.startsWith(prefix)) out.add(k.slice(prefix.length))
      }

      return Promise.resolve(out)
    },
  }
}

function urlOf(input: FetchInput): string {
  if (typeof input === 'string') return input
  if (input instanceof URL) return input.href

  return input.url
}

function buildApp(deps: GrowthToolsDeps = {}, teamId = 'team-1') {
  const app = new Hono<{ Variables: TeamAuthVariables }>()

  app.onError((err, c) => {
    if (err instanceof AppError) {
      return c.json({ error: { code: err.code, message: err.message } }, err.status as never)
    }

    return c.json({ error: { code: 'internal', message: err.message } }, 500)
  })
  app.use('*', async (c, next) => {
    c.set('teamId', teamId)
    c.set('userId', 'user-1')
    c.set('teamRole', 'EDITOR')
    await next()
  })
  app.route(
    '/',
    createGrowthToolsRoutes({
      phonicScope: makeMemoryPhonicScope(),
      usageDeps: makeMemoryUsageDeps().deps,
      ...deps,
    }),
  )

  return app
}

const FULL_CONFIG: GrowthToolsConfig = {
  scrapeCreators: { apiKey: 'sc_secret', apiUrl: 'https://api.scrapecreators.com' },
  treg: { apiKey: 'treg_secret', apiUrl: 'https://treg.to' },
  phonic: { apiKey: 'phonic_secret', apiUrl: 'https://api.phonic.ai' },
  openCommerce: { apiKey: 'oc_secret', apiUrl: 'https://api.opencommerce.ai' },
}

describe('growth-tools routes', () => {
  test('growthToolsConfig defaults Treg to https://treg.to when TREG_API_URL is unset', () => {
    const prevKey = process.env.TREG_API_KEY
    const prevUrl = process.env.TREG_API_URL

    process.env.TREG_API_KEY = 'treg_test_key'
    delete process.env.TREG_API_URL
    try {
      expect(growthToolsConfig().treg).toEqual({
        apiKey: 'treg_test_key',
        apiUrl: 'https://treg.to',
      })
    } finally {
      if (prevKey === undefined) delete process.env.TREG_API_KEY
      else process.env.TREG_API_KEY = prevKey
      if (prevUrl === undefined) delete process.env.TREG_API_URL
      else process.env.TREG_API_URL = prevUrl
    }
  })

  test('GET /status reports enabled rails without exposing secrets', async () => {
    const app = buildApp({ growthConfig: () => FULL_CONFIG })
    const res = await app.request('/status')

    expect(res.status).toBe(200)
    const body = (await res.json()) as Record<string, boolean>

    expect(body).toEqual({
      socialIntel: true,
      treg: true,
      phonicVoice: true,
      openCommerce: true,
    })
    expect(JSON.stringify(body)).not.toContain('secret')
  })

  test('GET /social-intel injects x-api-key server-side, forwards params, and blocks unsafe paths', async () => {
    const seen = { url: '', apiKey: '' }
    const app = buildApp({
      growthConfig: () => FULL_CONFIG,
      fetchFn: ((input: FetchInput, init?: RequestInit) => {
        seen.url = urlOf(input)
        seen.apiKey = new Headers(init?.headers).get('x-api-key') ?? ''

        return Promise.resolve(
          new Response(JSON.stringify({ tweets: [{ id: '1' }] }), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          }),
        )
      }) as typeof fetch,
    })

    const bad = await app.request('/social-intel?path=/etc/passwd')

    expect(bad.status).toBe(400)

    const ok = await app.request('/social-intel?path=/v1/twitter/user/tweets&handle=cerin_ai')

    expect(ok.status).toBe(200)
    expect(seen.url).toBe('https://api.scrapecreators.com/v1/twitter/user/tweets?handle=cerin_ai')
    expect(seen.apiKey).toBe('sc_secret')
    expect(await ok.json()).toEqual({ tweets: [{ id: '1' }] })
  })

  test('POST /voice/outbound-call validates E.164 and calls Phonic.ai server-side', async () => {
    const seen = { url: '', auth: '', body: {} as Record<string, unknown> }
    const app = buildApp({
      growthConfig: () => FULL_CONFIG,
      fetchFn: ((input: FetchInput, init?: RequestInit) => {
        seen.url = urlOf(input)
        seen.auth = new Headers(init?.headers).get('authorization') ?? ''
        seen.body =
          typeof init?.body === 'string' ? (JSON.parse(init.body) as Record<string, unknown>) : {}

        return Promise.resolve(
          new Response(JSON.stringify({ conversation_id: 'conv_123' }), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          }),
        )
      }) as typeof fetch,
    })

    const bad = await app.request('/voice/outbound-call', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ toPhoneNumber: '555-1234' }),
    })

    expect(bad.status).toBe(400)

    // Existing outbound-call test uses an owned agent or no agent reference
    const ok = await app.request('/voice/outbound-call', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        toPhoneNumber: '+15551234567',
        config: { system_prompt: 'Follow up on demo request' },
        dryRun: true,
      }),
    })

    expect(ok.status).toBe(201)
    expect(seen.url).toBe('https://api.phonic.ai/v1/conversations/outbound_call')
    expect(seen.auth).toBe('Bearer phonic_secret')
    expect(seen.body).toEqual({
      to_phone_number: '+15551234567',
      config: { system_prompt: 'Follow up on demo request' },
      dry_run: true,
    })
  })

  test('proxies all Treg and Opencommerce tools with server-side auth, redirect:error, full pass-through, and error details', async () => {
    const seen: {
      method: string
      url: string
      auth: string
      apiKey: string
      tregToken: string
      redirect?: string
      body: string
    }[] = []
    const bigText = 'x'.repeat(5000)
    const app = buildApp({
      growthConfig: () => ({
        scrapeCreators: { apiKey: 'sc_key', apiUrl: 'https://api.scrapecreators.com' },
        treg: { apiKey: 'treg_secret', apiUrl: 'https://treg.to' },
        phonic: null,
        openCommerce: { apiKey: 'oc_secret', apiUrl: 'https://api.opencommerce.ai' },
      }),
      fetchFn: ((input: FetchInput, init?: RequestInit) => {
        const url = urlOf(input)
        const headers = new Headers(init?.headers)

        seen.push({
          method: init?.method ?? 'GET',
          url,
          auth: headers.get('authorization') ?? '',
          apiKey: headers.get('x-api-key') ?? '',
          tregToken: headers.get('x-treg-token') ?? '',
          redirect: init?.redirect,
          body: typeof init?.body === 'string' ? init.body : '',
        })
        if (url.includes('rate-limited')) {
          return Promise.resolve(
            new Response(JSON.stringify({ message: 'Quota exceeded for handle' }), {
              status: 429,
              headers: { 'content-type': 'application/json' },
            }),
          )
        }
        if (url.includes('export.csv')) {
          return Promise.resolve(
            new Response(bigText, { status: 202, headers: { 'content-type': 'text/csv' } }),
          )
        }
        if (url.includes('carts/c1')) {
          return Promise.resolve(new Response(null, { status: 204 }))
        }

        return Promise.resolve(
          new Response(JSON.stringify({ ok: true, proxied: url }), {
            status: init?.method === 'POST' ? 201 : 200,
            headers: {
              'content-type': 'application/json',
              ...(url.startsWith('https://treg.to/') ? { 'x-treg-call-id': 'call_abc123' } : {}),
            },
          }),
        )
      }) as typeof fetch,
    })

    const tregPost = await app.request('/treg/call/seo.audit?region=us', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ domain: 'northwind.studio' }),
    })

    expect(tregPost.status).toBe(201)
    expect(tregPost.headers.get('x-treg-call-id')).toBe('call_abc123')
    expect(seen[0]).toEqual({
      method: 'POST',
      url: 'https://treg.to/call/seo.audit?region=us',
      auth: '',
      apiKey: '',
      tregToken: 'treg_secret',
      redirect: 'error',
      body: JSON.stringify({ domain: 'northwind.studio' }),
    })

    const ocGet = await app.request('/opencommerce/v1/products/search?q=studio+light')

    expect(ocGet.status).toBe(200)
    expect(seen[1]?.url).toBe('https://api.opencommerce.ai/v1/products/search?q=studio+light')
    expect(seen[1]?.auth).toBe('Bearer oc_secret')
    expect(seen[1]?.redirect).toBe('error')

    const bigPass = await app.request('/treg/v1/export.csv')

    expect(bigPass.status).toBe(202)
    expect(bigPass.headers.get('content-type')).toBe('text/csv')
    expect(await bigPass.text()).toBe(bigText)

    const delCart = await app.request('/opencommerce/v1/carts/c1', { method: 'DELETE' })

    expect(delCart.status).toBe(204)

    const traversal = await app.request('/treg/v1/%252e%252e/secret')

    expect(traversal.status).toBe(400)

    const limited = await app.request('/social-intel?path=/v1/rate-limited/feed')

    expect(limited.status).toBe(429)
    expect(await limited.text()).toContain('Quota exceeded for handle')
  })

  test('isolates Phonic resources per team, blocks credential/project endpoints, and proxies ScrapeCreators paths', async () => {
    const seen: { method: string; url: string; auth: string | null; apiKey: string | null }[] = []
    const sharedScope = makeMemoryPhonicScope()
    const deps: GrowthToolsDeps = {
      phonicScope: sharedScope,
      growthConfig: () => ({
        scrapeCreators: { apiKey: 'sc_key', apiUrl: 'https://api.scrapecreators.com' },
        treg: null,
        phonic: { apiKey: 'phonic_secret', apiUrl: 'https://api.phonic.ai' },
        openCommerce: null,
      }),
      fetchFn: ((input: FetchInput, init?: RequestInit) => {
        const headers = new Headers(init?.headers)
        const url = urlOf(input)

        seen.push({
          method: init?.method ?? 'GET',
          url,
          auth: headers.get('authorization'),
          apiKey: headers.get('x-api-key'),
        })
        if (url.endsWith('/v1/agents')) {
          return Promise.resolve(
            new Response(JSON.stringify({ id: 'agent_team1', name: 'team1-caller' }), {
              status: 201,
              headers: { 'content-type': 'application/json' },
            }),
          )
        }
        if (url.endsWith('/v1/conversations/outbound_call')) {
          return Promise.resolve(
            new Response(JSON.stringify({ conversation_id: 'conv_team1' }), {
              status: 201,
              headers: { 'content-type': 'application/json' },
            }),
          )
        }
        if (url.endsWith('/v1/conversations')) {
          return Promise.resolve(
            new Response(
              JSON.stringify({ conversations: [{ id: 'conv_team1' }, { id: 'conv_other' }] }),
              { status: 200, headers: { 'content-type': 'application/json' } },
            ),
          )
        }

        return Promise.resolve(
          new Response(JSON.stringify({ ok: true, id: 'conv_team1' }), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          }),
        )
      }) as typeof fetch,
    }
    const team1 = buildApp(deps, 'team-1')
    const team2 = buildApp(deps, 'team-2')

    // Shared workspace / credential endpoints are strictly rejected before touching Phonic
    expect(
      (
        await team1.request('/phonic/v1/api_keys', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ name: 'exfil' }),
        })
      ).status,
    ).toBe(403)
    expect((await team1.request('/phonic/v1/projects')).status).toBe(403)
    expect(seen).toHaveLength(0)

    // Team 1 creates an agent -> Team 1 can dial with it; Team 2 gets 403 on BOTH call routes
    expect(
      (
        await team1.request('/phonic/v1/agents', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ name: 'team1-caller' }),
        })
      ).status,
    ).toBe(201)

    const seenBeforeTeam2 = seen.length

    expect(
      (
        await team2.request('/voice/outbound-call', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            toPhoneNumber: '+15551234567',
            config: { agent: 'team1-caller' },
          }),
        })
      ).status,
    ).toBe(403)
    expect(
      (
        await team2.request('/phonic/v1/conversations/outbound_call', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            to_phone_number: '+15551234567',
            config: { agent: 'agent_team1' },
          }),
        })
      ).status,
    ).toBe(403)
    expect(seen).toHaveLength(seenBeforeTeam2)

    // Team 1 places a call with its own agent -> owns conv_team1 and can fetch transcript + filtered list
    const dial = await team1.request('/phonic/v1/conversations/outbound_call', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        to_phone_number: '+15551234567',
        config: { agent: 'team1-caller' },
      }),
    })

    expect(dial.status).toBe(201)

    const transcript = await team1.request('/phonic/v1/conversations/conv_team1')

    expect(transcript.status).toBe(200)
    expect(seen[2]).toEqual({
      method: 'GET',
      url: 'https://api.phonic.ai/v1/conversations/conv_team1',
      auth: 'Bearer phonic_secret',
      apiKey: null,
    })

    const team1List = await team1.request('/phonic/v1/conversations')

    expect(await team1List.json()).toEqual({ conversations: [{ id: 'conv_team1' }] })

    // Team 2 cannot access Team 1's conversation or see it in list
    expect((await team2.request('/phonic/v1/conversations/conv_team1')).status).toBe(404)
    expect(await (await team2.request('/phonic/v1/conversations')).json()).toEqual({
      conversations: [],
    })

    const scrapePost = await team1.request('/social-intel/v4/tiktok/search?region=US', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ query: 'founder workflow' }),
    })

    expect(scrapePost.status).toBe(200)
    expect(seen[seen.length - 1]).toEqual({
      method: 'POST',
      url: 'https://api.scrapecreators.com/v4/tiktok/search?region=US',
      auth: null,
      apiKey: 'sc_key',
    })
  })

  test('conversation tokens can call all growth-tools endpoints including overview, Phonic, ScrapeCreators, Treg, and Opencommerce', () => {
    expect(conversationTeamApiRoute('GET', '/growth-tools/status')).toBe('canonical')
    expect(conversationTeamApiRoute('GET', '/growth-tools/overview')).toBe('canonical')
    expect(conversationTeamApiRoute('GET', '/growth-tools/social-intel')).toBe('canonical')
    expect(conversationTeamApiRoute('POST', '/growth-tools/social-intel/v4/search')).toBe(
      'canonical',
    )
    expect(conversationTeamApiRoute('POST', '/growth-tools/voice/outbound-call')).toBe('canonical')
    expect(conversationTeamApiRoute('GET', '/growth-tools/phonic/v1/conversations/c1')).toBe(
      'canonical',
    )
    expect(conversationTeamApiRoute('POST', '/growth-tools/treg/v1/seo/audit')).toBe('canonical')
    expect(conversationTeamApiRoute('GET', '/growth-tools/usage')).toBe('canonical')
    expect(conversationTeamApiRoute('GET', '/connectors/catalog')).toBe('canonical')
    expect(
      conversationTeamApiRoute('GET', '/composio/downloads/abcdef1234567890_handle'),
    ).toBe('canonical')
    expect(conversationTeamApiRoute('DELETE', '/growth-tools/opencommerce/v1/carts/c1')).toBe(
      'canonical',
    )
  })
})
