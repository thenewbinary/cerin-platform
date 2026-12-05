import { describe, expect, test } from 'bun:test'
import { Hono } from 'hono'

import { AppError } from '@/lib/errors'
import { conversationTeamApiRoute } from '@/routes/teams/conversation-api-routes'

import { createModelRouterRoutes } from './model-router'

import type { ModelRouterDeps } from './model-router'
import type { CerinTeamRole } from '@/lib/identity/types'
import type { TeamAuthVariables } from '@/middleware/auth'

type FetchInput = Parameters<typeof fetch>[0]

function urlOf(input: FetchInput): string {
  if (typeof input === 'string') return input
  if (input instanceof URL) return input.href

  return input.url
}

function buildApp(role: CerinTeamRole, deps: ModelRouterDeps = {}) {
  const app = new Hono<{ Variables: TeamAuthVariables }>()

  app.onError((err, c) => {
    if (err instanceof AppError) {
      return c.json({ error: { code: err.code, message: err.message } }, err.status as never)
    }

    return c.json({ error: { code: 'internal', message: err.message } }, 500)
  })

  app.use('*', async (c, next) => {
    c.set('teamId', 'team-alpha')
    c.set('userId', 'user-1')
    c.set('teamRole', role)
    await next()
  })

  app.route('/', createModelRouterRoutes(deps))

  return app
}

