import { config } from '@/config'
import { logEvent } from '@/lib/observability'

import { extractDecisionContext } from './decision-context'

import type { CerinRoutedTier } from './catalog'

export type RouterDecisionSource = 'decision' | 'sticky' | 'escalated' | 'fallback' | 'static'
export type DecisionTier = 'fast' | 'coder' | 'pro'

export type AutoRouteResult = {
  upstreamModel: string
  routedTier: CerinRoutedTier
  source: RouterDecisionSource
}

export type AutoRouteDeps = {
  fetchFn?: typeof fetch
  upstreamBase?: () => string
  now?: () => number
  /** Explicit validated conversation/session identity for tool-loop stickiness (omit to disable stickiness). */
  conversationId?: string
}

type StickyEntry = { tier: DecisionTier; expiresAt: number }

const MAX_STICKY_ENTRIES = 2_000
const STICKY_TTL_MS = 10 * 60_000
const FAST_MIN_PROBABILITY = 0.65
const PRO_PROB_PROMOTION_THRESHOLD = 0.4

const stickySessions = new Map<string, StickyEntry>()

export function clearDecisionRouterCache(): void {
  stickySessions.clear()
}

function putSticky(key: string, tier: DecisionTier, nowMs: number): void {
  if (stickySessions.size >= MAX_STICKY_ENTRIES) {
    const oldest = stickySessions.keys().next().value

    if (oldest !== undefined) stickySessions.delete(oldest)
  }
  stickySessions.set(key, { tier, expiresAt: nowMs + STICKY_TTL_MS })
}

function getSticky(key: string, nowMs: number): DecisionTier | null {
  const entry = stickySessions.get(key)

  if (!entry) return null
  if (entry.expiresAt <= nowMs) {
    stickySessions.delete(key)

    return null
  }

  return entry.tier
}

export function resolveTierModel(
  tier: DecisionTier,
  multimodal: boolean,
): { upstreamModel: string; routedTier: CerinRoutedTier } {
  const { models } = config.modelRouter

  if (tier === 'fast') {
    return multimodal
      ? { upstreamModel: models.fastMultimodal, routedTier: 'fast-multimodal' }
      : { upstreamModel: models.fast, routedTier: 'fast' }
  }
  if (tier === 'pro') return { upstreamModel: models.pro, routedTier: 'pro' }

  return { upstreamModel: models.autoCoder, routedTier: 'coder' }
}

type DecisionsApiResponse = {
  answers?: {
    tier?: {
      choice?: string
      confidence?: number
      probabilities?: Partial<Record<DecisionTier, number>>
    }
  }
}

/** Applies calibrated probability thresholds over `liquid/d1.3-ultra` to balance accuracy & cost. */
export function selectTierFromDecision(parsed: DecisionsApiResponse): {
  tier: DecisionTier
  confidence?: number
} | null {
  const tierAns = parsed.answers?.tier
  const rawChoice = tierAns?.choice

  if (rawChoice !== 'fast' && rawChoice !== 'coder' && rawChoice !== 'pro') return null
  const probs = tierAns?.probabilities
  const fastProb = typeof probs?.fast === 'number' ? probs.fast : 1
  const proProb = typeof probs?.pro === 'number' ? probs.pro : 0
  let tier: DecisionTier = rawChoice

  if (tier === 'fast' && fastProb < FAST_MIN_PROBABILITY) tier = 'coder'
  if (tier === 'coder' && proProb >= PRO_PROB_PROMOTION_THRESHOLD) tier = 'pro'

  return {
    tier,
    ...(typeof tierAns?.confidence === 'number' ? { confidence: tierAns.confidence } : {}),
  }
}

/**
 * Routes a `cerin/auto` request using Liquid AI `d1.3-ultra` (`/alpha/decisions`), with
 * tool-loop cache stickiness, automatic error escalation, multimodal `muse-ember` selection,
 * and fail-open fallback to `config.modelRouter.models.auto`.
 */
export async function routeAutoModel(
  teamId: string,
  payload: Record<string, unknown>,
  upstreamKey: string,
  overrides: AutoRouteDeps = {},
): Promise<AutoRouteResult> {
  const nowFn = overrides.now ?? Date.now
  const startedAt = nowFn()
  const routerCfg = config.modelRouter.decisionRouter
  const ctx = extractDecisionContext(teamId, payload, overrides.conversationId)

  if (!routerCfg.enabled) {
    return {
      upstreamModel: config.modelRouter.models.auto,
      routedTier: 'coder',
      source: 'static',
    }
  }

  if (ctx.sessionKey && ctx.isToolContinuation) {
    const sticky = getSticky(ctx.sessionKey, startedAt)

    if (sticky) {
      const nextTier: DecisionTier = ctx.hasToolError
        ? sticky === 'fast'
          ? 'coder'
          : 'pro'
        : sticky
      const source: RouterDecisionSource = nextTier !== sticky ? 'escalated' : 'sticky'

      putSticky(ctx.sessionKey, nextTier, startedAt)

      return { ...resolveTierModel(nextTier, ctx.multimodal), source }
    }
  }

  const fetchFn = overrides.fetchFn ?? fetch
  const rawBase = (overrides.upstreamBase ?? (() => config.modelRouter.upstreamUrl))()
  const base = rawBase.endsWith('/') ? rawBase.slice(0, -1) : rawBase

  try {
    const res = await fetchFn(`${base}/alpha/decisions`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${upstreamKey}`,
        'content-type': 'application/json',
        'http-referer': 'https://cerin.ai',
        'x-title': 'Cerin Router',
      },
      redirect: 'error',
      body: JSON.stringify({
        model: routerCfg.model,
        state: ctx.state,
        questions: {
          tier: {
            type: 'choice',
            instructions:
              'Select the cheapest model tier that will solve this request with frontier-grade accuracy on the first try.',
            criteria: {
              fast: 'Simple lookup, greeting, short reply, summary, formatting, status check, classification, straightforward image/chart/screenshot extraction, or trivial edit',
              coder:
                'Software engineering, debugging, multi-file code edits, SQL/API integration, tests, scripts, or tool-heavy workflows',
              pro: 'Hard architecture design, subtle concurrency or security analysis, multi-step mathematical proofs, high-stakes legal/financial reasoning, or deep strategic synthesis',
            },
          },
        },
      }),
      signal: AbortSignal.timeout(routerCfg.timeoutMs),
    })

    if (!res.ok) throw new Error(`decision HTTP ${String(res.status)}`)
    const decision = selectTierFromDecision((await res.json()) as DecisionsApiResponse)

    if (!decision) throw new Error('unparseable decision response')

    const latencyMs = Math.max(0, nowFn() - startedAt)

    if (ctx.sessionKey) putSticky(ctx.sessionKey, decision.tier, nowFn())
    const resolved = resolveTierModel(decision.tier, ctx.multimodal)

    logEvent('info', 'model_router.decision', {
      team_id: teamId,
      routed_tier: resolved.routedTier,
      multimodal: ctx.multimodal,
      latency_ms: latencyMs,
      confidence: decision.confidence,
    })

    return { ...resolved, source: 'decision' }
  } catch (err) {
    const latencyMs = Math.max(0, nowFn() - startedAt)

    logEvent('warn', 'model_router.decision_fallback', {
      team_id: teamId,
      latency_ms: latencyMs,
      reason: err instanceof Error ? err.message : 'unknown',
    })

    return {
      upstreamModel: config.modelRouter.models.auto,
      routedTier: 'coder',
      source: 'fallback',
    }
  }
}
