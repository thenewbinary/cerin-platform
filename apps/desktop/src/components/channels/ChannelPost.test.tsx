import assert from 'node:assert/strict'
import { mock, test } from 'bun:test'

import { renderToStaticMarkup } from 'react-dom/server'

mock.module('../agent/AgentAvatar', () => ({ AgentAvatar: () => null }))

const { ChannelMessage } = await import('./ChannelPost')

import type { AgentPersistedMessage } from '../../api'

const botPost = {
  id: 'm1',
  role: 'user',
  parts: [{ type: 'text', text: 'Minutes are posted.' }],
  createdAt: '2026-11-17T09:00:00Z',
  metadata: {
    version: 1,
    sender: { type: 'agent', id: 'bot-1', displayName: 'Scribe', agentRuntime: 'claude-code' },
    source: 'agent.thread',
    sourceSessionId: 'bot-1',
    sentAt: '2026-11-17T09:00:00Z',
  },
} as unknown as AgentPersistedMessage

test("a Bot's post is headed by its name alone, never an Agent tag", () => {
  const markup = renderToStaticMarkup(
    <ChannelMessage
      message={botPost}
      at={0}
      first
      fresh={false}
      ownAgent
      viewerId="viewer"
      teamId="t"
      links={{ channelId: 'c', renderLink: (_, children) => children }}
      onOpenSession={() => {}}
    />,
  )

  assert.match(markup, />Scribe</)
  assert.doesNotMatch(markup, />Agent</)
})

const answer = (viewerId: string, answeredInInbox: boolean) =>
  renderToStaticMarkup(
    <ChannelMessage
      message={
        {
          id: 'm2',
          role: 'user',
          parts: [{ type: 'text', text: 'us-east' }],
          createdAt: '2026-11-18T09:00:00Z',
          metadata: {
            version: 1,
            sender: { type: 'user', id: 'u1', displayName: 'Mei' },
            source: 'cerin',
            sentAt: '2026-11-18T09:00:00Z',
            replyTo: { authorName: 'Scribe', text: 'Which regions?' },
            answeredIn: 'inbox',
            requestId: 'q1',
          },
        } as unknown as AgentPersistedMessage
      }
      at={0}
      first
      fresh={false}
      ownAgent={false}
      viewerId={viewerId}
      teamId="t"
      links={{ channelId: 'c', renderLink: (_, children) => children }}
      onOpenSession={() => {}}
      answeredInInbox={answeredInInbox}
    />,
  )

test('a reply quotes its post inside its own bubble, above the words', () => {
  for (const [viewer, bubble, tint] of [
    ['u1', 'user-message-bubble', 'bg-white/15'],
    ['someone-else', 'bg-state-selected', 'bg-black/5'],
  ] as const) {
    const markup = answer(viewer, false)
    const inBubble = markup.slice(markup.indexOf(bubble))

    assert.ok(inBubble.indexOf('Which regions?') >= 0, viewer)
    assert.ok(inBubble.indexOf('Which regions?') < inBubble.indexOf('us-east'), viewer)
    assert.ok(inBubble.includes(tint), viewer)
    assert.ok(inBubble.includes('line-clamp-2'), viewer)
  }
})

test('only the last post of an Inbox answer says where it was answered', () => {
  assert.ok(answer('u1', true).includes('Answered in Inbox'))
  assert.ok(!answer('u1', false).includes('Answered in Inbox'))
})

test("a teammate's bubble is filled like a Bot's, not outlined", () => {
  const render = (message: AgentPersistedMessage) =>
    renderToStaticMarkup(
      <ChannelMessage
        message={message}
        at={0}
        first
        fresh={false}
        ownAgent={false}
        viewerId="viewer"
        teamId="t"
        links={{ channelId: 'c', renderLink: (_, children) => children }}
        onOpenSession={() => {}}
      />,
    )
  const bubbleClass = (markup: string) => markup.match(/class="([^"]*rounded-tl-md[^"]*)"/)?.[1]
  const teammate = {
    ...botPost,
    metadata: {
      ...botPost.metadata,
      sender: { type: 'user', id: 'u2', displayName: 'Mei' },
      source: 'cerin',
      sourceSessionId: undefined,
    },
  } as unknown as AgentPersistedMessage

  assert.ok(bubbleClass(render(botPost))?.includes('bg-state-selected'))
  assert.equal(bubbleClass(render(teammate)), bubbleClass(render(botPost)))
})

const mentioning = (text: string, mentions?: { id: string; displayName: string }[]) =>
  renderToStaticMarkup(
    <ChannelMessage
      message={
        {
          id: 'm3',
          role: 'user',
          parts: [{ type: 'text', text }],
          createdAt: '2026-11-18T09:00:00Z',
          metadata: {
            version: 1,
            sender: { type: 'user', id: 'u1', displayName: 'Mei' },
            source: 'cerin',
            sentAt: '2026-11-18T09:00:00Z',
            mentions,
          },
        } as unknown as AgentPersistedMessage
      }
      at={0}
      first
      fresh={false}
      ownAgent={false}
      viewerId="viewer"
      teamId="t"
      links={{
        channelId: 'c',
        renderLink: (href, children) => <a href={href}>{children}</a>,
        agentMentions: [{ id: 'agent:bot-1', displayName: '測試助手' }],
      }}
      onOpenSession={() => {}}
    />,
  )

