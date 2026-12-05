import { Hono } from 'hono'
import { z } from 'zod'

import { config } from '@/config'
import {
  EXTERNAL_UNIT_UPSTREAM_USD,
  readTeamExternalUsageSummary,
  resolveTregUpstreamCostUsd,
} from '@/lib/billing/external-usage'
import { AppError } from '@/lib/errors'
import { meteredUpstreamJson } from '@/lib/growth-tools/metered-fetch'
import {
  assertPhonicCallBodyAllowed,
  defaultPhonicScopeStore,
  extractPhonicResourceId,
  forwardScopedPhonicProxy,
} from '@/lib/growth-tools/phonic-scope'
import { forwardRailProxy, PROXY_METHODS } from '@/lib/growth-tools/proxy'
import { readTeamCreditBalance } from '@/lib/model-router/team-credits'
import { zv } from '@/lib/validate'
import { teamBusinessContext } from '@/models/business-context'

import type { GrowthToolsConfig } from '@/config/growth-tools'
import type { ExternalUsageDeps } from '@/lib/billing/external-usage'
import type { PhonicScopeStore } from '@/lib/growth-tools/phonic-scope'
import type { TeamCreditBalance } from '@/lib/model-router/team-credits'
import type { TeamAuthVariables } from '@/middleware/auth'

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
  readCredits?: (teamId: string) => Promise<TeamCreditBalance>
  readBusinessContext?: (
    teamId: string,
  ) => Promise<{ companyName?: string; websiteUrl?: string } | null>
  cloudProvider?: () => 'fly' | 'instabox' | 'none'
  phonicScope?: PhonicScopeStore
  usageDeps?: ExternalUsageDeps
}

function detectCloudProvider(): 'fly' | 'instabox' | 'none' {
  if (config.box.defaultProvider === 'fly' && config.box.fly?.apiToken) return 'fly'
  if (config.box.defaultProvider === 'instabox' && config.box.instabox?.apiKey) return 'instabox'
  if (config.box.fly?.apiToken) return 'fly'
  if (config.box.instabox?.apiKey) return 'instabox'

  return 'none'
}

