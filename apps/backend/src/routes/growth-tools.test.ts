import { describe, expect, test } from 'bun:test'
import { Hono } from 'hono'

import { AppError } from '@/lib/errors'
import { conversationTeamApiRoute } from '@/routes/teams/conversation-api-routes'

import { createGrowthToolsRoutes } from './growth-tools'

import type { GrowthToolsDeps } from './growth-tools'
import type { GrowthToolsConfig } from '@/config/growth-tools'
import type { TeamAuthVariables } from '@/middleware/auth'

type FetchInput = Parameters<typeof fetch>[0]

function urlOf(input: FetchInput): string {
  if (typeof input === 'string') return input
  if (input instanceof URL) return input.href

  return input.url
}

function buildApp(deps: GrowthToolsDeps = {}) {
  const app = new Hono<{ Variables: TeamAuthVariables }>()

  app.onError((err, c) => {
    if (err instanceof AppError) {
      return c.json({ error: { code: err.code, message: err.message } }, err.status as never)
    }

    return c.json({ error: { code: 'internal', message: err.message } }, 500)
  })
  app.use('*', async (c, next) => {
    c.set('teamId', 'team-1')
    c.set('userId', 'user-1')
    c.set('teamRole', 'EDITOR')
    await next()
  })
  app.route('/', createGrowthToolsRoutes(deps))

  return app
}

const FULL_CONFIG: GrowthToolsConfig = {
  scrapeCreators: { apiKey: 'sc_secret', apiUrl: 'https://api.scrapecreators.com' },
  treg: { apiKey: 'treg_secret', apiUrl: 'https://api.treg.to' },
  phonic: { apiKey: 'phonic_secret', apiUrl: 'https://api.phonic.ai' },
  openCommerce: { apiKey: 'oc_secret', apiUrl: 'https://api.opencommerce.ai' },
}

describe('growth-tools routes', () => {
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

    const ok = await app.request('/voice/outbound-call', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        toPhoneNumber: '+15551234567',
        config: { agent: 'growth-caller' },
        dryRun: true,
      }),
    })

    expect(ok.status).toBe(201)
    expect(seen.url).toBe('https://api.phonic.ai/v1/conversations/outbound_call')
    expect(seen.auth).toBe('Bearer phonic_secret')
    expect(seen.body).toEqual({
      to_phone_number: '+15551234567',
      config: { agent: 'growth-caller' },
      dry_run: true,
    })
  })

  test('proxies all Treg and Opencommerce tools with server-side auth, redirect:error, full pass-through, and error details', async () => {
    const seen: {
      method: string
      url: string
      auth: string
      apiKey: string
      redirect?: string
      body: string
    }[] = []
    const bigText = 'x'.repeat(5000)
    const app = buildApp({
      growthConfig: () => ({
        scrapeCreators: { apiKey: 'sc_key', apiUrl: 'https://api.scrapecreators.com' },
        treg: { apiKey: 'treg_secret', apiUrl: 'https://api.treg.to' },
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
            headers: { 'content-type': 'application/json' },
          }),
        )
      }) as typeof fetch,
    })

    const tregPost = await app.request('/treg/v1/seo/audit?region=us', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ domain: 'northwind.studio' }),
    })

    expect(tregPost.status).toBe(201)
    expect(seen[0]).toEqual({
      method: 'POST',
      url: 'https://api.treg.to/v1/seo/audit?region=us',
      auth: 'Bearer treg_secret',
      apiKey: 'treg_secret',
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

  test('conversation tokens can call all growth-tools endpoints including overview, Treg, and Opencommerce', () => {
    expect(conversationTeamApiRoute('GET', '/growth-tools/status')).toBe('canonical')
    expect(conversationTeamApiRoute('GET', '/growth-tools/overview')).toBe('canonical')
    expect(conversationTeamApiRoute('GET', '/growth-tools/social-intel')).toBe('canonical')
    expect(conversationTeamApiRoute('POST', '/growth-tools/voice/outbound-call')).toBe('canonical')
    expect(conversationTeamApiRoute('POST', '/growth-tools/treg/v1/seo/audit')).toBe('canonical')
    expect(conversationTeamApiRoute('DELETE', '/growth-tools/opencommerce/v1/carts/c1')).toBe(
      'canonical',
    )
  })
})
