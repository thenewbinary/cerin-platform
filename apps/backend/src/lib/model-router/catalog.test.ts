import { describe, expect, test } from 'bun:test'

import { listPublicCerinModels, resolveUpstreamModel, sanitizeRouterError } from './catalog'

describe('model-router catalog', () => {
  test('listPublicCerinModels returns Cerin-branded tiers with zero upstream vendor leaks', () => {
    const models = listPublicCerinModels()

    expect(models.map((m) => m.id)).toEqual([
      'cerin/auto',
      'cerin/fast',
      'cerin/pro',
      'cerin/coder',
    ])
    for (const model of models) {
      expect(model.owned_by).toBe('cerin')
      expect(model.object).toBe('model')
      expect(JSON.stringify(model).toLowerCase()).not.toContain('openrouter')
    }
  })

  test('resolveUpstreamModel maps cerin/* aliases and pass-through slugs while blocking openrouter/*', () => {
    expect(resolveUpstreamModel('cerin/auto')).toEqual({
      publicId: 'cerin/auto',
      upstreamModel: 'anthropic/claude-sonnet-4.5',
    })
    expect(resolveUpstreamModel('auto')).toEqual({
      publicId: 'cerin/auto',
      upstreamModel: 'anthropic/claude-sonnet-4.5',
    })
    expect(resolveUpstreamModel('coder')).toEqual({
      publicId: 'cerin/coder',
      upstreamModel: 'openai/gpt-5.2-codex',
    })
    expect(resolveUpstreamModel('cerin/fast')).toEqual({
      publicId: 'cerin/fast',
      upstreamModel: 'deepseek/deepseek-v3.2',
    })
    expect(resolveUpstreamModel('cerin/anthropic/claude-sonnet-4.5')).toEqual({
      publicId: 'cerin/anthropic/claude-sonnet-4.5',
      upstreamModel: 'anthropic/claude-sonnet-4.5',
    })
    expect(resolveUpstreamModel('openai/gpt-5.2')).toEqual({
      publicId: 'openai/gpt-5.2',
      upstreamModel: 'openai/gpt-5.2',
    })

    expect(() => resolveUpstreamModel('openrouter/auto')).toThrow(/Unsupported model/u)
    expect(() => resolveUpstreamModel('cerin/openrouter/auto')).toThrow(/Unsupported model/u)
    expect(() => resolveUpstreamModel('')).toThrow(/valid Cerin model id/u)
    expect(() => resolveUpstreamModel(null)).toThrow(/valid Cerin model id/u)
    expect(() => resolveUpstreamModel('not a model id')).toThrow(/Unsupported model/u)
  })

  test('sanitizeRouterError scrubs OpenRouter strings and maps credit/rate/bad-request codes', () => {
    const creditErr = sanitizeRouterError(
      402,
      '{"error":{"message":"OpenRouter key sk-or-v1-secret insufficient credits"}}',
    )

    expect(creditErr.status).toBe(402)
    expect(creditErr.code).toBe('cerin_credits_exhausted')
    expect(creditErr.message.toLowerCase()).not.toContain('openrouter')
    expect(creditErr.message).not.toContain('sk-or-v1')

    const limitErr = sanitizeRouterError(403, 'OpenRouter key limit exceeded')

    expect(limitErr.status).toBe(402)
    expect(limitErr.code).toBe('cerin_credits_exhausted')

    const rateErr = sanitizeRouterError(429, 'OpenRouter rate limit hit')

    expect(rateErr.status).toBe(429)
    expect(rateErr.code).toBe('model_router_rate_limited')
    expect(rateErr.message.toLowerCase()).not.toContain('openrouter')

    const badReq = sanitizeRouterError(400, 'OpenRouter invalid parameter temperature')

    expect(badReq.status).toBe(400)
    expect(badReq.code).toBe('model_router_bad_request')
    expect(badReq.message.toLowerCase()).not.toContain('openrouter')

    const serverErr = sanitizeRouterError(503, 'OpenRouter upstream down')

    expect(serverErr.status).toBe(502)
    expect(serverErr.code).toBe('model_router_unavailable')
    expect(serverErr.message.toLowerCase()).not.toContain('openrouter')
  })
})
