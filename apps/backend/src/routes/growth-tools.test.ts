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

  test('conversation tokens can call growth-tools endpoints', () => {
    expect(conversationTeamApiRoute('GET', '/growth-tools/status')).toBe('canonical')
    expect(conversationTeamApiRoute('GET', '/growth-tools/social-intel')).toBe('canonical')
    expect(conversationTeamApiRoute('POST', '/growth-tools/voice/outbound-call')).toBe('canonical')
  })
})
