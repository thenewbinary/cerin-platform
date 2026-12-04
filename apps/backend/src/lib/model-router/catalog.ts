import { config } from '@/config'
import { AppError } from '@/lib/errors'

export type CerinModelTier = 'auto' | 'fast' | 'pro' | 'coder'

export type CerinModelEntry = {
  id: string
  object: 'model'
  owned_by: 'cerin'
  displayName: string
  tier: CerinModelTier
  upstream: string
}

const VALID_UPSTREAM_MODEL = /^[a-z0-9._-]+\/[a-z0-9._:-]+$/i

export function cerinModelCatalog(): CerinModelEntry[] {
  const { models } = config.modelRouter

  return [
    {
      id: 'cerin/auto',
      object: 'model',
      owned_by: 'cerin',
      displayName: 'Cerin Auto',
      tier: 'auto',
      upstream: models.auto,
    },
    {
      id: 'cerin/fast',
      object: 'model',
      owned_by: 'cerin',
      displayName: 'Cerin Fast',
      tier: 'fast',
      upstream: models.fast,
    },
    {
      id: 'cerin/pro',
      object: 'model',
      owned_by: 'cerin',
      displayName: 'Cerin Pro',
      tier: 'pro',
      upstream: models.pro,
    },
    {
      id: 'cerin/coder',
      object: 'model',
      owned_by: 'cerin',
      displayName: 'Cerin Coder',
      tier: 'coder',
      upstream: models.coder,
    },
  ]
}

/** Public OpenAI-compatible model listing: never exposes upstream routing provider names. */
export function listPublicCerinModels() {
  return cerinModelCatalog().map(({ id, object, owned_by, displayName, tier }) => ({
    id,
    object,
    owned_by,
    display_name: displayName,
    tier,
  }))
}

/** Resolves a client-facing model id (`cerin/auto`, `cerin/fast`, ...) to an upstream model slug. */
export function resolveUpstreamModel(requested: unknown): {
  publicId: string
  upstreamModel: string
} {
  if (typeof requested !== 'string' || !requested.trim()) {
    throw new AppError(400, 'invalid_model', 'A valid Cerin model id is required')
  }
  const normalized = requested.trim()
  const entry = cerinModelCatalog().find(
    (item) => item.id === normalized || item.tier === normalized,
  )

  if (entry) return { publicId: entry.id, upstreamModel: entry.upstream }

  const bare = normalized.startsWith('cerin/') ? normalized.slice('cerin/'.length) : normalized

  if (VALID_UPSTREAM_MODEL.test(bare) && !bare.toLowerCase().startsWith('openrouter/')) {
    return { publicId: normalized, upstreamModel: bare }
  }

  throw new AppError(400, 'invalid_model', `Unsupported model: ${normalized}`)
}

function extractScrubbedDetail(rawBody: string): string {
  let detail = ''

  try {
    const parsed = JSON.parse(rawBody) as {
      error?: string | { message?: unknown } | null
      message?: unknown
    }
    const candidate =
      typeof parsed.error === 'object' && parsed.error !== null
        ? parsed.error.message
        : (parsed.message ?? parsed.error)

    if (typeof candidate === 'string') detail = candidate
  } catch {
    detail = rawBody
  }

  const scrubbed = detail
    .replace(/https?:\/\/[^\s"'<>]*openrouter[^\s"'<>]*/giu, 'Cerin Models')
    .replace(/\bopenrouter(?:\.ai)?\b/giu, 'Cerin Models')
    .replace(/\bsk-or-[a-z0-9_-]+\b/giu, '[redacted]')
    .replace(/\s+/gu, ' ')
    .trim()
    .slice(0, 320)

  return scrubbed
}

/**
 * Translates upstream provider errors into clean Cerin-branded AppErrors so neither
 * upstream vendor names nor upstream API keys ever leak to clients, while preserving
 * actionable 400/422 validation messages so Bots can self-correct.
 */
export function sanitizeRouterError(status: number, rawBody: string): AppError {
  const lower = rawBody.toLowerCase()

  if (
    status === 402 ||
    lower.includes('insufficient credits') ||
    lower.includes('credit limit') ||
    lower.includes('spending limit') ||
    lower.includes('key limit exceeded')
  ) {
    return new AppError(
      402,
      'cerin_credits_exhausted',
      'Your team is out of Cerin Credits. Add credits in Billing to continue.',
    )
  }
  if (status === 429) {
    return new AppError(
      429,
      'model_router_rate_limited',
      'Cerin Models is momentarily busy. Retry in a few seconds.',
    )
  }
  if (status === 400 || status === 404 || status === 422) {
    const detail = extractScrubbedDetail(rawBody)

    return new AppError(
      400,
      'model_router_bad_request',
      detail
        ? `Cerin Models rejected the request: ${detail}`
        : 'Cerin Models rejected the request parameters or selected model.',
    )
  }

  return new AppError(
    502,
    'model_router_unavailable',
    'Cerin Models is temporarily unavailable. Retry shortly.',
  )
}
