import assert from 'node:assert/strict'

import { test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { HomeSourceTarget } from './businessHomeSources.ts'
import type { useBusinessHome } from './useBusinessHome.ts'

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
const { HomeDetails } = await import('./businessHomeDetails.tsx')
const { homeSources } = await import('./businessHomeSources.ts')
const { createRoot } = await import('react-dom/client')

const answered = <T,>(data: T) => ({
  data,
  isError: false,
  isPending: false,
  dataUpdatedAt: Date.now(),
})

test('a failed calendar account reads as a failed check, never as a sign-in problem', async () => {
  const sources = homeSources({
    now: Date.now(),
    dashboards: answered([]),
    details: [],
    accounts: [],
    servers: [],
    connectors: answered({}),
    monitoring: answered({ rows: [], providerErrors: [] }),
    calendar: answered({
      sources: [
        { id: 'own', account: 'owner@example.com', state: 'failed', checkedAt: null, events: [] },
      ],
      hasMoreAccounts: false,
    }),
    triggers: answered([]),
    sessions: answered([]),
    inbox: answered([]),
    activity: answered({}),
  })
  const feed = {
    connectors: answered({}),
    personal: answered([]),
    activity: answered(undefined),
  } as unknown as ReturnType<typeof useBusinessHome>
  const container = dom.document.createElement('div') as unknown as HTMLElement

  dom.document.body.append(container as never)
  const root = createRoot(container)
  const targets: HomeSourceTarget[] = []

  try {
    await act(() =>
      root.render(
        createElement(HomeDetails, {
          feed,
          sources,
          activeDays: [],
          teamId: 'team',
          detail: { kind: 'sources' },
          onClose: () => {},
          onOpenConnectors: () => {},
          onTarget: (target: HomeSourceTarget) => targets.push(target),
        }),
      ),
    )
    const rows = [
      ...dom.document.body.querySelectorAll('.business-home-source[data-kind="calendar-account"]'),
    ]

    // Listed once under Needs attention and once in its group, both as a generic failure.
    assert.equal(rows.length, 2)
    for (const row of rows) {
      assert.match(row.textContent, /owner@example\.com.*Check failed/)
      assert.doesNotMatch(row.textContent, /sign[- ]?in|auth|password|expired/i)
    }
    // The recovery destination is kept.
    const open = rows[0].querySelector('button') as unknown as HTMLButtonElement

    await act(() => open.click())
    assert.deepEqual(targets, [{ kind: 'connectors' }])
  } finally {
    await act(() => root.unmount())
    container.remove()
  }
})
