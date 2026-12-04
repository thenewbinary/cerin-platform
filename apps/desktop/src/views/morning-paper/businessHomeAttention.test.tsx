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

const ask = (id: string, question: string, extra: object = {}) =>
  ({
    conversation: { sessionId: `task-${id}`, title: id },
    bot: { sessionId: 'ops', title: 'Ops' },
    request: { id: `req-${id}`, category: 'question', question, askedAt: '', ...extra },
  }) as unknown as InboxQuestion
// An open question with no options of its own, as "Remember team knowledge" asks.
const remember = ask('memory', 'What would you like me to remember about your team or systems?')
const resize = ask('resize', 'Resize the storage volume?', {
  category: 'approval',
  options: ['Resize', 'Wait'],
})

const button = (container: HTMLElement, text: string) =>
  ([...container.querySelectorAll('button')] as HTMLButtonElement[]).find(
    (candidate) => candidate.textContent === text || candidate.getAttribute('aria-label') === text,
  )
const top = (container: HTMLElement) =>
  container.querySelector('.business-home-decision')?.getAttribute('aria-label')

async function type(container: HTMLElement, text: string) {
  const input = container.querySelector('input') as HTMLInputElement
  const setValue = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), 'value')?.set

  await act(() => {
    setValue?.call(input, text)
    input.dispatchEvent(new dom.Event('input', { bubbles: true }) as unknown as Event)
  })

  return input
}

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
    assert.equal(container.querySelector('form'), null)
    assert.equal(button(container, 'Dismiss'), undefined)
    assert.equal(button(container, 'Or reply…'), undefined)
  })
})

test('one click signs off in place, and Open chat still opens the conversation', async () => {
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
        choices.map((choice) => choice.textContent),
        ['Approve & post', 'Edit caption', 'Skip'],
      )
      await act(() => choices[0].click())
      assert.deepEqual(answers, [{ row: approval, reply: { choices: ['Approve & post'] } }])
      assert.deepEqual(opened, [])

      await act(() => button(container, 'Open chat')?.click())
      assert.deepEqual(opened, ['task-reel'])
      assert.equal(answers.length, 1)
    },
  )
})

test('a deck of three pages back and forth, and Skip sends the top card to the back', async () => {
  await render(attention({ questions: [approval, remember, resize] }), async (container) => {
    assert.match(container.textContent, /Card 1 of 3/)
    assert.equal(top(container), 'Growth: Post the launch reel?')
    assert.equal(button(container, 'Previous')?.disabled, true)
    assert.equal(container.querySelectorAll('.business-home-deck-layer').length, 2)

    await act(() => button(container, 'Next')?.click())
    assert.match(container.textContent, /Card 2 of 3/)
    assert.equal(top(container), `Ops: ${remember.request.question}`)
    await act(() => button(container, 'Next')?.click())
    assert.equal(button(container, 'Next')?.disabled, true)
    await act(() => button(container, 'Previous')?.click())
    await act(() => button(container, 'Previous')?.click())
    assert.equal(top(container), 'Growth: Post the launch reel?')

    await act(() => button(container, 'Skip')?.click())
    assert.equal(top(container), `Ops: ${remember.request.question}`)
    assert.match(container.textContent, /Card 1 of 3/)
    await act(() => button(container, 'Next')?.click())
    await act(() => button(container, 'Next')?.click())
    assert.equal(top(container), 'Growth: Post the launch reel?')
  })
})

test('an answered card gives way to the next, and the deck keeps up as the Inbox hides it', async () => {
  const answers: InboxReply[] = []
  const onAnswer = (_row: InboxQuestion, reply: InboxReply) => answers.push(reply)
  const host = dom.document.createElement('div') as unknown as HTMLElement
  const root = createRoot(host)

  try {
    await act(() => root.render(attention({ questions: [approval, resize], onAnswer })))
    await act(() =>
      (host.querySelector('.business-home-decision-actions button') as HTMLButtonElement).click(),
    )
    assert.deepEqual(answers, [{ choices: ['Approve & post'] }])
    assert.equal(top(host), 'Ops: Resize the storage volume?')
    assert.match(host.textContent, /Card 2 of 2/)

    // The Inbox hides the answered question; the card on top stays.
    await act(() => root.render(attention({ questions: [resize], onAnswer })))
    assert.equal(top(host), 'Ops: Resize the storage volume?')
    assert.doesNotMatch(host.textContent, /Card \d of/)
    assert.equal(host.querySelector('.business-home-deck-layer'), null)
  } finally {
    await act(() => root.unmount())
  }
})

