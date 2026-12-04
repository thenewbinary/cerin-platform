import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { AgentTrigger } from '../../api/agent-trigger-types.ts'
import type { AgentConversation } from '../../api/agent-types.ts'
import type { InboxQuestion } from '../inbox/inboxItems.ts'
import type { ReactElement } from 'react'

const dom = new Window()
const browser: Record<string, unknown> = {
  window: dom,
  navigator: dom.navigator,
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis)) browser[key] = Reflect.get(dom, key)
for (const [key, value] of Object.entries(browser))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })
mock.module('../../components/agent/AgentAvatar.tsx', () => ({ AgentAvatar: () => null }))
const { HomeWork } = await import('./businessHomeWork.tsx')
const { HomeNext } = await import('./businessHomeNext.tsx')
const { HomeAttention } = await import('./businessHomeAttention.tsx')
const { HomeChart } = await import('./businessHomeChart.tsx')
const { HomeHealth } = await import('./businessHomeHealth.tsx')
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

const key = (target: Element, name: string) =>
  act(() => {
    target.dispatchEvent(new dom.KeyboardEvent('keydown', { key: name, bubbles: true }) as never)
  })

const workProps = {
  runtimeStates: new Map(),
  isBot: () => false,
  failed: false,
  loading: false,
  checkedAt: Date.now(),
  now: Date.now(),
}

test('an actual task link opens its conversation and a failed task is never labelled complete', async () => {
  let opened = ''
  const rows = [
    {
      sessionId: 'task-live',
      title: 'Check production',
      lastActiveAt: new Date().toISOString(),
      runtimeState: { schema: 2, state: 'disconnected', phase: 'resume_disconnected' },
    },
  ] as AgentConversation[]

  await render(
    createElement(HomeWork, {
      ...workProps,
      rows,
      onOpen: (id: string) => {
        opened = id
      },
    }),
    async (container) => {
      assert.match(container.textContent, /Needs attention/)
      assert.doesNotMatch(container.textContent, /completed/i)
      const button = container.querySelector('.business-home-task') as HTMLButtonElement

      await act(() => button.click())
      assert.equal(opened, 'task-live')
    },
  )
})

test('the work legend names every state in full beside its count', async () => {
  const now = Date.now()

  await render(
    createElement(HomeWork, {
      ...workProps,
      now,
      rows: [
        {
          sessionId: 'a',
          title: 'Check production',
          lastActiveAt: new Date(now).toISOString(),
          runtimeState: { schema: 2, state: 'disconnected', phase: 'resume_disconnected' },
        },
      ] as AgentConversation[],
      onOpen: () => {},
    }),
    async (container) => {
      const legend = [...container.querySelectorAll('.business-home-work-legend > div')].map(
        (item) => [item.querySelector('dt')?.textContent, item.querySelector('dd')?.textContent],
      )

      assert.deepEqual(legend, [
        ['Working', '0'],
        ['Needs input', '0'],
        ['Needs attention', '1'],
        ['Replied', '0'],
      ])
      // The title has its own column; the avatar is not the flexible part of the row.
      const task = container.querySelector('.business-home-task')!

      assert.equal(
        task.querySelector('.business-home-task-text strong')?.textContent,
        'Check production',
      )
    },
  )
})

test('task status shows loading instead of empty lanes, and only recent replies', async () => {
  await render(
    createElement(HomeWork, {
      ...workProps,
      rows: [],
      loading: true,
      checkedAt: 0,
      onOpen: () => {},
    }),
    async (container) => {
      assert.match(container.textContent, /Loading/)
      assert.doesNotMatch(container.textContent, /Nothing here right now/)
    },
  )
  const old = new Date(Date.now() - 3 * 24 * 60 * 60_000).toISOString()

  await render(
    createElement(HomeWork, {
      ...workProps,
      rows: [
        {
          sessionId: 'old',
          title: 'Last week',
          activitySeq: 3,
          lastActiveAt: old,
          runtimeState: { state: 'idle' },
        },
      ] as AgentConversation[],
      onOpen: () => {},
    }),
    async (container) => {
      assert.doesNotMatch(container.textContent, /Last week/)
      assert.match(container.textContent, /Replied · last 24 hours0/)
    },
  )
})

test('a rejected calendar refresh does not look like a successful empty schedule', async () => {
  await render(
    createElement(HomeNext, {
      triggers: [],
      rows: [],
      isBot: () => false,
      now: Date.now(),
      failed: false,
      calendarFailed: false,
      loading: false,
      checkedAt: null,
      calendar: {
        sources: [
          { id: 'own', account: 'owner@example.com', state: 'failed', checkedAt: null, events: [] },
        ],
        hasMoreAccounts: false,
      },
      onOpen: () => {},
      onSetup: () => {},
    }),
    async (container) => {
      assert.match(container.textContent, /Upcoming work is unavailable/)
      assert.doesNotMatch(container.textContent, /No upcoming work/)
    },
  )
})

