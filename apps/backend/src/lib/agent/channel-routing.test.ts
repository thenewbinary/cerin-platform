import { beforeEach, describe, expect, test } from 'bun:test'

import { useDb } from '@/lib/test/doubles/db'
import { portabilityDb } from '@/lib/test/runtime-portability-db'

import {
  extractMentionedBotIds,
  isBroadcastMention,
  resolveChannelWakeRecipients,
} from './channel-routing'
import { agentConversations } from './db/shared'

import type * as dbActual from '@/lib/db'
import type { AgentConversation } from './db/shared'

let memory = portabilityDb()

useDb({ db: (() => memory) as unknown as typeof dbActual.db })

function stubDecisionFetch(response: Record<string, unknown>, status = 200) {
  let calls = 0
  const fetchFn = (async () => {
    calls += 1

    return new Response(JSON.stringify(response), {
      status,
      headers: { 'content-type': 'application/json' },
    })
  }) as unknown as typeof fetch

  return { fetchFn, getCalls: () => calls }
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

  test('explicitly mentioning an archived bot does not fall through to wake another bot', async () => {
    await agentConversations().updateOne(
      { sessionId: 'bot-ops' },
      { $set: { archivedAt: new Date() } },
    )
    const stub = stubDecisionFetch({ answers: { primary: { choice: 'bot-backend' } } })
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
    const stub = stubDecisionFetch({ answers: { primary: { choice: 'bot-growth' } } })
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
    const stub = stubDecisionFetch({ answers: { primary: { choice: 'bot-growth' } } })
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

  test('routes unmentioned human messages in multi-bot group chats via liquid/d1.3-ultra to 1–2 relevant bots', async () => {
    const oneBotStub = stubDecisionFetch({
      answers: {
        primary: { choice: 'bot-backend', confidence: 0.91 },
        secondary: { choice: 'bot-ops', confidence: 0.45 },
      },
    })
    const singlePick = await resolveChannelWakeRecipients(
      baseChannel(),
      'Why is the /billing webhook returning 500?',
      undefined,
      [],
      { fetchFn: oneBotStub.fetchFn, apiKey: () => 'sk-test' },
    )

    expect(singlePick).toEqual({ recipientIds: ['bot-backend'], source: 'decision' })
    expect(oneBotStub.getCalls()).toBe(1)

    const twoBotStub = stubDecisionFetch({
      answers: {
        primary: { choice: 'bot-backend', confidence: 0.9 },
        secondary: { choice: 'bot-ops', confidence: 0.85 },
      },
    })
    const dualPick = await resolveChannelWakeRecipients(
      baseChannel(),
      'Deploy the new API migration and verify the prod container.',
      undefined,
      [],
      { fetchFn: twoBotStub.fetchFn, apiKey: () => 'sk-test' },
    )

    expect(dualPick).toEqual({ recipientIds: ['bot-backend', 'bot-ops'], source: 'decision' })
  })

  test('falls back cleanly to lead bot on decision API failure, and @all wakes everyone', async () => {
    const failing = stubDecisionFetch({ error: 'down' }, 503)
    const fallback = await resolveChannelWakeRecipients(
      baseChannel({ leadAgentSessionId: 'bot-ops' }),
      'Anyone around?',
      undefined,
      [],
      { fetchFn: failing.fetchFn, apiKey: () => 'sk-test' },
    )

    expect(fallback).toEqual({ recipientIds: ['bot-ops'], source: 'lead_fallback' })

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
})
