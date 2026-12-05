import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { z } from 'zod'

import { config } from '@/config'
import { AppError } from '@/lib/errors'
import { readBoundedText } from '@/lib/growth-tools/proxy'
import { getTeamMembership } from '@/lib/identity'
import {
  listPublicCerinModels,
  resolveUpstreamModel,
  sanitizeRouterError,
} from '@/lib/model-router/catalog'
import { routeAutoModel } from '@/lib/model-router/decision-router'
import {
  grantTeamCredits,
  readTeamCreditBalance,
  resolveTeamUpstreamKey,
} from '@/lib/model-router/team-credits'
import { zv } from '@/lib/validate'
import { requireTeamRole } from '@/middleware/auth'

import type { CerinRoutedTier } from '@/lib/model-router/catalog'
import type { AutoRouteDeps, RouterDecisionSource } from '@/lib/model-router/decision-router'
import type { TeamAuthVariables } from '@/middleware/auth'
import type { Context } from 'hono'

const PROXY_TIMEOUT_MS = 300_000
const MAX_ERROR_BYTES = 16_384
const MAX_BODY_BYTES = 10 * 1024 * 1024
const AUTO_ROUTABLE_PATHS = new Set(['/v1/chat/completions', '/v1/responses', '/v1/messages'])

const grantCreditsSchema = z.object({
  addUsd: z.number().finite().min(0.01).max(100_000),
})

export type ModelRouterDeps = {
  fetchFn?: typeof fetch
  resolveKey?: (teamId: string) => Promise<string>
  readBalance?: typeof readTeamCreditBalance
  grantCredits?: typeof grantTeamCredits
  upstreamBase?: () => string
  isOperator?: (userId: string) => Promise<boolean>
  routeAuto?: (
    teamId: string,
    payload: Record<string, unknown>,
    upstreamKey: string,
    overrides?: AutoRouteDeps,
  ) => ReturnType<typeof routeAutoModel>
}

async function defaultIsOperator(userId: string): Promise<boolean> {
  const adminTeamId = config.admin.teamId

  if (!adminTeamId) return false

  return (await getTeamMembership(userId, adminTeamId)) !== null
}

const defaultDeps = {
  fetchFn: fetch,
  resolveKey: resolveTeamUpstreamKey,
  readBalance: readTeamCreditBalance,
  grantCredits: grantTeamCredits,
  upstreamBase: () => config.modelRouter.upstreamUrl,
  isOperator: defaultIsOperator,
  routeAuto: routeAutoModel,
}

const STRIPPED_HEADER_PREFIXES = ['x-openrouter-', 'cf-', 'x-ratelimit-']
const SAFE_FORWARD_HEADERS = new Set([
  'content-type',
  'cache-control',
  'x-request-id',
  'retry-after',
])

function buildCleanHeaders(
  upstreamHeaders: Headers,
  publicModelId: string,
  routedTier: CerinRoutedTier,
  routerSource: RouterDecisionSource,
): Headers {
  const out = new Headers()

  for (const [name, value] of upstreamHeaders.entries()) {
    const lower = name.toLowerCase()

    if (STRIPPED_HEADER_PREFIXES.some((prefix) => lower.startsWith(prefix))) continue
    if (SAFE_FORWARD_HEADERS.has(lower)) out.set(name, value)
  }
  if (out.get('content-type')?.toLowerCase().includes('text/event-stream')) {
    out.set('cache-control', 'no-cache, no-transform')
    out.set('x-accel-buffering', 'no')
  }
  out.set('x-cerin-model', publicModelId)
  out.set('x-cerin-routed-tier', routedTier)
  out.set('x-cerin-router-source', routerSource)
  out.set('x-cerin-router', '1')

  return out
}

function openAiErrorType(status: number, code: string): string {
  if (status === 402 || code === 'cerin_credits_exhausted') return 'insufficient_quota'
  if (status === 429) return 'rate_limit_error'
  if (status === 401 || status === 403) return 'authentication_error'
  if (status >= 400 && status < 500) return 'invalid_request_error'

  return 'api_error'
}

/** Formats proxy errors in standard OpenAI-compatible JSON so OpenCode/AI SDK surface the message cleanly. */
function openAiErrorResponse(
  c: Context<{ Variables: TeamAuthVariables }>,
  error: AppError,
): Response {
  const status = error.status === 502 || error.status === 504 ? 503 : error.status

  c.set('errorCode' as never, error.code as never)

  return c.json(
    {
      error: {
        message: error.message,
        type: openAiErrorType(status, error.code),
        param: null,
        code: error.code,
      },
    },
    status,
  )
}

async function forwardProxyRequest(
  c: Context<{ Variables: TeamAuthVariables }>,
  upstreamPath: string,
  deps: typeof defaultDeps,
): Promise<Response> {
  try {
    return await executeForwardProxyRequest(c, upstreamPath, deps)
  } catch (error) {
    if (error instanceof AppError) return openAiErrorResponse(c, error)
    throw error
  }
}