const defaultDeps = {
  fetchFn: fetch,
  growthConfig: () => config.growthTools,
  readCredits: readTeamCreditBalance,
  readBusinessContext: (teamId: string) =>
    teamBusinessContext().findOne({ teamId }, { projection: { companyName: 1, websiteUrl: 1 } }),
  cloudProvider: detectCloudProvider,
  phonicScope: defaultPhonicScopeStore,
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

  /** Unified workspace control-center overview: growth rails, Cloud Computer provider, credits, and brand status. */
  routes.get('/overview', async (c) => {
    const teamId = c.get('teamId')
    const cfg = deps.growthConfig()
    const [credits, brand] = await Promise.all([
      deps
        .readCredits(teamId)
        .catch(() => ({ enabled: false, grantedUsd: 0, usedUsd: 0, remainingUsd: 0 })),
      deps.readBusinessContext(teamId).catch(() => null),
    ])

    return c.json({
      rails: {
        socialIntel: Boolean(cfg.scrapeCreators),
        treg: Boolean(cfg.treg),
        phonicVoice: Boolean(cfg.phonic),
        openCommerce: Boolean(cfg.openCommerce),
      },
      cloudComputerProvider: deps.cloudProvider(),
      modelRouter: credits,
      businessContext: {
        configured: Boolean(brand),
        companyName: brand?.companyName ?? null,
        websiteUrl: brand?.websiteUrl ?? null,
      },
    })
  })

  /** Per-provider external API usage summary (Treg, Phonic, ScrapeCreators, OpenCommerce, Composio, STT). */
  routes.get('/usage', async (c) => {
    const rawDays = Number(c.req.query('days') ?? '30')
    const days = Number.isFinite(rawDays) && rawDays >= 1 ? rawDays : 30

    return c.json(await readTeamExternalUsageSummary(c.get('teamId'), days, deps.usageDeps))
  })

  /** Server-side social intelligence proxy (ScrapeCreators) with path allow-listing. */
  routes.get('/social-intel', async (c) => {
    const cfg = deps.growthConfig().scrapeCreators

    if (!cfg) {
      throw new AppError(503, 'social_intel_unavailable', 'Social intelligence is not configured on this server.')
    }
    const endpointPath = c.req.query('path') ?? ''

    if (!SAFE_SOCIAL_PATH.test(endpointPath) || endpointPath.includes('..')) {
      throw new AppError(400, 'invalid_path', 'Provide a valid versioned social-intel path.')
    }
    const upstreamUrl = new URL(`${cfg.apiUrl}${endpointPath}`)

    for (const [key, value] of new URL(c.req.url).searchParams.entries()) {
      if (key !== 'path') upstreamUrl.searchParams.append(key, value)
    }
    const payload = await meteredUpstreamJson({
      teamId: c.get('teamId'),
      userId: c.get('userId'),
      provider: 'scrape_creators',
      operation: `GET ${endpointPath}`,
      upstreamCostUsd: EXTERNAL_UNIT_UPSTREAM_USD.scrapeCreators,
      errorCode: 'social_intel_failed',
      timeoutMessage: 'Social intelligence upstream timed out.',
      failPrefix: 'Social intelligence request failed',
      url: upstreamUrl.toString(),
      init: { method: 'GET', headers: { 'x-api-key': cfg.apiKey, accept: 'application/json' } },
      fetchFn: deps.fetchFn,
      usageDeps: deps.usageDeps,
    })

    return c.json(payload)
  })

  /** Full pass-through ScrapeCreators proxy: any endpoint/method allowed; API key stays server-side. */
  routes.on([...PROXY_METHODS], '/social-intel/*', (c) =>
    forwardRailProxy(c, {
      railName: 'Social intelligence',
      errorPrefix: 'social_intel',
      prefix: '/social-intel/',
      authMode: 'api-key',
      cfg: deps.growthConfig().scrapeCreators,
      fetchFn: deps.fetchFn,
      metering: {
        provider: 'scrape_creators',
        estimateUpstreamUsd: () => EXTERNAL_UNIT_UPSTREAM_USD.scrapeCreators,
        usageDeps: deps.usageDeps,
      },
    }),
  )

  /** Full pass-through Treg proxy: all tools/endpoints allowed; keys & billing stay server-side. */
  routes.on([...PROXY_METHODS], '/treg/*', (c) =>
    forwardRailProxy(c, {
      railName: 'Treg',
      errorPrefix: 'treg',
      prefix: '/treg/',
      authMode: 'treg',
      cfg: deps.growthConfig().treg,
      fetchFn: deps.fetchFn,
      metering: {
        provider: 'treg',
        estimateUpstreamUsd: (subpath, method) => resolveTregUpstreamCostUsd(subpath, method),
        resolveUpstreamUsd: (subpath, method, res) =>
          resolveTregUpstreamCostUsd(subpath, method, res.headers),
        extractCallId: (res) => res.headers.get('x-treg-call-id'),
        usageDeps: deps.usageDeps,
      },
    }),
  )

  /** Full pass-through Opencommerce proxy: all tools/endpoints allowed; keys & billing stay server-side. */
  routes.on([...PROXY_METHODS], '/opencommerce/*', (c) =>
    forwardRailProxy(c, {
      railName: 'Opencommerce',
      errorPrefix: 'opencommerce',
      prefix: '/opencommerce/',
      cfg: deps.growthConfig().openCommerce,
      fetchFn: deps.fetchFn,
      metering: {
        provider: 'open_commerce',
        estimateUpstreamUsd: () => EXTERNAL_UNIT_UPSTREAM_USD.openCommerce,
        usageDeps: deps.usageDeps,
      },
    }),
  )

  /** Tenant-scoped Phonic.ai proxy: agents, outbound calls, status, transcripts, and recordings. */
  routes.on([...PROXY_METHODS], '/phonic/*', (c) =>
    forwardScopedPhonicProxy(c, {
      cfg: deps.growthConfig().phonic,
      fetchFn: deps.fetchFn,
      scope: deps.phonicScope,
      usageDeps: deps.usageDeps,
    }),
  )

  /** Outbound AI voice call proxy backed by Phonic.ai (`POST /v1/conversations/outbound_call`). */
  routes.post('/voice/outbound-call', zv('json', outboundCallSchema), async (c) => {
    const cfg = deps.growthConfig().phonic

    if (!cfg) {
      throw new AppError(503, 'phonic_voice_unavailable', 'Outbound voice calling is not configured on this server.')
    }
    const body = c.req.valid('json')

    await assertPhonicCallBodyAllowed(
      c.get('teamId'),
      { ...(body.config ? { config: body.config } : {}) },
      deps.phonicScope,
    )
    const payload = await meteredUpstreamJson({
      teamId: c.get('teamId'),
      userId: c.get('userId'),
      provider: 'phonic',
      operation: body.dryRun
        ? 'POST /v1/conversations/outbound_call (dryRun)'
        : 'POST /v1/conversations/outbound_call',
      upstreamCostUsd: body.dryRun ? 0 : EXTERNAL_UNIT_UPSTREAM_USD.phonicCall,
      errorCode: 'phonic_voice_failed',
      timeoutMessage: 'Outbound voice call service timed out.',
      failPrefix: 'Outbound voice call failed',
      url: `${cfg.apiUrl}/v1/conversations/outbound_call`,
      init: {
        method: 'POST',
        headers: { authorization: `Bearer ${cfg.apiKey}`, 'content-type': 'application/json' },
        body: JSON.stringify({
          to_phone_number: body.toPhoneNumber,
          ...(body.config ? { config: body.config } : {}),
          dry_run: body.dryRun ?? false,
        }),
      },
      fetchFn: deps.fetchFn,
      usageDeps: deps.usageDeps,
      extractCallId: (p) => extractPhonicResourceId(p) ?? null,
    })
    const externalId = extractPhonicResourceId(payload)

    if (externalId) await deps.phonicScope.record(c.get('teamId'), 'conversation', externalId)

    return c.json(payload, 201)
  })

  return routes
}

export const growthToolsRoutes = createGrowthToolsRoutes()