describe('model-router routes', () => {
  test('GET /v1/models lists public cerin/* models without upstream provider leakage', async () => {
    const app = buildApp('EDITOR')
    const res = await app.request('/v1/models')

    expect(res.status).toBe(200)
    const body = (await res.json()) as { object: string; data: { id: string }[] }

    expect(body.object).toBe('list')
    expect(body.data.map((m) => m.id)).toEqual([
      'cerin/auto',
      'cerin/fast',
      'cerin/pro',
      'cerin/coder',
    ])
    expect(JSON.stringify(body).toLowerCase()).not.toContain('openrouter')
  })

  test('GET /balance and POST /credits enforce admin gate on credit grants', async () => {
    const memberApp = buildApp('EDITOR', {
      readBalance: () =>
        Promise.resolve({ enabled: true, grantedUsd: 25, usedUsd: 5, remainingUsd: 20 }),
      grantCredits: () =>
        Promise.resolve({ enabled: true, grantedUsd: 50, usedUsd: 5, remainingUsd: 45 }),
    })

    const balRes = await memberApp.request('/balance')

    expect(balRes.status).toBe(200)
    expect(await balRes.json()).toEqual({
      enabled: true,
      grantedUsd: 25,
      usedUsd: 5,
      remainingUsd: 20,
    })

    const forbiddenGrant = await memberApp.request('/credits', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ addUsd: 25 }),
    })

    expect(forbiddenGrant.status).toBe(403)

    const nonOperatorAdminApp = buildApp('ADMINISTRATOR', {
      isOperator: () => Promise.resolve(false),
      grantCredits: (_teamId, addUsd) =>
        Promise.resolve({
          enabled: true,
          grantedUsd: addUsd,
          usedUsd: 0,
          remainingUsd: addUsd,
        }),
    })
    const deniedNonOperator = await nonOperatorAdminApp.request('/credits', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ addUsd: 25 }),
    })

    expect(deniedNonOperator.status).toBe(403)

    const operatorAdminApp = buildApp('ADMINISTRATOR', {
      isOperator: () => Promise.resolve(true),
      grantCredits: (_teamId, addUsd) =>
        Promise.resolve({
          enabled: true,
          grantedUsd: addUsd,
          usedUsd: 0,
          remainingUsd: addUsd,
        }),
    })
    const okGrant = await operatorAdminApp.request('/credits', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ addUsd: 25 }),
    })

    expect(okGrant.status).toBe(201)
    expect(await okGrant.json()).toEqual({
      enabled: true,
      grantedUsd: 25,
      usedUsd: 0,
      remainingUsd: 25,
    })
  })

  test('POST /v1/chat/completions rewrites model, injects server-side key, strips OpenRouter headers, and streams SSE', async () => {
    let forwardedUrl = ''
    let forwardedAuth = ''
    let forwardedBody: Record<string, unknown> = {}

    const app = buildApp('EDITOR', {
      upstreamBase: () => 'https://upstream.example/api/',
      resolveKey: () => Promise.resolve('sk-or-v1-hidden-key'),
      fetchFn: ((input: FetchInput, init?: RequestInit) => {
        forwardedUrl = urlOf(input)
        forwardedAuth = new Headers(init?.headers).get('authorization') ?? ''
        forwardedBody =
          typeof init?.body === 'string' ? (JSON.parse(init.body) as Record<string, unknown>) : {}

        const stream = new ReadableStream({
          start(controller) {
            controller.enqueue(
              new TextEncoder().encode('data: {"choices":[{"delta":{"content":"hi"}}]}\n\n'),
            )
            controller.close()
          },
        })

        return Promise.resolve(
          new Response(stream, {
            status: 200,
            headers: {
              'content-type': 'text/event-stream',
              'x-openrouter-provider': 'anthropic',
              'cf-ray': '12345',
              'x-request-id': 'req_1',
            },
          }),
        )
      }) as typeof fetch,
    })

    const res = await app.request('/v1/chat/completions', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        model: 'cerin/fast',
        stream: true,
        messages: [{ role: 'user', content: 'hello' }],
      }),
    })

    expect(res.status).toBe(200)
    expect(forwardedUrl).toBe('https://upstream.example/api/v1/chat/completions')
    expect(forwardedAuth).toBe('Bearer sk-or-v1-hidden-key')
    expect(forwardedBody.model).toBe('deepseek/deepseek-v4.1-flash-1017')
    expect(res.headers.get('x-openrouter-provider')).toBeNull()
    expect(res.headers.get('cf-ray')).toBeNull()
    expect(res.headers.get('x-cerin-model')).toBe('cerin/fast')
    expect(res.headers.get('x-cerin-routed-tier')).toBe('fast')
    expect(res.headers.get('x-cerin-router-source')).toBe('static')
    expect(res.headers.get('x-cerin-router')).toBe('1')
    expect(res.headers.get('content-type')).toBe('text/event-stream')
    expect(await res.text()).toContain('"content":"hi"')
  })

  test('POST /v1/messages forwards anthropic-version header and sanitizes upstream 402 errors', async () => {
    const seen: { anthropicVersion: string | null } = { anthropicVersion: null }

    const app = buildApp('EDITOR', {
      resolveKey: () => Promise.resolve('sk-or-v1-hidden-key'),
      fetchFn: ((_input: FetchInput, init?: RequestInit) => {
        seen.anthropicVersion = new Headers(init?.headers).get('anthropic-version')

        return Promise.resolve(
          new Response('OpenRouter key sk-or-v1-hidden-key insufficient credits', {
            status: 402,
          }),
        )
      }) as typeof fetch,
    })

    const res = await app.request('/v1/messages', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({ model: 'cerin/pro', max_tokens: 128, messages: [] }),
    })

    expect(seen.anthropicVersion).toBe('2023-06-01')
    expect(res.status).toBe(402)
    const body = (await res.json()) as {
      error: { message: string; type: string; param: null; code: string }
    }

    expect(body.error.code).toBe('cerin_credits_exhausted')
    expect(body.error.type).toBe('insufficient_quota')
    expect(body.error.param).toBeNull()
    expect(body.error.message.toLowerCase()).not.toContain('openrouter')
    expect(body.error.message).not.toContain('sk-or-v1')
  })

  test('preserves scrubbed 400 error details, sets redirect:error, and supports embeddings & image generation', async () => {
    const seen: { url: string; redirect?: string }[] = []
    const app = buildApp('EDITOR', {
      upstreamBase: () => 'https://upstream.example/api',
      resolveKey: () => Promise.resolve('sk-or-v1-secret'),
      fetchFn: ((input: FetchInput, init?: RequestInit) => {
        const url = urlOf(input)

        seen.push({ url, redirect: init?.redirect })
        if (url.endsWith('/v1/chat/completions')) {
          return Promise.resolve(
            new Response(
              JSON.stringify({
                error: {
                  message:
                    'OpenRouter rejected sk-or-v1-secret: max_tokens exceeds context length 128000',
                },
              }),
              { status: 400, headers: { 'content-type': 'application/json' } },
            ),
          )
        }

        return Promise.resolve(
          new Response(JSON.stringify({ ok: true, url }), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          }),
        )
      }) as typeof fetch,
    })

    const bad = await app.request('/v1/chat/completions', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ model: 'cerin/auto', messages: [] }),
    })

    expect(bad.status).toBe(400)
    const badText = await bad.text()

    expect(badText).toContain('max_tokens exceeds context length 128000')
    expect(badText.toLowerCase()).not.toContain('openrouter')
    expect(badText).not.toContain('sk-or-v1-secret')

    const emb = await app.request('/v1/embeddings', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ model: 'openai/text-embedding-3-small', input: 'hello' }),
    })

    expect(emb.status).toBe(200)

    const img = await app.request('/v1/images/generations', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ model: 'openai/gpt-image-1', prompt: 'minimal poster' }),
    })

    expect(img.status).toBe(200)
    expect(seen.map((s) => s.url)).toEqual([
      'https://upstream.example/api/alpha/decisions',
      'https://upstream.example/api/v1/chat/completions',
      'https://upstream.example/api/v1/embeddings',
      'https://upstream.example/api/v1/images',
    ])
    expect(seen.every((s) => s.redirect === 'error')).toBe(true)
  })

  test('POST /v1/chat/completions with cerin/auto uses decision router and stamps routing headers', async () => {
    let forwardedModel = ''
    const app = buildApp('EDITOR', {
      upstreamBase: () => 'https://upstream.example/api',
      resolveKey: () => Promise.resolve('sk-or-v1-secret'),
      fetchFn: ((input: FetchInput, init?: RequestInit) => {
        const url = urlOf(input)

        if (url.endsWith('/alpha/decisions')) {
          return Promise.resolve(
            new Response(
              JSON.stringify({
                answers: {
                  tier: {
                    choice: 'pro',
                    confidence: 0.95,
                    probabilities: { fast: 0.01, coder: 0.03, pro: 0.96 },
                  },
                  needs_frontier: { noul: 0.9 },
                },
              }),
              { status: 200, headers: { 'content-type': 'application/json' } },
            ),
          )
        }
        const raw = typeof init?.body === 'string' ? init.body : '{}'
        const parsed = JSON.parse(raw) as { model?: string }

        forwardedModel = parsed.model ?? ''

        return Promise.resolve(
          new Response(JSON.stringify({ id: 'chatcmpl_1', choices: [] }), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          }),
        )
      }) as typeof fetch,
    })

    const res = await app.request('/v1/chat/completions', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        model: 'cerin/auto',
        messages: [{ role: 'user', content: 'Prove the consensus liveness bound.' }],
      }),
    })

    expect(res.status).toBe(200)
    expect(forwardedModel).toBe('google/gemini-4-neon')
    expect(res.headers.get('x-cerin-model')).toBe('cerin/auto')
    expect(res.headers.get('x-cerin-routed-tier')).toBe('pro')
    expect(res.headers.get('x-cerin-router-source')).toBe('decision')
  })

  test('conversation tokens can call inference/embeddings/images/balance/models but never credit grants', () => {
    expect(conversationTeamApiRoute('GET', '/model-router/balance')).toBe('canonical')
    expect(conversationTeamApiRoute('GET', '/model-router/v1/models')).toBe('canonical')
    expect(conversationTeamApiRoute('POST', '/model-router/v1/chat/completions')).toBe('canonical')
    expect(conversationTeamApiRoute('POST', '/model-router/v1/responses')).toBe('canonical')
    expect(conversationTeamApiRoute('POST', '/model-router/v1/messages')).toBe('canonical')
    expect(conversationTeamApiRoute('POST', '/model-router/v1/embeddings')).toBe('canonical')
    expect(conversationTeamApiRoute('POST', '/model-router/v1/images/generations')).toBe(
      'canonical',
    )
    expect(conversationTeamApiRoute('POST', '/model-router/credits')).toBeNull()
  })

  test('SSE responses include no-buffering headers to prevent proxy stalls', async () => {
    const app = buildApp('EDITOR', {
      resolveKey: () => Promise.resolve('sk-or-test'),
      fetchFn: ((_input: FetchInput) =>
        Promise.resolve(
          new Response('data: {"ok":true}\n\ndata: [DONE]\n\n', {
            status: 200,
            headers: { 'content-type': 'text/event-stream; charset=utf-8' },
          }),
        )) as typeof fetch,
    })

    const res = await app.request('/v1/chat/completions', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ model: 'cerin/fast', stream: true, messages: [] }),
    })

    expect(res.status).toBe(200)
    expect(res.headers.get('cache-control')).toBe('no-cache, no-transform')
    expect(res.headers.get('x-accel-buffering')).toBe('no')
    expect(await res.text()).toContain('data: [DONE]')
  })
})