test('a decision polled in joins behind the card being answered, and its draft stays', async () => {
  const onAnswer = () => {}
  const host = dom.document.createElement('div') as unknown as HTMLElement
  const root = createRoot(host)

  try {
    await act(() => root.render(attention({ questions: [remember], onAnswer })))
    await type(host, 'Deploys go out on Tuesdays.')

    // The Inbox lists newest first.
    await act(() => root.render(attention({ questions: [resize, remember], onAnswer })))
    assert.equal(top(host), `Ops: ${remember.request.question}`)
    assert.match(host.textContent, /Card 1 of 2/)
    assert.equal(host.querySelector('input')?.value, 'Deploys go out on Tuesdays.')

    await act(() => button(host, 'Next')?.click())
    assert.equal(top(host), 'Ops: Resize the storage volume?')
    await act(() => button(host, 'Previous')?.click())
    assert.equal(top(host), `Ops: ${remember.request.question}`)

    // Answered elsewhere, the card behind takes its place.
    await act(() => root.render(attention({ questions: [resize], onAnswer })))
    assert.equal(top(host), 'Ops: Resize the storage volume?')

    await act(() => root.render(attention({ questions: [], onAnswer })))
    assert.equal(host.querySelector('.business-home-deck'), null)
    await act(() => root.render(attention({ questions: [approval], onAnswer })))
    assert.equal(top(host), 'Growth: Post the launch reel?')
  } finally {
    await act(() => root.unmount())
  }
})

test('an open question takes a typed answer on the card, and the field clears', async () => {
  const answers: { row: InboxQuestion; reply: InboxReply }[] = []

  await render(
    attention({
      questions: [remember],
      onAnswer: (row, reply) => answers.push({ row, reply }),
    }),
    async (container) => {
      assert.equal(container.querySelector('.business-home-decision-actions'), null)
      assert.equal(button(container, 'Submit')?.disabled, true)

      const input = await type(container, '  Deploys go out on Tuesdays.  ')

      assert.equal(button(container, 'Submit')?.disabled, false)
      await act(() => button(container, 'Submit')?.click())
      assert.deepEqual(answers, [{ row: remember, reply: { text: 'Deploys go out on Tuesdays.' } }])
      assert.equal(input.value, '')
    },
  )
})

test('a question with options can still be answered in words after Or reply…', async () => {
  const answers: InboxReply[] = []

  await render(
    attention({ questions: [resize], onAnswer: (_row, reply) => answers.push(reply) }),
    async (container) => {
      assert.equal(container.querySelector('form'), null)
      await act(() => button(container, 'Or reply…')?.click())
      await type(container, 'Only after the backup')
      await act(() => button(container, 'Submit')?.click())
      assert.deepEqual(answers, [{ text: 'Only after the backup' }])
    },
  )
})

test('Dismiss clears a card from the deck', async () => {
  const answers: { row: InboxQuestion; reply: InboxReply }[] = []

  await render(
    attention({
      questions: [approval, resize],
      onAnswer: (row, reply) => answers.push({ row, reply }),
    }),
    async (container) => {
      await act(() => button(container, 'Dismiss')?.click())
      assert.deepEqual(answers, [{ row: approval, reply: { dismissed: true } }])
      assert.equal(top(container), 'Ops: Resize the storage volume?')
    },
  )
})

test('nothing waiting is one calm row; source problems and failures say so', async () => {
  await render(attention({ questions: [] }), async (container) => {
    assert.equal(container.querySelector('.business-home-deck'), null)
    assert.match(container.textContent, /Needs you 0All caught up · Checked/)
  })
  const sources: number[] = []

  await render(
    attention({ questions: [], problems: 2, onSources: () => sources.push(1) }),
    async (container) => {
      assert.doesNotMatch(container.textContent, /All caught up/)
      await act(() => button(container, 'Check source access · 2')?.click())
      assert.equal(sources.length, 1)
    },
  )
  await render(attention({ questions: null, failed: true, checkedAt: 0 }), async (container) => {
    assert.equal(
      container.querySelector('[role="status"]')?.textContent,
      'Decisions could not refresh.',
    )
  })
})
