import { config } from '@/config'
import { logEvent } from '@/lib/observability'

import { extractMentionedBotIds, isBroadcastMention } from './channel-mention-parse'
import {
  buildGroupDecisionPayload,
  extractBotRoleSummary,
  parseDecisionPicks,
} from './channel-routing-scoring'
import { agentConversations, agentMessages } from './db/shared'
import { parseMessageMetadata } from './message-metadata'

import type { ChannelRouteAgent } from './channel-mention-parse'
import type { ChannelDecisionResponse } from './channel-routing-scoring'
import type { AgentConversation } from './db/shared'
import type { MessageMetadata } from './message-metadata'

export { extractBotRoleSummary, extractMentionedBotIds, isBroadcastMention, parseDecisionPicks }
export type { ChannelRouteAgent }

export type ChannelRouteResult = {
  recipientIds: string[]
  source:
    | 'broadcast'
    | 'mention'
    | 'mentions_only'
    | 'mode_all'
    | 'single'
    | 'decision'
    | 'reply_fallback'
    | 'lead_fallback'
    | 'all_fallback'
    | 'none'
}

export type ChannelRouteDeps = {
  fetchFn?: typeof fetch
  apiKey?: () => string | undefined
  upstreamBase?: () => string
  now?: () => number
  replyTo?: NonNullable<MessageMetadata['replyTo']>
}

const MAX_CONTEXT_MSGS = 6
const MAX_SCORED_CANDIDATES = 24

async function loadChannelAgents(
  channel: AgentConversation & { teamId: string },
  authorSessionId: string | undefined,
): Promise<{ active: ChannelRouteAgent[]; all: ChannelRouteAgent[] }> {
  const ids = (channel.agentSessionIds ?? []).filter((id) => id !== authorSessionId)

  if (ids.length === 0) return { active: [], all: [] }
  const docs = await agentConversations()
    .find({ sessionId: { $in: ids }, teamId: channel.teamId })
    .project<
      Pick<AgentConversation, 'sessionId' | 'title' | 'instructions' | 'kind' | 'archivedAt'>
    >({ _id: 0, sessionId: 1, title: 1, instructions: 1, kind: 1, archivedAt: 1 })
    .toArray()
  const byId = new Map(docs.map((doc) => [doc.sessionId, doc]))
  const all: ChannelRouteAgent[] = []
  const active: ChannelRouteAgent[] = []

  for (const id of ids) {
    const doc = byId.get(id)

    if (!doc || doc.kind === 'channel') continue
    const instructions = extractBotRoleSummary(doc.instructions)
    const entry: ChannelRouteAgent = {
      sessionId: id,
      title: doc.title.trim() || id,
      ...(instructions ? { instructions } : {}),
    }

    all.push(entry)
    if (!doc.archivedAt) active.push(entry)
  }

  return { active, all }
}

async function resolveReplyToBotId(
  channel: AgentConversation,
  replyTo: MessageMetadata['replyTo'] | undefined,
  candidates: readonly ChannelRouteAgent[],
): Promise<string | undefined> {
  if (!replyTo?.id) return undefined
  const original = await agentMessages().findOne(
    { sessionId: channel.sessionId, userId: channel.userId, messageId: replyTo.id },
    { projection: { _id: 0, metadata: 1 } },
  )
  const meta = parseMessageMetadata(original?.metadata)

  if (meta?.sender.type !== 'agent') return undefined
  const botId = meta.sourceSessionId ?? meta.sender.id

  return candidates.some((agent) => agent.sessionId === botId) ? botId : undefined
}

async function recentChannelSnippet(channel: AgentConversation): Promise<string[]> {
  const rows = await agentMessages()
    .find({ sessionId: channel.sessionId, userId: channel.userId })
    .sort({ index: -1 })
    .limit(MAX_CONTEXT_MSGS)
    .toArray()

  return rows.toReversed().flatMap((row) => {
    const sender = row.metadata?.sender.displayName ?? row.metadata?.sender.type ?? 'Member'
    const text = row.parts
      .flatMap((part) => {
        const p = part as { type?: unknown; text?: unknown }

        return p.type === 'text' && typeof p.text === 'string' ? [p.text] : []
      })
      .join(' ')
      .trim()

    return text ? [`${sender}: ${text.slice(0, 280)}`] : []
  })
}