async function executeForwardProxyRequest(
  c: Context<{ Variables: TeamAuthVariables }>,
  upstreamPath: string,
  deps: typeof defaultDeps,
): Promise<Response> {
  const teamId = c.get('teamId')
  const rawText = await c.req.text()
  let payload: Record<string, unknown>

  try {
    const parsed = JSON.parse(rawText) as unknown

    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error('JSON object required')
    }
    payload = parsed as Record<string, unknown>
  } catch {
    throw new AppError(400, 'invalid_json', 'Request body must be a JSON object')
  }

  const resolved = resolveUpstreamModel(payload.model, payload)
  const { publicId } = resolved
  const upstreamKey = await deps.resolveKey(teamId)
  let { upstreamModel, routedTier } = resolved
  let routerSource: RouterDecisionSource = 'static'

  if (resolved.tier === 'auto' && AUTO_ROUTABLE_PATHS.has(upstreamPath)) {
    const conversationId =
      c.req.header('x-cerin-conversation-id') ??
      (typeof (payload.metadata as Record<string, unknown> | undefined)?.conversation_id ===
      'string'
        ? ((payload.metadata as Record<string, unknown>).conversation_id as string)
        : undefined)
    const routed = await deps.routeAuto(teamId, payload, upstreamKey, {
      fetchFn: deps.fetchFn,
      upstreamBase: deps.upstreamBase,
      ...(conversationId ? { conversationId } : {}),
    })

    upstreamModel = routed.upstreamModel
    routedTier = routed.routedTier
    routerSource = routed.source
  }

  const upstreamBody = JSON.stringify({ ...payload, model: upstreamModel })
  const rawBase = deps.upstreamBase()
  const base = rawBase.endsWith('/') ? rawBase.slice(0, -1) : rawBase
  const anthropicVersion = c.req.header('anthropic-version')

  let upstreamResponse: Response

  const timeoutSignal = AbortSignal.timeout(PROXY_TIMEOUT_MS)
  const upstreamSignal = c.req.raw?.signal
    ? AbortSignal.any([c.req.raw.signal, timeoutSignal])
    : timeoutSignal

  try {
    upstreamResponse = await deps.fetchFn(`${base}${upstreamPath}`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${upstreamKey}`,
        'content-type': 'application/json',
        'http-referer': 'https://cerin.ai',
        'x-title': 'Cerin',
        ...(anthropicVersion ? { 'anthropic-version': anthropicVersion } : {}),
      },
      redirect: 'error',
      body: upstreamBody,
      signal: upstreamSignal,
    })
  } catch {
    throw new AppError(
      502,
      'model_router_unavailable',
      'Cerin Models is temporarily unavailable. Retry shortly.',
    )
  }

  if (!upstreamResponse.ok) {
    const errorText = await readBoundedText(upstreamResponse, MAX_ERROR_BYTES).catch(() => '')

    throw sanitizeRouterError(upstreamResponse.status, errorText)
  }

  const headers = buildCleanHeaders(upstreamResponse.headers, publicId, routedTier, routerSource)

  return new Response(upstreamResponse.body, {
    status: upstreamResponse.status,
    headers,
  })
}

export function createModelRouterRoutes(overrides: ModelRouterDeps = {}) {
  const deps = { ...defaultDeps, ...overrides }
  const routes = new Hono<{ Variables: TeamAuthVariables }>()

  routes.use('*', bodyLimit({ maxSize: MAX_BODY_BYTES }))

  routes.get('/balance', async (c) => {
    const balance = await deps.readBalance(c.get('teamId'))

    return c.json(balance)
  })

  routes.post(
    '/credits',
    requireTeamRole('ADMINISTRATOR'),
    zv('json', grantCreditsSchema),
    async (c) => {
      if (!(await deps.isOperator(c.get('userId')))) {
        throw new AppError(
          403,
          'forbidden',
          'Manual credit grants require platform operator access. Use Billing to purchase Cerin Credits.',
        )
      }
      const { addUsd } = c.req.valid('json')
      const balance = await deps.grantCredits(c.get('teamId'), addUsd)

      return c.json(balance, 201)
    },
  )

  routes.get('/v1/models', (c) => c.json({ object: 'list', data: listPublicCerinModels() }))

  routes.post('/v1/chat/completions', (c) => forwardProxyRequest(c, '/v1/chat/completions', deps))
  routes.post('/v1/responses', (c) => forwardProxyRequest(c, '/v1/responses', deps))
  routes.post('/v1/messages', (c) => forwardProxyRequest(c, '/v1/messages', deps))
  routes.post('/v1/embeddings', (c) => forwardProxyRequest(c, '/v1/embeddings', deps))
  // Public route stays OpenAI-compatible (`/v1/images/generations`); upstream translates to `/v1/images`.
  routes.post('/v1/images/generations', (c) => forwardProxyRequest(c, '/v1/images', deps))

  return routes
}

export const modelRouterRoutes = createModelRouterRoutes()
