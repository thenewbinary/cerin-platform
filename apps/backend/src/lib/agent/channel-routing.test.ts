import { beforeEach, describe, expect, test } from 'bun:test'

import { useDb } from '@/lib/test/doubles/db'
import { portabilityDb } from '@/lib/test/runtime-portability-db'

import {
  extractBotRoleSummary,
  extractMentionedBotIds,
  isBroadcastMention,
  resolveChannelWakeRecipients,
} from './channel-routing'
import { agentConversations, agentMessages } from './db/shared'

import type { AgentConversation } from './db/shared'
import type * as dbActual from '@/lib/db'

let memory = portabilityDb()

useDb({ db: () => memory })

function stubDecisionFetch(response: Record<string, unknown>, status = 200) {
  let calls = 0
  let lastBody: Record<string, unknown> | null = null
  const fetchFn = (async (_input: unknown, init?: RequestInit) => {
    calls += 1
    if (typeof init?.body === 'string') lastBody = JSON.parse(init.body) as Record<string, unknown>

    return new Response(JSON.stringify(response), {
      status,
      headers: { 'content-type': 'application/json' },
    })
  }) as unknown as typeof fetch

  return { fetchFn, getCalls: () => calls, getLastBody: () => lastBody }
}

async function seedAgent(sessionId: string, title: string, instructions?: string) {
  await agentConversations().insertOne({
    sessionId,
    userId: 'owner-1',
    teamId: 'team-1',
    title,
    firstMessage: '',
    messageCount: 0,
    createdAt: new Date(),
    lastActiveAt: new Date(),
    ...(instructions ? { instructions } : {}),
  })
}

const baseChannel = (
  extra: Partial<AgentConversation> = {},
): AgentConversation & { teamId: string } => ({
  sessionId: 'chan-locals',
  userId: 'owner-1',
  teamId: 'team-1',
  title: 'Locals',
  kind: 'channel',
  agentSessionIds: ['bot-ops', 'bot-growth', 'bot-backend', 'bot-ea'],
  firstMessage: '',
  messageCount: 0,
  createdAt: new Date(),
  lastActiveAt: new Date(),
  ...extra,
})