async function classifyGroupRecipients(
  channel: AgentConversation & { teamId: string },
  text: string,
  candidates: readonly ChannelRouteAgent[],
  replyToBotId: string | undefined,
  overrides: ChannelRouteDeps,
): Promise<string[] | null> {
  if (config.nodeEnv === 'test' && !overrides.fetchFn) return null
  const routerCfg = config.modelRouter.decisionRouter
  const apiKey = (overrides.apiKey ?? (() => config.modelRouter.extractorApiKey))()

  if (!routerCfg.enabled || !apiKey || candidates.length > MAX_SCORED_CANDIDATES) return null

  const rawBase = (overrides.upstreamBase ?? (() => config.modelRouter.upstreamUrl))()
  const base = rawBase.endsWith('/') ? rawBase.slice(0, -1) : rawBase
  const fetchFn = overrides.fetchFn ?? fetch
  const nowFn = overrides.now ?? Date.now
  const startedAt = nowFn()
  const payload = buildGroupDecisionPayload(
    routerCfg.model,
    channel.title,
    candidates,
    await recentChannelSnippet(channel),
    text,
    overrides.replyTo,
  )

  try {
    const res = await fetchFn(`${base}/alpha/decisions`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${apiKey}`,
        'content-type': 'application/json',
        'http-referer': 'https://cerin.ai',
        'x-title': 'Cerin Group Router',
      },
      redirect: 'error',
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(routerCfg.timeoutMs),
    })

    if (!res.ok) throw new Error(`decision HTTP ${String(res.status)}`)
    const result = parseDecisionPicks((await res.json()) as ChannelDecisionResponse, candidates, {
      replyToBotId,
      leadAgentSessionId: channel.leadAgentSessionId,
    })

    if (!result) throw new Error('unparseable group route')
    logEvent('info', 'agent.channel.route_decision', {
      channel_id: channel.sessionId,
      team_id: channel.teamId,
      candidates: candidates.length,
      picked: result.picked,
      needs_reply: Number(result.needsReply.toFixed(3)),
      scores: result.scores,
      latency_ms: Math.max(0, nowFn() - startedAt),
    })

    return result.picked
  } catch (err) {
    logEvent('warn', 'agent.channel.route_fallback', {
      channel_id: channel.sessionId,
      team_id: channel.teamId,
      reason: err instanceof Error ? err.message : 'unknown',
    })

    return null
  }
}

function resolveFallback(
  channel: AgentConversation,
  candidates: readonly ChannelRouteAgent[],
  replyToBotId: string | undefined,
): ChannelRouteResult {
  if (replyToBotId) return { recipientIds: [replyToBotId], source: 'reply_fallback' }
  if (
    channel.leadAgentSessionId &&
    candidates.some((agent) => agent.sessionId === channel.leadAgentSessionId)
  ) {
    return { recipientIds: [channel.leadAgentSessionId], source: 'lead_fallback' }
  }

  return { recipientIds: candidates.map((agent) => agent.sessionId), source: 'all_fallback' }
}

/**
 * Decides which bots in a channel should wake for a new post:
 * `@all` -> all; explicit `@mention` -> ONLY mentioned; unmentioned bot post -> none;
 * `routingMode: 'mentions'` -> none; `routingMode: 'all'` -> all; single-bot channel -> that bot;
 * otherwise per-bot `d1.3-ultra` `noul` scoring across 0..N bots.
 */
export async function resolveChannelWakeRecipients(
  channel: AgentConversation & { teamId: string },
  text: string,
  authorSessionId: string | undefined,
  explicitMentionIds: readonly string[] = [],
  overrides: ChannelRouteDeps = {},
): Promise<ChannelRouteResult> {
  const { active: candidates, all } = await loadChannelAgents(channel, authorSessionId)

  if (candidates.length === 0) return { recipientIds: [], source: 'none' }
  if (isBroadcastMention(text))
    return { recipientIds: candidates.map((agent) => agent.sessionId), source: 'broadcast' }

  // Resolve explicit mentions against all channel bots (including archived) so targeting an
  // archived bot never falls through to wake an unrelated active bot.
  const mentionedAll = extractMentionedBotIds(text, all, explicitMentionIds)

  if (mentionedAll.length > 0) {
    const activeIds = new Set(candidates.map((agent) => agent.sessionId))

    return {
      recipientIds: mentionedAll.filter((id) => activeIds.has(id)),
      source: 'mention',
    }
  }
  if (authorSessionId !== undefined) return { recipientIds: [], source: 'none' }

  const only = candidates[0]

  if (candidates.length === 1 && only) return { recipientIds: [only.sessionId], source: 'single' }

  const mode = channel.routingMode ?? 'smart'

  if (mode === 'mentions') return { recipientIds: [], source: 'mentions_only' }
  if (mode === 'all')
    return { recipientIds: candidates.map((agent) => agent.sessionId), source: 'mode_all' }

  const replyToBotId = await resolveReplyToBotId(channel, overrides.replyTo, candidates)
  const decided = await classifyGroupRecipients(channel, text, candidates, replyToBotId, overrides)

  if (decided !== null) return { recipientIds: decided, source: 'decision' }

  return resolveFallback(channel, candidates, replyToBotId)
}
