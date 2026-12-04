import { beforeEach, describe, expect, test } from 'bun:test'

import { clearDecisionRouterCache, routeAutoModel, selectTierFromDecision } from './decision-router'

function mockDecisionFetch(response: Record<string, unknown>, status = 200) {
  let calls = 0
  const seenBodies: Record<string, unknown>[] = []
  const fetchFn = (async (_input: unknown, init?: RequestInit) => {
    calls += 1
    if (typeof init?.body === 'string') {
      seenBodies.push(JSON.parse(init.body) as Record<string, unknown>)
    }

    return new Response(JSON.stringify(response), {
      status,
      headers: { 'content-type': 'application/json' },
    })
  }) as unknown as typeof fetch

  return { fetchFn, getCalls: () => calls, seenBodies }
}

describe('cerin/auto decision router (liquid/d1.3-ultra)', () => {
  beforeEach(() => {
    clearDecisionRouterCache()
  })

  test('routes text fast requests to deepseek-v4.1-flash-1017 and multimodal fast requests to meta/muse-ember', async () => {
    const mock = mockDecisionFetch({
      answers: {
        tier: {
          choice: 'fast',
          confidence: 0.96,
          probabilities: { fast: 0.97, coder: 0.02, pro: 0.01 },
        },
        needs_frontier: { noul: 0.02 },
      },
    })

    const textRes = await routeAutoModel(
      'team-1',
      { messages: [{ role: 'user', content: 'What is 2 + 2?' }] },
      'sk-test',
      { fetchFn: mock.fetchFn, upstreamBase: () => 'https://upstream.test/api' },
    )

    expect(textRes.upstreamModel).toBe('deepseek/deepseek-v4.1-flash-1017')
    expect(textRes.routedTier).toBe('fast')
    expect(textRes.source).toBe('decision')
    expect(mock.seenBodies[0]?.model).toBe('liquid/d1.3-ultra')

    const mmRes = await routeAutoModel(
      'team-1',
      {
        messages: [
          {
            role: 'user',
            content: [
              { type: 'text', text: 'What color is the button?' },
              { type: 'image_url', image_url: { url: 'data:image/png;base64,AAA' } },
            ],
          },
        ],
      },
      'sk-test',
      { fetchFn: mock.fetchFn, upstreamBase: () => 'https://upstream.test/api' },
    )

    expect(mmRes.upstreamModel).toBe('meta/muse-ember')
    expect(mmRes.routedTier).toBe('fast-multimodal')
    expect(mmRes.source).toBe('decision')
  })

  test('routes coder to gpt-6.2-sol and pro to gemini-4-neon', async () => {
    const coderMock = mockDecisionFetch({
      answers: {
        tier: {
          choice: 'coder',
          confidence: 0.88,
          probabilities: { fast: 0.03, coder: 0.89, pro: 0.08 },
        },
      },
    })
    const coderRes = await routeAutoModel(
      'team-1',
      {
        messages: [{ role: 'user', content: 'Fix this TypeScript parser bug and add unit tests.' }],
      },
      'sk-test',
      { fetchFn: coderMock.fetchFn, upstreamBase: () => 'https://upstream.test/api' },
    )

    expect(coderRes.upstreamModel).toBe('openai/gpt-6.2-sol')
    expect(coderRes.routedTier).toBe('coder')

    const proMock = mockDecisionFetch({
      answers: {
        tier: {
          choice: 'pro',
          confidence: 0.94,
          probabilities: { fast: 0.01, coder: 0.04, pro: 0.95 },
        },
      },
    })
    const proRes = await routeAutoModel(
      'team-1',
      { messages: [{ role: 'user', content: 'Design multi-region consensus invariants.' }] },
      'sk-test',
      { fetchFn: proMock.fetchFn, upstreamBase: () => 'https://upstream.test/api' },
    )

    expect(proRes.upstreamModel).toBe('google/gemini-4-neon')
    expect(proRes.routedTier).toBe('pro')
  })

  test('promotes low-confidence fast -> coder and high-pro-probability coder -> pro', () => {
    expect(
      selectTierFromDecision({
        answers: {
          tier: { choice: 'fast', probabilities: { fast: 0.58, coder: 0.37, pro: 0.05 } },
        },
      })?.tier,
    ).toBe('coder')

    expect(
      selectTierFromDecision({
        answers: {
          tier: { choice: 'coder', probabilities: { fast: 0.02, coder: 0.55, pro: 0.43 } },
        },
      })?.tier,
    ).toBe('pro')
  })

  test('stays sticky during clean tool-call loops with explicit conversationId, isolates distinct conversations, and auto-escalates on real tool errors only', async () => {
    const mock = mockDecisionFetch({
      answers: {
        tier: {
          choice: 'fast',
          confidence: 0.92,
          probabilities: { fast: 0.93, coder: 0.06, pro: 0.01 },
        },
        needs_frontier: { noul: 0.1 },
      },
    })

    const baseMsgs = [
      { role: 'system', content: 'You are a helpful Cerin bot.' },
      { role: 'user', content: 'Check the latest PR status.' },
    ]

    const first = await routeAutoModel('team-1', { messages: baseMsgs }, 'sk-test', {
      fetchFn: mock.fetchFn,
      upstreamBase: () => 'https://upstream.test/api',
      conversationId: 'conv-A',
    })

    expect(first.source).toBe('decision')
    expect(first.routedTier).toBe('fast')
    expect(mock.getCalls()).toBe(1)

    // Clean structured JSON with error:null and exit_code:0 must NOT falsely escalate
    const sticky = await routeAutoModel(
      'team-1',
      {
        messages: [
          ...baseMsgs,
          { role: 'assistant', content: 'Checking...' },
          { role: 'tool', content: '{"error":null,"exit_code":0,"status":"open"}' },
        ],
      },
      'sk-test',
      {
        fetchFn: mock.fetchFn,
        upstreamBase: () => 'https://upstream.test/api',
        conversationId: 'conv-A',
      },
    )

    expect(sticky.source).toBe('sticky')
    expect(sticky.routedTier).toBe('fast')
    expect(mock.getCalls()).toBe(1)

    // A separate conversation with the exact same opening text does NOT collide with conv-A
    const otherConv = await routeAutoModel(
      'team-1',
      {
        messages: [
          ...baseMsgs,
          { role: 'assistant', content: 'Checking...' },
          { role: 'tool', content: '{"ok":true}' },
        ],
      },
      'sk-test',
      {
        fetchFn: mock.fetchFn,
        upstreamBase: () => 'https://upstream.test/api',
        conversationId: 'conv-B',
      },
    )

    expect(otherConv.source).toBe('decision')
    expect(mock.getCalls()).toBe(2)

    // Anthropic tool_result with is_error: true DOES auto-escalate conv-A to coder
    const escalated = await routeAutoModel(
      'team-1',
      {
        messages: [
          ...baseMsgs,
          { role: 'assistant', content: [{ type: 'tool_use', id: 't1', name: 'bash', input: {} }] },
          {
            role: 'user',
            content: [{ type: 'tool_result', tool_use_id: 't1', is_error: true, content: 'boom' }],
          },
        ],
      },
      'sk-test',
      {
        fetchFn: mock.fetchFn,
        upstreamBase: () => 'https://upstream.test/api',
        conversationId: 'conv-A',
      },
    )

    expect(escalated.source).toBe('escalated')
    expect(escalated.routedTier).toBe('coder')
    expect(escalated.upstreamModel).toBe('openai/gpt-6.2-sol')
    expect(mock.getCalls()).toBe(2)
  })

  test('fails open to fallback model when decision API errors', async () => {
    const mock = mockDecisionFetch({ error: 'service unavailable' }, 503)
    const res = await routeAutoModel(
      'team-1',
      { messages: [{ role: 'user', content: 'Hello' }] },
      'sk-test',
      { fetchFn: mock.fetchFn, upstreamBase: () => 'https://upstream.test/api' },
    )

    expect(res.source).toBe('fallback')
    expect(res.upstreamModel).toBe('openai/gpt-6.2-sol')
  })
})
