import { config } from '@/config'
import { logEvent } from '@/lib/observability'

import { extractMentionedBotIds, isBroadcastMention } from './channel-mention-parse'
import { agentConversations, agentMessages } from './db/shared'

import type { ChannelRouteAgent } from './channel-mention-parse'
import type { AgentConversation } from './db/shared'

export { extractMentionedBotIds, isBroadcastMention }
export type { ChannelRouteAgent }

export type ChannelRouteResult = {
  recipientIds: string[]
  source:
    'broadcast' | 'mention' | 'single' | 'decision' | 'lead_fallback' | 'all_fallback' | 'none'
}

export type ChannelRouteDeps = {
  fetchFn?: typeof fetch
  apiKey?: () => string | undefined
  upstreamBase?: () => string
  now?: () => number
}

const SECONDARY_MIN_CONFIDENCE = 0.72
const MAX_BOT_ROLE_CHARS = 160
const MAX_CONTEXT_MSGS = 4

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
    const instructions = doc.instructions?.trim().slice(0, MAX_BOT_ROLE_CHARS)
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

type ChannelDecisionResponse = {
  answers?: {
    primary?: { choice?: string; confidence?: number }
    secondary?: { choice?: string; confidence?: number }
  }
}

function parseDecisionPicks(
  parsed: ChannelDecisionResponse,
  candidates: readonly ChannelRouteAgent[],
): string[] | null {
  const valid = new Set(candidates.map((agent) => agent.sessionId))
  const primary = parsed.answers?.primary?.choice

  if (!primary || !valid.has(primary)) return null
  const picked = [primary]
  const secondary = parsed.answers?.secondary?.choice
  const secondaryConf = parsed.answers?.secondary?.confidence ?? 0

  if (
    secondary &&
    secondary !== 'none' &&
    secondary !== primary &&
    valid.has(secondary) &&
    secondaryConf >= SECONDARY_MIN_CONFIDENCE
  ) {
    picked.push(secondary)
  }

  return picked
}

async function classifyGroupRecipients(
  channel: AgentConversation & { teamId: string },
  text: string,
  candidates: readonly ChannelRouteAgent[],
  overrides: ChannelRouteDeps,
): Promise<string[] | null> {
  if (config.nodeEnv === 'test' && !overrides.fetchFn) return null
  const routerCfg = config.modelRouter.decisionRouter
  const apiKey = (overrides.apiKey ?? (() => config.modelRouter.extractorApiKey))()

  if (!routerCfg.enabled || !apiKey) return null

  const rawBase = (overrides.upstreamBase ?? (() => config.modelRouter.upstreamUrl))()
  const base = rawBase.endsWith('/') ? rawBase.slice(0, -1) : rawBase
  const fetchFn = overrides.fetchFn ?? fetch
  const nowFn = overrides.now ?? Date.now
  const startedAt = nowFn()
  const criteria = Object.fromEntries(
    candidates.map((a) => [
      a.sessionId,
      a.instructions ? `${a.title} — ${a.instructions}` : a.title,
    ]),
  )
  const recent = await recentChannelSnippet(channel)
  const state = [
    channel.title ? `Group chat: ${channel.title}` : 'Group chat',
    recent.length > 0 ? `Recent messages:\n${recent.join('\n')}` : '',
    `Latest message to route:\n${text.slice(0, 800)}`,
  ]
    .filter(Boolean)
    .join('\n\n')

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
      body: JSON.stringify({
        model: routerCfg.model,
        state,
        questions: {
          primary: {
            type: 'choice',
            instructions:
              'Pick the ONE bot in this group chat best suited to answer the latest message.',
            criteria,
          },
          secondary: {
            type: 'choice',
            instructions:
              'Pick a second bot ONLY if the message genuinely requires two distinct specialists; otherwise pick none.',
            criteria: { none: 'One bot is enough — do not wake a second bot', ...criteria },
          },
        },
      }),
      signal: AbortSignal.timeout(routerCfg.timeoutMs),
    })

    if (!res.ok) throw new Error(`decision HTTP ${String(res.status)}`)
    const picked = parseDecisionPicks((await res.json()) as ChannelDecisionResponse, candidates)

    if (!picked) throw new Error('unparseable group route')
    logEvent('info', 'agent.channel.route_decision', {
      channel_id: channel.sessionId,
      team_id: channel.teamId,
      candidates: candidates.length,
      picked,
      latency_ms: Math.max(0, nowFn() - startedAt),
    })

    return picked
  } catch (err) {
    logEvent('warn', 'agent.channel.route_fallback', {
      channel_id: channel.sessionId,
      team_id: channel.teamId,
      reason: err instanceof Error ? err.message : 'unknown',
    })

    return null
  }
}

/**
 * Decides which bots in a channel should wake for a new post:
 * `@all` -> all; explicit `@mention` -> ONLY mentioned; unmentioned bot post -> none;
 * single-bot channel -> that bot; unmentioned multi-bot human post -> `d1.3-ultra` (1–2 bots).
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

  const decided = await classifyGroupRecipients(channel, text, candidates, overrides)

  if (decided && decided.length > 0) return { recipientIds: decided, source: 'decision' }
  if (
    channel.leadAgentSessionId &&
    candidates.some((agent) => agent.sessionId === channel.leadAgentSessionId)
  ) {
    return { recipientIds: [channel.leadAgentSessionId], source: 'lead_fallback' }
  }

  return { recipientIds: candidates.map((agent) => agent.sessionId), source: 'all_fallback' }
}
