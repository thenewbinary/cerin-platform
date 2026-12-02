import assert from 'node:assert/strict'

import { afterAll, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { AgentConversation } from '../../api/agent-types.ts'
import type { InboxQuestion } from '../inbox/inboxItems.ts'
import type { InboxReply } from '../inbox/useInbox.ts'
import type { ReactElement } from 'react'

const dom = new Window()
const browser: Record<string, unknown> = {
  window: dom,
  navigator: dom.navigator,
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis)) browser[key] = Reflect.get(dom, key)
// Put back what was there, so files run after this one get a live document of their own.
const previous = Object.keys(browser).map(
  (key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)] as const,
)

for (const [key, value] of Object.entries(browser))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })
afterAll(async () => {
  await dom.happyDOM.close()
  for (const [key, descriptor] of previous) {
    if (descriptor) Object.defineProperty(globalThis, key, descriptor)
    else Reflect.deleteProperty(globalThis, key)
  }
})
mock.module('../../components/agent/AgentAvatar.tsx', () => ({ AgentAvatar: () => null }))
const { HomeAttention } = await import('./businessHomeAttention.tsx')
const { createRoot } = await import('react-dom/client')

async function render(element: ReactElement, check: (container: HTMLElement) => Promise<void>) {
  const container = dom.document.createElement('div') as unknown as HTMLElement

  dom.document.body.append(container as never)
  const root = createRoot(container)

  try {
    await act(() => root.render(element))
    await check(container)
  } finally {
    await act(() => root.unmount())
    container.remove()
  }
}

const growth = { sessionId: 'growth', title: 'Growth' } as AgentConversation
const approval = {
  conversation: { sessionId: 'task-reel', title: 'Reel' },
  bot: growth,
  request: {
    id: 'req-reel',
    category: 'approval',
    question: 'Post the launch reel?',
    body: '**Caption:** Cerin v2 is live. ![Cover](https://cdn.example.com/cover.png) Cut: `/workspace/out/reel.mp4`',
    options: ['Approve & post', 'Edit caption', 'Skip', 'Later'],
    askedAt: '',
  },
} as unknown as InboxQuestion

function attention(extra: Partial<Parameters<typeof HomeAttention>[0]>) {
  return createElement(HomeAttention, {
    questions: [approval],
    failed: false,
    checkedAt: Date.now(),
    problems: 0,
    onOpen: () => {},
    onSources: () => {},
    ...extra,
  })
}

test('a decision shows who asks, its badge, the draft, a thumbnail and a path chip', async () => {
  await render(attention({}), async (container) => {
    const card = container.querySelector('.business-home-decision')

    assert.equal(card?.getAttribute('aria-label'), 'Growth: Post the launch reel?')
    assert.equal(
      container.querySelector('.business-home-decision-meta')?.textContent,
      'GrowthApproval',
    )
    assert.equal(
      container.querySelector('.business-home-decision-preview')?.textContent,
      'Caption: Cerin v2 is live. Cut: /workspace/out/reel.mp4',
    )
    assert.equal(
      container.querySelector('img')?.getAttribute('src'),
      'https://cdn.example.com/cover.png',
    )
    assert.equal(
      container.querySelector('[title="/workspace/out/reel.mp4"]')?.textContent,
      'reel.mp4',
    )
    assert.equal(container.querySelector('video'), null)
    // Without a way to answer here, the decision only opens its conversation.
    assert.equal(container.querySelector('.business-home-decision-actions'), null)
  })
})

test('one click signs off in place, and the card itself still opens the conversation', async () => {
  const answers: { row: InboxQuestion; reply: InboxReply }[] = []
  const opened: string[] = []

  await render(
    attention({
      onOpen: (id: string) => opened.push(id),
      onAnswer: (row, reply) => answers.push({ row, reply }),
    }),
    async (container) => {
      const choices = [
        ...container.querySelectorAll('.business-home-decision-actions button'),
      ] as HTMLButtonElement[]

      assert.deepEqual(
        choices.map((button) => button.textContent),
        ['Approve & post', 'Edit caption', 'Skip'],
      )
      await act(() => choices[0].click())
      assert.deepEqual(answers, [{ row: approval, reply: { choices: ['Approve & post'] } }])
      assert.deepEqual(opened, [])

      await act(() =>
        (container.querySelector('.business-home-decision') as HTMLButtonElement).click(),
      )
      assert.deepEqual(opened, ['task-reel'])
      assert.equal(answers.length, 1)
    },
  )
})
