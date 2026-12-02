import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { createElement } from 'react'

import type { CerinDashboardDetail, DashboardPanel } from '../schema'

let reportedAt = '2026-12-01T12:00:00.000Z'
const gets: string[] = []

function detail(): CerinDashboardDetail {
  const panel = {
    id: 'p1',
    title: 'Mentions',
    kind: 'status_list',
    sourceMode: 'agent',
    currentSnapshot: { requestedAt: reportedAt, status: 'succeeded' },
  } as unknown as DashboardPanel

  return { dashboard: { id: 'd1', layout: [] }, panels: [panel] } as unknown as CerinDashboardDetail
}

mock.module('../../api', () => ({
  api: {
    dashboardsList: async () => [{ id: 'd1', name: 'Social' }],
    dashboardsGet: async (_team: string, id: string) => {
      gets.push(id)

      return detail()
    },
  },
}))
mock.module('../../components/ui/toast', () => ({ toast: { apiError: () => {} } }))

const { useDashboardData } = await import('./useDashboardData')

test('a refresh re-reads the open page quietly, and a Bot report ends its "updating" state', async () => {
  const { Window } = await import('happy-dom')
  const dom = new Window()
  const values = { window: dom, document: dom.document, IS_REACT_ACT_ENVIRONMENT: true }
  const original = Object.keys(values).map(
    (key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)] as const,
  )

  for (const [key, value] of Object.entries(values))
    Object.defineProperty(globalThis, key, { configurable: true, value })
  const { act } = await import('react')
  const { createRoot } = await import('react-dom/client')
  const root = createRoot(dom.document.createElement('div') as unknown as HTMLElement)
  const hook: { current?: ReturnType<typeof useDashboardData> } = {}
  const loadingFlags: boolean[] = []
  // Stable like the view's own callback; a new one each render reloads the list.
  const onLoading = (v: boolean) => {
    loadingFlags.push(v)
  }
  const Harness = ({ refreshKey }: { refreshKey: number }) => {
    hook.current = useDashboardData({
      teamId: 't1',
      refreshKey,
      selectedId: 'd1',
      onLoading,
    })

    return null
  }
  const settle = () => act(async () => new Promise((resolve) => setTimeout(resolve, 0)))

  try {
    await act(async () => root.render(createElement(Harness, { refreshKey: 0 })))
    await settle()
    assert.equal(gets.length, 1)
    const panel = hook.current?.detail?.panels[0]

    assert.ok(panel)
    await act(async () => hook.current?.markAgentPanelPending(panel))
    assert.deepEqual([...(hook.current?.pendingAgentPanels ?? [])], ['p1'])

    // The Bot has not reported yet: the refresh reads the page without a spinner.
    const flagsBefore = loadingFlags.length

    await act(async () => root.render(createElement(Harness, { refreshKey: 1 })))
    await settle()
    assert.equal(gets.length, 2)
    assert.ok(!loadingFlags.slice(flagsBefore).includes(true))
    assert.deepEqual([...(hook.current?.pendingAgentPanels ?? [])], ['p1'])

    reportedAt = '2026-12-01T12:05:00.000Z'
    await act(async () => root.render(createElement(Harness, { refreshKey: 2 })))
    await settle()
    assert.equal(hook.current?.detail?.panels[0].currentSnapshot?.requestedAt, reportedAt)
    assert.equal(hook.current?.pendingAgentPanels.size, 0)
  } finally {
    await act(async () => root.unmount())
    await dom.happyDOM.close()
    for (const [key, descriptor] of original) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor)
      else Reflect.deleteProperty(globalThis, key)
    }
  }
})