test('schedules keep their owners apart and an unbound one never opens generic setup', async () => {
  const now = Date.now()
  const at = new Date(now + 60 * 60_000).toISOString()
  const base = { enabled: true, triggerType: 'cron', nextRunAt: at } as AgentTrigger
  let setup = 0
  let opened = ''

  await render(
    createElement(HomeNext, {
      triggers: [
        { ...base, id: 'a', name: 'Health sweep', targetSessionId: 'ops' },
        { ...base, id: 'b', name: 'Cash review', targetSessionId: 'finance' },
        { ...base, id: 'c', name: 'Orphan check' },
      ],
      rows: [
        { sessionId: 'ops', title: 'Ops' },
        { sessionId: 'finance', title: 'Finance' },
      ] as AgentConversation[],
      isBot: () => true,
      now,
      failed: false,
      calendarFailed: false,
      loading: false,
      checkedAt: now,
      onOpen: (id: string) => {
        opened = id
      },
      onSetup: () => {
        setup++
      },
    }),
    async (container) => {
      const lanes = [...container.querySelectorAll('.business-home-lane-owner')].map(
        (lane) => lane.textContent,
      )

      assert.deepEqual(lanes, ['Ops', 'Finance', 'Owner unknown'])
      const events = [...container.querySelectorAll('.business-home-event')]

      assert.equal(events.length, 3)
      assert.match(events[0].getAttribute('aria-label') ?? '', /Health sweep · Ops · Bot schedule/)
      // Arrow keys move between events in time order.
      await act(() => (events[0] as HTMLElement).focus())
      await key(events[0], 'ArrowRight')
      assert.equal(dom.document.activeElement, events[1])
      await act(() => (events[2] as HTMLElement).click())
      assert.match(dom.document.body.textContent, /No conversation is linked to this schedule/)
      assert.equal(setup, 0)
      await act(() => (events[0] as HTMLElement).click())
      const open = [...dom.document.body.querySelectorAll('button')].find((b) =>
        /Open conversation/.test(b.textContent),
      ) as unknown as HTMLButtonElement

      await act(() => open.click())
      assert.equal(opened, 'ops')
    },
  )
})

test('two decisions from the same bot stay distinguishable by their questions', async () => {
  const bot = { sessionId: 'ops', title: 'Ops' } as AgentConversation
  const question = (id: string, text: string) =>
    ({
      conversation: { sessionId: `task-${id}`, title: 'Task' },
      bot,
      request: { id, category: 'question', question: text, askedAt: '' },
    }) as unknown as InboxQuestion
  let opened = ''

  await render(
    createElement(HomeAttention, {
      questions: [
        question('1', 'Delete old backups?'),
        question('2', 'Resize the storage volume?'),
      ],
      failed: false,
      checkedAt: Date.now(),
      problems: 0,
      onOpen: (id: string) => {
        opened = id
      },
      onSources: () => {},
    }),
    async (container) => {
      const top = () =>
        container.querySelector('.business-home-decision')?.getAttribute('aria-label')
      const press = (label: string) =>
        (
          [...container.querySelectorAll('button')].find(
            (b) => b.getAttribute('aria-label') === label || b.textContent === label,
          ) as HTMLButtonElement
        ).click()

      assert.equal(top(), 'Ops: Delete old backups?')
      await act(() => press('Next'))
      assert.equal(top(), 'Ops: Resize the storage volume?')
      assert.match(container.textContent, /Resize the storage volume\?/)
      await act(() => press('Open chat'))
      assert.equal(opened, 'task-2')
    },
  )
  await render(
    createElement(HomeAttention, {
      questions: [],
      failed: false,
      checkedAt: Date.now(),
      problems: 0,
      onOpen: () => {},
      onSources: () => {},
    }),
    async (container) => {
      assert.match(container.textContent, /All caught up · Checked/)
    },
  )
})

test('chart points show exact values on focus and arrows, open on Enter, hide on Escape', async () => {
  const activated: number[] = []

  await render(
    createElement(HomeChart, {
      label: 'Revenue',
      type: 'line',
      xKey: 'day',
      series: [{ key: 'usd', label: 'Collected' }],
      data: [
        { day: 'Mon', usd: 1200.5 },
        { day: 'Tue', usd: null },
        { day: 'Wed', usd: 3400 },
      ],
      onActivate: (index: number) => activated.push(index),
    }),
    async (container) => {
      const points = [...container.querySelectorAll('.business-home-chart-point')]

      assert.deepEqual(
        points.map((p) => p.getAttribute('tabindex')),
        ['-1', '-1', '0'],
      )
      await act(() => (points[2] as unknown as HTMLElement).focus())
      assert.match(
        container.querySelector('[role="tooltip"]')?.textContent ?? '',
        /Wed.*Collected.*3,400/,
      )
      await key(points[2], 'ArrowLeft')
      assert.equal(dom.document.activeElement, points[1])
      assert.match(container.querySelector('[role="tooltip"]')?.textContent ?? '', /No data/)
      await key(points[1], 'Home')
      assert.match(points[0].getAttribute('aria-label') ?? '', /Collected: 1,200\.5/)
      await key(points[0], 'Escape')
      assert.equal(container.querySelector('[role="tooltip"]'), null)
      await key(points[0], 'Enter')
      await key(points[0], ' ')
      assert.deepEqual(activated, [0, 0])
    },
  )
})