test("a post addressing the chat's agent links its @Name as that agent", () => {
  assert.match(mentioning('@測試助手 say hello'), /href="#mention:agent%3Abot-1"/)
})

test('a person keeps a name the chat’s agent shares', () => {
  const markup = mentioning('@測試助手 hi', [{ id: 'u2', displayName: '測試助手' }])

  assert.match(markup, /href="#mention:u2"/)
  assert.doesNotMatch(markup, /agent%3A/)
})

// Synthetic visual program; renders only in an agent's post.
const visualText = [
  'Numbers for the week.',
  '```openui-lang',
  'root = Visual("Synthetic", "Fixture", [t])',
  't = Table("Rows", ["A"], [["x"]])',
  '```',
].join('\n')
const postBy = (sender: Record<string, unknown>) =>
  renderToStaticMarkup(
    <ChannelMessage
      message={
        {
          ...botPost,
          parts: [{ type: 'text', text: visualText }],
          metadata:
            sender.type === 'agent'
              ? { ...botPost.metadata, sender }
              : { version: 1, sender, source: 'cerin', sentAt: '2026-11-18T09:00:00Z' },
        } as unknown as AgentPersistedMessage
      }
      at={0}
      first
      fresh={false}
      ownAgent
      viewerId="viewer"
      teamId="t"
      links={{ channelId: 'c', renderLink: (_, children) => children }}
      onOpenSession={() => {}}
    />,
  )

test("an agent's post renders its openui-lang block as a visual; a person's keeps it as code", () => {
  const agent = postBy(botPost.metadata!.sender as unknown as Record<string, unknown>)
  const person = postBy({ type: 'user', id: 'u1', displayName: 'Mei' })
  const mine = postBy({ type: 'user', id: 'viewer', displayName: 'Me' })

  // The visual loads lazily, so server markup holds its pending state in the fence's place.
  assert.match(agent, /data-openui-pending/)
  assert.doesNotMatch(agent, /root = Visual/)
  assert.match(agent, /Numbers for the week\./)
  for (const markup of [person, mine]) {
    assert.doesNotMatch(markup, /data-openui-(pending|visual|fallback)/)
    assert.match(markup, /root = Visual\(&quot;Synthetic&quot;/)
  }
})

const scout = { sessionId: 'bot-1', title: 'Scout', ownerId: 'u1' }
const scribe = { sessionId: 'bot-2', title: 'Scribe', ownerId: 'u1' }
const routed = (
  wakeRecipients: string[] | undefined,
  groupAgents: (typeof scout)[] | undefined,
  viewerId = 'u1',
) =>
  renderToStaticMarkup(
    <ChannelMessage
      message={
        {
          id: 'm4',
          role: 'user',
          parts: [{ type: 'text', text: 'Ship it' }],
          createdAt: '2026-12-05T09:00:00Z',
          metadata: {
            version: 1,
            sender: { type: 'user', id: 'u1', displayName: 'Mei' },
            source: 'cerin',
            sentAt: '2026-12-05T09:00:00Z',
            ...(wakeRecipients ? { wakeRecipients } : {}),
          },
        } as unknown as AgentPersistedMessage
      }
      at={0}
      first
      fresh={false}
      ownAgent={false}
      viewerId={viewerId}
      teamId="t"
      links={{ channelId: 'c', renderLink: (_, children) => children }}
      onOpenSession={() => {}}
      groupAgents={groupAgents}
    />,
  )
const wokeLine = (markup: string) =>
  markup.match(/data-wake-recipients="[^"]*">(?:<svg.*?<\/svg>)?([^<]*)</)?.[1]

test("a person's post in a group chat says which Bots it woke", () => {
  const third = { sessionId: 'bot-3', title: 'Critic', ownerId: 'u1' }

  assert.equal(wokeLine(routed([], [scout, scribe])), 'No bots woken')
  assert.equal(wokeLine(routed(['bot-2', 'bot-1'], [scout, scribe])), 'Routed to all bots')
  assert.equal(wokeLine(routed(['bot-1'], [scout, scribe, third])), 'Routed to Scout')
  assert.equal(
    wokeLine(routed(['bot-1', 'bot-3'], [scout, scribe, third], 'someone-else')),
    'Routed to Scout and Critic',
  )
  // A Bot since removed goes unnamed; with none left to name, the line stays away.
  assert.equal(wokeLine(routed(['bot-1', 'gone'], [scout, scribe])), 'Routed to Scout')
  assert.doesNotMatch(routed(['gone'], [scout, scribe]), /data-wake-recipients/)
})

test('a 1:1 Bot chat, a post before routing, and a Bot’s own post say nothing of waking', () => {
  assert.doesNotMatch(routed(['bot-1'], undefined), /data-wake-recipients/)
  assert.doesNotMatch(routed(undefined, [scout, scribe]), /data-wake-recipients/)
  const fromBot = renderToStaticMarkup(
    <ChannelMessage
      message={botPost}
      at={0}
      first
      fresh={false}
      ownAgent
      viewerId="viewer"
      teamId="t"
      links={{ channelId: 'c', renderLink: (_, children) => children }}
      onOpenSession={() => {}}
      groupAgents={[scout, scribe]}
    />,
  )

  assert.doesNotMatch(fromBot, /data-wake-recipients/)
})
