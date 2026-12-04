// A post an agent never got while it was away reaches it once it is back.
import { logError } from '@/lib/observability'

import { notifyAgent } from './channel-chat'
import { readChannelMessages } from './db/channels'
import { agentConversations } from './db/shared'

import type { TeamRuntimeEndpoint } from '@/lib/claude-code-preview/team-openab-runtime'

/**
 * A runtime answered again, for any conversation's reason: its agents are woken for
 * the posts they missed while it was away (#3284). Only that runtime's, in that team: on a
 * person's computer, the others (another Claude Code, signed out, say) did not answer, and the
 * computer coming back wakes them all already.
 */
export function wakeOnRuntime(teamId: string, endpoint: TeamRuntimeEndpoint): Promise<void> {
  return endpoint.runtimeId
    ? wakeMissedPosts({ teamId, runtimeId: endpoint.runtimeId })
    : Promise.resolve()
}

/**
 * The agents `filter` picks can run again (their computer is back): each one a
 * post in a channel never reached is woken for it, as the post would have. Its
 * place in the channel already records what it missed. Never throws.
 */
export async function wakeMissedPosts(filter: Record<string, unknown>): Promise<void> {
  try {
    const agents = await agentConversations()
      .find({ ...filter, archivedAt: { $exists: false } }, { projection: { sessionId: 1 } })
      .limit(500)
      .toArray()

    const channels = await agentConversations()
      .find({
        kind: 'channel',
        agentSessionIds: { $in: agents.map(({ sessionId }) => sessionId) },
        archivedAt: { $exists: false },
      })
      .toArray()

    for (const { sessionId } of agents) {
      for (const channel of channels) {
        if (!channel.agentSessionIds?.includes(sessionId)) continue
        // Never woken here yet, so nothing it was sent went missing.
        if (!channel.teamId || channel.agentReadIndex?.[sessionId] === undefined) continue
        // One agent that cannot be woken now (being moved, say) keeps its place for
        // the next wake and does not hold back the others (#4831).
        try {
          const { messages } = await readChannelMessages(channel, sessionId, channel.userId, true)
          const relevant = messages.filter((message) =>
            message.wakeRecipients === undefined
              ? true
              : message.wakeRecipients.includes(sessionId),
          )
          const fromPerson = relevant.some((message) => message.sender?.type === 'user')

          // Honor each post's resolved recipients on reconnect too; legacy posts without
          // `wakeRecipients` keep waking as before. Agents' posts alone wait for any running turn.
          if (fromPerson || relevant.some((message) => message.sender?.type === 'agent'))
            await notifyAgent({ ...channel, teamId: channel.teamId }, sessionId, !fromPerson)
        } catch (error) {
          logError('agent.channel.missed_wake_failed', error, {
            channel_id: channel.sessionId,
            session_id: sessionId,
          })
        }
      }
    }
  } catch (error) {
    logError('agent.channel.missed_wake_failed', error)
  }
}
