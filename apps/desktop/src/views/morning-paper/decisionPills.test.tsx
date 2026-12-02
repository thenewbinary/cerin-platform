import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { InboxQuestion } from '../inbox/inboxItems.ts'
import type { InboxReply } from '../inbox/useInbox.ts'

const dom = new Window()
const browser = {
  window: dom,
  document: dom.document,
  navigator: dom.navigator,
  HTMLElement: dom.HTMLElement,
  Element: dom.Element,
  Node: dom.Node,
  IS_REACT_ACT_ENVIRONMENT: true,
}
// Put back what was there, so files run after this one get a live document of their own.
const previous = Object.keys(browser).map(
  (key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)] as const,
)

for (const [key, value] of Object.entries(browser)) {
  Object.defineProperty(globalThis, key, { configurable: true, value })
}

mock.module('../../components/agent/AgentAvatar.tsx', () => ({
  AgentAvatar: () => createElement('span', { 'data-avatar': true }),
}))

const { createRoot } = await import('react-dom/client')
const { DecisionPulseCard } = await import('./decisionPills.tsx')

test('DecisionPulseCard surfaces approval badge, draft preview, media, and 1-click sign-off', async () => {
  const answers: { row: InboxQuestion; reply: InboxReply }[] = []
  const row: InboxQuestion = {
    conversation: {
      sessionId: 'chat-1',
      title: 'Growth Bot',
      updatedAt: '2026-12-01T12:00:00Z',
    },
    request: {
      id: 'req-1',
      category: 'approval',
      question: "Post today's launch reel to X & Instagram?",
      body: '**Caption:** Shipping Cerin v2 today! ![Cover](https://cdn.example.com/cover.png) Asset: `/workspace/out/reel.mp4` via Grokbot.',
      options: ['Approve & post', 'Edit caption', 'Skip'],
      askedAt: '2026-12-01T12:00:00Z',
    },
  }
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  try {
    await act(async () => {
      root.render(
        createElement(DecisionPulseCard, {
          rows: [row],
          onAnswer: (answeredRow, reply) => answers.push({ row: answeredRow, reply }),
          onOpenConversation: () => {},
        }),
      )
    })

    const text = container.textContent ?? ''

    assert.ok(text.includes('Growth Bot'))
    assert.ok(text.includes('Approval'))
    assert.ok(text.includes('Shipping Cerin v2 today!'))
    assert.ok(text.includes('/workspace/out/reel.mp4'))

    const thumbnail = container.querySelector('img')

    assert.equal(thumbnail?.getAttribute('src'), 'https://cdn.example.com/cover.png')
    assert.equal(thumbnail?.getAttribute('alt'), 'Cover')
    const chip = container.querySelector('[title="/workspace/out/reel.mp4"]')

    assert.equal(chip?.textContent, 'reel.mp4')
    assert.equal(container.querySelector('video'), null)

    const approve = [...container.querySelectorAll('button')].find(
      (button) => button.textContent?.trim() === 'Approve & post',
    ) as unknown as HTMLElement

    assert.ok(approve)
    await act(async () => {
      approve.click()
    })

    assert.deepEqual(answers, [{ row, reply: { choices: ['Approve & post'] } }])
  } finally {
    await act(async () => {
      root.unmount()
    })
    container.remove()
    await dom.happyDOM.close()
    mock.restore()
    for (const [key, descriptor] of previous) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor)
      else Reflect.deleteProperty(globalThis, key)
    }
  }
})
