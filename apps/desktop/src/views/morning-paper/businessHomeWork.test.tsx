import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { AgentConversation } from '../../api/agent-types.ts'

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
const { HomeWork, HomeNext } = await import('./businessHomeWork.tsx')
const { createRoot } = await import('react-dom/client')

test('an actual task link opens its conversation and a failed task is never labelled complete', async () => {
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)
  let opened = ''
  const rows = [
    {
      sessionId: 'task-live',
      title: 'Check production',
      lastActiveAt: new Date().toISOString(),
      runtimeState: { schema: 2, state: 'disconnected', phase: 'resume_disconnected' },
    },
  ] as AgentConversation[]

  try {
    await act(() =>
      root.render(
        createElement(HomeWork, {
          rows,
          runtimeStates: new Map(),
          isBot: () => false,
          onOpen: (id: string) => {
            opened = id
          },
          failed: false,
        }),
      ),
    )
    assert.match(container.textContent, /Needs attention/)
    assert.doesNotMatch(container.textContent, /completed/i)
    const button = container.querySelector('button')

    assert.ok(button)
    await act(() => button.click())
    assert.equal(opened, 'task-live')
  } finally {
    await act(() => root.unmount())
    container.remove()
  }
})

test('a rejected calendar refresh does not look like a successful empty schedule', async () => {
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  try {
    await act(() =>
      root.render(
        createElement(HomeNext, {
          triggers: [],
          now: Date.now(),
          failed: false,
          calendarFailed: false,
          loading: false,
          calendar: {
            sources: [
              {
                id: 'own',
                account: 'owner@example.com',
                state: 'failed',
                checkedAt: null,
                events: [],
              },
            ],
            hasMoreAccounts: false,
          },
          onOpen: () => {},
          onSetup: () => {},
        }),
      ),
    )
    assert.match(container.textContent, /Upcoming work is unavailable/)
    assert.doesNotMatch(container.textContent, /No upcoming work/)
  } finally {
    await act(() => root.unmount())
    container.remove()
  }
})
