import { Hono } from 'hono'
import { z } from 'zod'

import { config } from '@/config'
import { AppError } from '@/lib/errors'
import { zv } from '@/lib/validate'

import type { GrowthToolsConfig } from '@/config/growth-tools'
import type { TeamAuthVariables } from '@/middleware/auth'

const REQUEST_TIMEOUT_MS = 25_000
const SAFE_SOCIAL_PATH = /^\/v[1-3]\/[a-z0-9/_-]+$/iu
const E164_PHONE_RE = /^\+[1-9]\d{6,14}$/u

const outboundCallSchema = z.object({
  toPhoneNumber: z
    .string()
    .trim()
    .regex(E164_PHONE_RE, 'Phone number must be E.164 (+15551234567)'),
  config: z.record(z.unknown()).optional(),
  dryRun: z.boolean().optional(),
})

export type GrowthToolsDeps = {
  fetchFn?: typeof fetch
  growthConfig?: () => GrowthToolsConfig
}

const defaultDeps = {
  fetchFn: fetch,
  growthConfig: () => config.growthTools,
}

async function parseUpstreamJson(response: Response): Promise<unknown> {
  const text = await response.text().catch(() => '')

  try {
    return text ? (JSON.parse(text) as unknown) : {}
  } catch {
    return { raw: text.slice(0, 1000) }
  }
}

export function createGrowthToolsRoutes(overrides: GrowthToolsDeps = {}) {
  const deps = { ...defaultDeps, ...overrides }
  const routes = new Hono<{ Variables: TeamAuthVariables }>()

  /** Reports which server-side growth rails are enabled without exposing API keys. */
  routes.get('/status', (c) => {
    const cfg = deps.growthConfig()

    return c.json({
      socialIntel: Boolean(cfg.scrapeCreators),
      treg: Boolean(cfg.treg),
      phonicVoice: Boolean(cfg.phonic),
      openCommerce: Boolean(cfg.openCommerce),
    })
  })

  /** Server-side social intelligence proxy (ScrapeCreators) with path allow-listing. */
  routes.get('/social-intel', async (c) => {
    const cfg = deps.growthConfig().scrapeCreators

    if (!cfg) {
      throw new AppError(
        503,
        'social_intel_unavailable',
        'Social intelligence is not configured on this server.',
      )
    }

    const endpointPath = c.req.query('path') ?? ''

    if (!SAFE_SOCIAL_PATH.test(endpointPath) || endpointPath.includes('..')) {
      throw new AppError(400, 'invalid_path', 'Provide a valid versioned social-intel path.')
    }

    const upstreamUrl = new URL(`${cfg.apiUrl}${endpointPath}`)
    const incomingUrl = new URL(c.req.url)

    for (const [key, value] of incomingUrl.searchParams.entries()) {
      if (key !== 'path') upstreamUrl.searchParams.append(key, value)
    }

    let response: Response

    try {
      response = await deps.fetchFn(upstreamUrl.toString(), {
        method: 'GET',
        headers: { 'x-api-key': cfg.apiKey, accept: 'application/json' },
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      })
    } catch {
      throw new AppError(502, 'social_intel_failed', 'Social intelligence upstream timed out.')
    }

    const payload = await parseUpstreamJson(response)

    if (!response.ok) {
      throw new AppError(
        response.status === 404 ? 404 : 502,
        'social_intel_failed',
        `Social intelligence request failed (HTTP ${String(response.status)}).`,
      )
    }

    return c.json(payload)
  })

  /** Outbound AI voice call proxy backed by Phonic.ai (`POST /v1/conversations/outbound_call`). */
  routes.post('/voice/outbound-call', zv('json', outboundCallSchema), async (c) => {
    const cfg = deps.growthConfig().phonic

    if (!cfg) {
      throw new AppError(
        503,
        'phonic_voice_unavailable',
        'Outbound voice calling is not configured on this server.',
      )
    }

    const body = c.req.valid('json')
    let response: Response

    try {
      response = await deps.fetchFn(`${cfg.apiUrl}/v1/conversations/outbound_call`, {
        method: 'POST',
        headers: {
          authorization: `Bearer ${cfg.apiKey}`,
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          to_phone_number: body.toPhoneNumber,
          ...(body.config ? { config: body.config } : {}),
          dry_run: body.dryRun ?? false,
        }),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      })
    } catch {
      throw new AppError(502, 'phonic_voice_failed', 'Outbound voice call service timed out.')
    }

    const payload = await parseUpstreamJson(response)

    if (!response.ok) {
      throw new AppError(
        response.status === 400 || response.status === 422 ? 400 : 502,
        'phonic_voice_failed',
        `Outbound voice call failed (HTTP ${String(response.status)}).`,
      )
    }

    return c.json(payload, 201)
  })

  return routes
}

export const growthToolsRoutes = createGrowthToolsRoutes()
