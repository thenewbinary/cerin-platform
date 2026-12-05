import type { ChannelRouteAgent } from './channel-mention-parse'

export type NoulAnswer = { noul?: number; probability?: number }
export type ChannelDecisionResponse = { answers?: Record<string, NoulAnswer | undefined> }

const BOT_WAKE_THRESHOLD = 0.55
const NEEDS_REPLY_SKIP_THRESHOLD = 0.35
const STRONG_DIRECT_WAKE_THRESHOLD = 0.85
const NEEDS_REPLY_FALLBACK_THRESHOLD = 0.5
const MIN_FALLBACK_SCORE = 0.25
const MAX_BOT_ROLE_CHARS = 320

const NOISE_PREFIXES = [
  'shared-room rule',
  'room silence rule',
  'silence enforcement',
  'silence habit rule',
  'recap delivery rule',
  'sign-in code rule',
]
const ROLE_KEYWORDS = [
  'chief',
  'owner',
  'owns',
  'manager',
  'assistant',
  'coordinator',
  'roadmap',
  'marketing',
  'growth',
  'infra',
  'operations',
  'sponsorship',
  'content',
  'product',
  'engineering',
  'finance',
  'legal',
  'sales',
  'finds',
  'turns',
  'builds',
  'tracks',
  'handles',
]

function isNoiseParagraph(paragraph: string): boolean {
  const lower = paragraph.toLowerCase()

  return NOISE_PREFIXES.some((prefix) => lower.startsWith(prefix))
}

function hasRoleSignal(paragraph: string): boolean {
  const lower = paragraph.toLowerCase()

  return ROLE_KEYWORDS.some((word) => lower.includes(word))
}

/** Extracts a concise role summary from standing instructions, skipping room-etiquette boilerplate. */
export function extractBotRoleSummary(
  instructions: string | undefined,
  maxChars = MAX_BOT_ROLE_CHARS,
): string | undefined {
  const raw = instructions?.trim()

  if (!raw) return undefined
  const paragraphs = raw
    .split(/\n\s*\n/)
    .map((p) => p.replaceAll(/\s+/g, ' ').trim())
    .filter(Boolean)
  const substantive = paragraphs.filter((p) => !isNoiseParagraph(p))
  const pool = substantive.length > 0 ? substantive : paragraphs
  const prioritized = [
    ...pool.filter((p) => hasRoleSignal(p)),
    ...pool.filter((p) => !hasRoleSignal(p)),
  ]
  const joined = prioritized.join(' ').trim()

  return joined ? joined.slice(0, maxChars) : raw.slice(0, maxChars)
}

function readNoul(answer: NoulAnswer | undefined): number | null {
  const value = typeof answer?.noul === 'number' ? answer.noul : answer?.probability

  return typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 1
    ? value
    : null
}

/** Parses per-bot calibrated `noul` probabilities into 0..N recipients. */
export function parseDecisionPicks(
  parsed: ChannelDecisionResponse,
  candidates: readonly ChannelRouteAgent[],
  opts: { replyToBotId?: string; leadAgentSessionId?: string } = {},
): { picked: string[]; needsReply: number; scores: Record<string, number> } | null {
  const answers = parsed.answers

  if (!answers || candidates.length === 0) return null
  const needsReply = readNoul(answers.needs_reply)

  if (needsReply === null) return null
  const scored: { id: string; title: string; score: number }[] = []

  for (const [index, candidate] of candidates.entries()) {
    const score = readNoul(answers[`wake_${String(index)}`])

    if (score === null) return null
    scored.push({ id: candidate.sessionId, title: candidate.title, score })
  }
  const first = scored[0]

  if (!first) return null
  const best = scored.reduce((top, cur) => (cur.score > top.score ? cur : top), first)
  const scores = Object.fromEntries(scored.map((s) => [s.title, Number(s.score.toFixed(3))]))

  if (needsReply < NEEDS_REPLY_SKIP_THRESHOLD && best.score < STRONG_DIRECT_WAKE_THRESHOLD)
    return { picked: [], needsReply, scores }

  const above = scored.filter((s) => s.score >= BOT_WAKE_THRESHOLD).map((s) => s.id)

  if (above.length > 0) return { picked: above, needsReply, scores }
  if (needsReply < NEEDS_REPLY_FALLBACK_THRESHOLD) return { picked: [], needsReply, scores }

  if (opts.replyToBotId && scored.some((s) => s.id === opts.replyToBotId))
    return { picked: [opts.replyToBotId], needsReply, scores }
  if (best.score >= MIN_FALLBACK_SCORE) return { picked: [best.id], needsReply, scores }
  if (opts.leadAgentSessionId && scored.some((s) => s.id === opts.leadAgentSessionId))
    return { picked: [opts.leadAgentSessionId], needsReply, scores }

  return { picked: [best.id], needsReply, scores }
}

/** Builds the single-pass `liquid/d1.3-ultra` state and per-bot `noul` questions. */
export function buildGroupDecisionPayload(
  model: string,
  channelTitle: string | undefined,
  candidates: readonly ChannelRouteAgent[],
  recent: readonly string[],
  text: string,
  replyTo?: { authorName: string; text: string },
) {
  const roster = candidates
    .map((a) => (a.instructions ? `- ${a.title}: ${a.instructions}` : `- ${a.title}`))
    .join('\n')
  const replyLine = replyTo
    ? `Replying directly to ${replyTo.authorName}: "${replyTo.text.slice(0, 200)}"`
    : ''
  const state = [
    channelTitle ? `Group chat: ${channelTitle}` : 'Group chat',
    `Active bots in this group chat:\n${roster}`,
    recent.length > 0 ? `Recent messages:\n${recent.join('\n')}` : '',
    replyLine,
    `Latest human message:\n${text.slice(0, 800)}`,
  ]
    .filter(Boolean)
    .join('\n\n')
  const questions: Record<string, { type: 'noul'; instructions: string }> = {
    needs_reply: {
      type: 'noul',
      instructions:
        'Does the latest message expect at least one bot in this group chat to respond? Answer YES for greetings, questions, requests, or instructions; answer NO only for pure acknowledgements like thanks/ok/cool or side chatter needing no reply.',
    },
  }

  for (const [index, bot] of candidates.entries()) {
    const roleClause = bot.instructions ? ` (${bot.instructions})` : ''

    questions[`wake_${String(index)}`] = {
      type: 'noul',
      instructions: `Should ${bot.title} respond to the latest message? Answer YES if: (1) the message addresses everyone or the whole group/team (e.g. "hello team", "everyone", "roll call"), (2) it names ${bot.title} (with or without @), (3) it directly replies to or follows up on ${bot.title}'s recent message, or (4) it clearly falls under ${bot.title}'s role${roleClause}. Otherwise answer NO.`,
    }
  }

  return { model, state, questions }
}