test('stacked charts keep small exact values and draw negative parts below zero', async () => {
  const activated: number[] = []

  await render(
    createElement(HomeChart, {
      label: 'Cash flow',
      type: 'bar',
      stacked: true,
      xKey: 'day',
      series: [
        { key: 'in', label: 'In' },
        { key: 'out', label: 'Out' },
      ],
      data: [
        { day: 'Mon', in: 0.0004, out: -0.0002 },
        { day: 'Tue', in: 3, out: -5 },
      ],
      onActivate: (index: number) => activated.push(index),
    }),
    async (container) => {
      const points = [...container.querySelectorAll('.business-home-chart-point')]

      assert.match(points[0].getAttribute('aria-label') ?? '', /In: 0\.0004 · Out: -0\.0002/)
      await act(() => (points[1] as unknown as HTMLElement).focus())
      await key(points[1], 'ArrowLeft')
      assert.match(
        container.querySelector('[role="tooltip"]')?.textContent ?? '',
        /In0\.0004.*Out-0\.0002/,
      )
      await key(points[0], 'Enter')
      assert.deepEqual(activated, [0])
      // Tuesday's bars: the zero line sits between them, the negative part below it.
      const zeroLines = [...container.querySelectorAll('.business-home-grid-zero')]

      assert.equal(zeroLines.length, 1, 'one zero line')
      const zero = Number(zeroLines[0].getAttribute('y1'))
      const bars = [...container.querySelectorAll('svg rect[fill]')].slice(2)
      const top = (bar: Element) => Number(bar.getAttribute('y'))
      const bottom = (bar: Element) => top(bar) + Number(bar.getAttribute('height'))

      assert.equal(bars.length, 2)
      assert.ok(Math.abs(bottom(bars[0]) - zero) < 0.01, 'In ends at zero')
      assert.ok(Math.abs(top(bars[1]) - zero) < 0.01, 'Out starts at zero')
      assert.ok(Number(bars[1].getAttribute('height')) > Number(bars[0].getAttribute('height')))
    },
  )
})

test('services are categorical rows: written state, no measured bars, and unknown is never healthy', async () => {
  const answered = <T,>(data: T) => ({
    data,
    isError: false,
    isPending: false,
    dataUpdatedAt: Date.now(),
  })
  const feedFor = (status: string) =>
    ({
      connectors: answered({}),
      accounts: [{ id: 'acc', label: 'Main' }],
      servers: [
        answered([
          { id: 1, name: 'opcl-01', status: 'running' },
          { id: 2, name: 'ci-runner-01', status },
          { id: 3, name: 'new-box', status: 'provisioning' },
        ]),
      ],
      monitoring: { data: undefined, isError: true, isPending: false, dataUpdatedAt: 0 },
    }) as never
  const element = (status: string) =>
    createElement(HomeHealth, {
      feed: feedFor(status),
      sources: [],
      onSources: () => {},
      onTarget: () => {},
    })
  const container = dom.document.createElement('div') as unknown as HTMLElement

  dom.document.body.append(container as never)
  const { createRoot: create } = await import('react-dom/client')
  const root = create(container)

  try {
    await act(() => root.render(element('running')))
    assert.equal(
      container.querySelector('.business-home-health-track'),
      null,
      'no quantitative bars',
    )
    const rows = [...container.querySelectorAll('.business-home-health button')]

    assert.equal(rows.length, 4)
    // A state Hetzner may add later is Unknown, never healthy.
    assert.match(
      rows.find((row) => /new-box/.test(row.textContent))?.textContent ?? '',
      /new-boxHetzner · MainUnknown/,
    )
    // Problems first: both unknown rows come before the running servers.
    assert.deepEqual(
      rows.map((row) => row.querySelector('.business-home-status')?.getAttribute('data-state')),
      ['unknown', 'unknown', 'up', 'up'],
    )
    assert.ok(rows.some((row) => /Monitoring.*Unknown/.test(row.textContent)))
    assert.match(rows[2].getAttribute('aria-label') ?? '', /opcl-01 · Hetzner · Main · Running/)
    assert.match(container.querySelector('.business-home-tally')?.textContent ?? '', /2 Running/)
    assert.match(container.querySelector('.business-home-tally')?.textContent ?? '', /2 Unknown/)
    const chip = () =>
      [...container.querySelectorAll('.business-home-health button')]
        .find((b) => /ci-runner-01/.test(b.textContent))!
        .querySelector('.business-home-status')
    const before = chip()

    // A poll that keeps the state keeps the chip; a changed state settles a new one in.
    await act(() => root.render(element('running')))
    assert.equal(chip(), before)
    await act(() => root.render(element('off')))
    assert.notEqual(chip(), before)
    assert.equal(chip()?.getAttribute('data-state'), 'paused')
    assert.match(chip()?.textContent ?? '', /Off/)
  } finally {
    await act(() => root.unmount())
    container.remove()
  }
})