describe('group chat bot routing & @mention targeting', () => {
  beforeEach(async () => {
    memory = portabilityDb()
    await seedAgent('bot-ops', 'Ops', 'Infrastructure, deployments, live database checks')
    await seedAgent('bot-growth', 'Growth', 'Marketing, social media, user acquisition')
    await seedAgent('bot-backend', 'Backend', 'API routes, SQL, server performance')
    await seedAgent('bot-ea', 'Executive Assistant · EA', 'Calendar, scheduling, reminders')
  })

  test('extracts explicit mentions from Cerin agent URLs, @BotName, and short aliases without false positives', () => {
    const candidates = [
      { sessionId: 'bot-ops', title: 'Ops' },
      { sessionId: 'bot-growth', title: 'Growth' },
      { sessionId: 'bot-ea', title: 'Executive Assistant · EA' },
    ]

    expect(
      extractMentionedBotIds(
        'https://platform.cerin.ai/teams/t1/agent/bot-ops how is locals doing?',
        candidates,
      ),
    ).toEqual(['bot-ops'])

    expect(extractMentionedBotIds('Hey @EA can you book Friday?', candidates)).toEqual(['bot-ea'])
    expect(extractMentionedBotIds('email foo@ops.com about growth', candidates)).toEqual([])
    expect(extractMentionedBotIds('**@Ops** check prod', candidates)).toEqual(['bot-ops'])
    expect(extractMentionedBotIds('@Ops：deploy now', candidates)).toEqual(['bot-ops'])
    expect(isBroadcastMention('@all quick check-in')).toBe(true)
    expect(isBroadcastMention('**@all** quick check-in')).toBe(true)
    expect(isBroadcastMention('email team@all.io')).toBe(false)
  })

  test('resolves longest exact bot name without matching prefixes or hyphenated siblings', () => {
    const candidates = [
      { sessionId: 'sales', title: 'Sales' },
      { sessionId: 'sales-ops', title: 'Sales-Ops' },
      { sessionId: 'alice', title: 'Alice' },
      { sessionId: 'alice-cooper', title: 'Alice Cooper' },
    ]

    expect(extractMentionedBotIds('@Sales check the pipeline', candidates)).toEqual(['sales'])
    expect(extractMentionedBotIds('@Sales-Ops sync CRM', candidates)).toEqual(['sales-ops'])
    expect(extractMentionedBotIds('@Alice Cooper draft the memo', candidates)).toEqual([
      'alice-cooper',
    ])
    expect(extractMentionedBotIds('@Alice check notes', candidates)).toEqual(['alice'])
  })

  test('extractBotRoleSummary skips room silence boilerplate and surfaces real ownership', () => {
    const instructions = [
      'Shared-room rule: only answer when tagged.',
      'Room silence rule: if you have nothing to send, end the turn with zero text.',
      'Silence enforcement: never explain that you stayed silent.',
      'Roadmap owner rule: you own the product roadmap for MedContracts and Cerin.',
    ].join('\n\n')

    const summary = extractBotRoleSummary(instructions)

    expect(summary).toContain('Roadmap owner rule')
    expect(summary).not.toContain('Room silence rule')
    expect(summary).not.toContain('Silence enforcement')
  })

  test('explicitly mentioning an archived bot does not fall through to wake another bot', async () => {
    await agentConversations().updateOne(
      { sessionId: 'bot-ops' },
      { $set: { archivedAt: new Date() } },
    )
    const stub = stubDecisionFetch({
      answers: { needs_reply: { noul: 0.9 }, wake_0: { noul: 0.9 } },
    })
    const result = await resolveChannelWakeRecipients(
      baseChannel({ agentSessionIds: ['bot-ops', 'bot-backend'] }),
      '@Ops can you deploy?',
      undefined,
      [],
      { fetchFn: stub.fetchFn, apiKey: () => 'sk-test' },
    )

    expect(result).toEqual({ recipientIds: [], source: 'mention' })
    expect(stub.getCalls()).toBe(0)
  })

  test('wakes ONLY explicitly mentioned bot(s) on a human post and skips classifier', async () => {
    const stub = stubDecisionFetch({
      answers: {
        needs_reply: { noul: 0.95 },
        wake_0: { noul: 0.1 },
        wake_1: { noul: 0.9 },
        wake_2: { noul: 0.1 },
        wake_3: { noul: 0.1 },
      },
    })
    const result = await resolveChannelWakeRecipients(
      baseChannel(),
      'https://platform.cerin.ai/teams/team-1/agent/bot-ops how is locals doing?',
      undefined,
      [],
      { fetchFn: stub.fetchFn, apiKey: () => 'sk-test' },
    )

    expect(result).toEqual({ recipientIds: ['bot-ops'], source: 'mention' })
    expect(stub.getCalls()).toBe(0)
  })

  test('wakes nobody on an unmentioned bot reply, preventing bot-to-bot wake storms', async () => {
    const stub = stubDecisionFetch({
      answers: {
        needs_reply: { noul: 0.9 },
        wake_0: { noul: 0.9 },
        wake_1: { noul: 0.9 },
        wake_2: { noul: 0.9 },
      },
    })
    const result = await resolveChannelWakeRecipients(
      baseChannel(),
      'Live SQL check clean: no overdue runs.',
      'bot-ops',
      [],
      { fetchFn: stub.fetchFn, apiKey: () => 'sk-test' },
    )

    expect(result).toEqual({ recipientIds: [], source: 'none' })
    expect(stub.getCalls()).toBe(0)
  })

  test('scores 0..N bots independently via per-bot noul questions (0, 1, 3, and all)', async () => {
    // 0 bots: pure acknowledgement ("Thanks!")
    const noneStub = stubDecisionFetch({
      answers: {
        needs_reply: { noul: 0.03 },
        wake_0: { noul: 0.38 },
        wake_1: { noul: 0.05 },
        wake_2: { noul: 0.06 },
        wake_3: { noul: 0.12 },
      },
    })

    expect(
      await resolveChannelWakeRecipients(baseChannel(), 'Thanks!', undefined, [], {
        fetchFn: noneStub.fetchFn,
        apiKey: () => 'sk-test',
      }),
    ).toEqual({ recipientIds: [], source: 'decision' })

    // 1 bot: targeted specialist
    const oneStub = stubDecisionFetch({
      answers: {
        needs_reply: { noul: 0.97 },
        wake_0: { noul: 0.02 },
        wake_1: { noul: 0.01 },
        wake_2: { noul: 0.96 },
        wake_3: { noul: 0.01 },
      },
    })

    expect(
      await resolveChannelWakeRecipients(
        baseChannel(),
        'Why is the /billing webhook returning 500?',
        undefined,
        [],
        { fetchFn: oneStub.fetchFn, apiKey: () => 'sk-test' },
      ),
    ).toEqual({ recipientIds: ['bot-backend'], source: 'decision' })

    // 3 bots: multi-specialist request without @mentions
    const threeStub = stubDecisionFetch({
      answers: {
        needs_reply: { noul: 0.98 },
        wake_0: { noul: 0.92 },
        wake_1: { noul: 0.94 },
        wake_2: { noul: 0.89 },
        wake_3: { noul: 0.08 },
      },
    })

    expect(
      await resolveChannelWakeRecipients(
        baseChannel(),
        'Ops, Growth, and Backend — launch blockers?',
        undefined,
        [],
        { fetchFn: threeStub.fetchFn, apiKey: () => 'sk-test' },
      ),
    ).toEqual({ recipientIds: ['bot-ops', 'bot-growth', 'bot-backend'], source: 'decision' })

    // All 4 bots: natural-language broadcast ("Need a response from everyone")
    const allStub = stubDecisionFetch({
      answers: {
        needs_reply: { noul: 0.95 },
        wake_0: { noul: 0.97 },
        wake_1: { noul: 0.96 },
        wake_2: { noul: 0.98 },
        wake_3: { noul: 0.97 },
      },
    })

    expect(
      await resolveChannelWakeRecipients(
        baseChannel(),
        'Need a response from everyone',
        undefined,
        [],
        { fetchFn: allStub.fetchFn, apiKey: () => 'sk-test' },
      ),
    ).toEqual({
      recipientIds: ['bot-ops', 'bot-growth', 'bot-backend', 'bot-ea'],
      source: 'decision',
    })
  })

  test('respects channel routingMode (all and mentions) while preserving @all and @mentions', async () => {
    const stub = stubDecisionFetch({ error: 'should not be called' }, 500)

    expect(
      await resolveChannelWakeRecipients(
        baseChannel({ routingMode: 'all' }),
        'Quick check-in',
        undefined,
        [],
        { fetchFn: stub.fetchFn, apiKey: () => 'sk-test' },
      ),
    ).toEqual({
      recipientIds: ['bot-ops', 'bot-growth', 'bot-backend', 'bot-ea'],
      source: 'mode_all',
    })

    expect(
      await resolveChannelWakeRecipients(
        baseChannel({ routingMode: 'mentions' }),
        'Anyone around?',
        undefined,
        [],
        { fetchFn: stub.fetchFn, apiKey: () => 'sk-test' },
      ),
    ).toEqual({ recipientIds: [], source: 'mentions_only' })

    expect(
      await resolveChannelWakeRecipients(
        baseChannel({ routingMode: 'mentions' }),
        '@Ops check prod',
        undefined,
        [],
        { fetchFn: stub.fetchFn, apiKey: () => 'sk-test' },
      ),
    ).toEqual({ recipientIds: ['bot-ops'], source: 'mention' })

    // A 1-bot channel is never stranded in mentions-only mode if other bots are removed.
    expect(
      await resolveChannelWakeRecipients(
        baseChannel({ agentSessionIds: ['bot-ops'], routingMode: 'mentions' }),
        'Still there?',
        undefined,
        [],
        { fetchFn: stub.fetchFn, apiKey: () => 'sk-test' },
      ),
    ).toEqual({ recipientIds: ['bot-ops'], source: 'single' })
    expect(stub.getCalls()).toBe(0)
  })

  test('passes replyTo context to classifier and falls back to replied-to bot, then lead bot, on API failure', async () => {
    await agentMessages().insertOne({
      sessionId: 'chan-locals',
      userId: 'owner-1',
      messageId: 'msg-backend-1',
      index: 0,
      role: 'user',
      parts: [{ type: 'text', text: 'API migration is ready.' }],
      metadata: {
        version: 1,
        source: 'agent.thread',
        sourceSessionId: 'bot-backend',
        sentAt: new Date().toISOString(),
        sender: { type: 'agent', id: 'bot-backend', displayName: 'Backend' },
      },
      createdAt: new Date(),
      updatedAt: new Date(),
    })

    const failing = stubDecisionFetch({ error: 'down' }, 503)
    const replyFallback = await resolveChannelWakeRecipients(
      baseChannel({ leadAgentSessionId: 'bot-ops' }),
      'Go ahead and run it',
      undefined,
      [],
      {
        fetchFn: failing.fetchFn,
        apiKey: () => 'sk-test',
        replyTo: { id: 'msg-backend-1', authorName: 'Backend', text: 'API migration is ready.' },
      },
    )

    expect(replyFallback).toEqual({ recipientIds: ['bot-backend'], source: 'reply_fallback' })
    expect(String(failing.getLastBody()?.state)).toContain('Replying directly to Backend')

    const leadFallback = await resolveChannelWakeRecipients(
      baseChannel({ leadAgentSessionId: 'bot-ops' }),
      'Anyone around?',
      undefined,
      [],
      { fetchFn: failing.fetchFn, apiKey: () => 'sk-test' },
    )

    expect(leadFallback).toEqual({ recipientIds: ['bot-ops'], source: 'lead_fallback' })

    const broadcast = await resolveChannelWakeRecipients(
      baseChannel(),
      '@all standup time',
      undefined,
      [],
      { fetchFn: failing.fetchFn, apiKey: () => 'sk-test' },
    )

    expect(broadcast).toEqual({
      recipientIds: ['bot-ops', 'bot-growth', 'bot-backend', 'bot-ea'],
      source: 'broadcast',
    })
  })

  test('rejects out-of-range probabilities or missing needs_reply and falls back cleanly', async () => {
    const missingNeedsReply = stubDecisionFetch({
      answers: {
        wake_0: { noul: 0.9 },
        wake_1: { noul: 0.1 },
        wake_2: { noul: 0.1 },
        wake_3: { noul: 0.1 },
      },
    })
    const res1 = await resolveChannelWakeRecipients(
      baseChannel({ leadAgentSessionId: 'bot-ops' }),
      'Status?',
      undefined,
      [],
      { fetchFn: missingNeedsReply.fetchFn, apiKey: () => 'sk-test' },
    )

    expect(res1).toEqual({ recipientIds: ['bot-ops'], source: 'lead_fallback' })

    const outOfBounds = stubDecisionFetch({
      answers: {
        needs_reply: { noul: 0.9 },
        wake_0: { noul: 1.5 },
        wake_1: { noul: 0.1 },
        wake_2: { noul: 0.1 },
        wake_3: { noul: 0.1 },
      },
    })
    const res2 = await resolveChannelWakeRecipients(
      baseChannel({ leadAgentSessionId: 'bot-ea' }),
      'Status?',
      undefined,
      [],
      { fetchFn: outOfBounds.fetchFn, apiKey: () => 'sk-test' },
    )

    expect(res2).toEqual({ recipientIds: ['bot-ea'], source: 'lead_fallback' })
  })
})
