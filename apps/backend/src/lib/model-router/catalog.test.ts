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

  test('resolveUpstreamModel maps cerin/* aliases, multimodal fast switching, and pass-through slugs while blocking openrouter/*', () => {
    expect(resolveUpstreamModel('cerin/auto')).toEqual({
      publicId: 'cerin/auto',
      upstreamModel: 'openai/gpt-6.2-sol',
      tier: 'auto',
      routedTier: 'coder',
    })
    expect(resolveUpstreamModel('auto')).toEqual({
      publicId: 'cerin/auto',
      upstreamModel: 'openai/gpt-6.2-sol',
      tier: 'auto',
      routedTier: 'coder',
    })
    expect(resolveUpstreamModel('coder')).toEqual({
      publicId: 'cerin/coder',
      upstreamModel: 'google/gemini-4-hydrogen',
      tier: 'coder',
      routedTier: 'coder',
    })
    expect(resolveUpstreamModel('pro')).toEqual({
      publicId: 'cerin/pro',
      upstreamModel: 'google/gemini-4-neon',
      tier: 'pro',
      routedTier: 'pro',
    })
    expect(resolveUpstreamModel('cerin/fast')).toEqual({
      publicId: 'cerin/fast',
      upstreamModel: 'deepseek/deepseek-v4.1-flash-1017',
      tier: 'fast',
      routedTier: 'fast',
    })
    expect(
      resolveUpstreamModel('cerin/fast', {
        messages: [
          {
            role: 'user',
            content: [
              { type: 'text', text: 'Describe this screenshot' },
              { type: 'image_url', image_url: { url: 'data:image/png;base64,abc' } },
            ],
          },
        ],
      }),
    ).toEqual({
      publicId: 'cerin/fast',
      upstreamModel: 'meta/muse-ember',
      tier: 'fast',
      routedTier: 'fast-multimodal',
    })
    expect(
      resolveUpstreamModel('cerin/fast', {
        input: [
          {
            type: 'function_call_output',
            call_id: 'c1',
            output: [{ type: 'input_image', image_url: 'data:image/png;base64,abc' }],
          },
        ],
      }).upstreamModel,
    ).toBe('meta/muse-ember')
    expect(
      resolveUpstreamModel('cerin/fast', {
        input: [
          {
            type: 'computer_call_output',
            call_id: 'c2',
            output: { type: 'computer_screenshot', image_url: 'data:image/png;base64,xyz' },
          },
        ],
      }).upstreamModel,
    ).toBe('meta/muse-ember')
    expect(resolveUpstreamModel('cerin/anthropic/claude-sonnet-5.5')).toEqual({
      publicId: 'cerin/anthropic/claude-sonnet-5.5',
      upstreamModel: 'anthropic/claude-sonnet-5.5',
      routedTier: 'custom',
    })
    expect(resolveUpstreamModel('openai/gpt-6.2-sol')).toEqual({
      publicId: 'openai/gpt-6.2-sol',
      upstreamModel: 'openai/gpt-6.2-sol',
      routedTier: 'custom',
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
