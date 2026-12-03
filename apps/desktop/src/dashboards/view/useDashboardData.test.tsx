import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { createElement } from 'react'

import type { CerinDashboard, CerinDashboardDetail, DashboardPanel } from '../schema'
import type { act as reactAct } from 'react'
import type { Root } from 'react-dom/client'

let reportedAt = '2026-12-01T12:00:00.000Z'
const gets: string[] = []
let listDashboards = async (): Promise<CerinDashboard[]> =>
  [{ id: 'd1', name: 'Social' }] as unknown as CerinDashboard[]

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
    dashboardsList: () => listDashboards(),
    dashboardsGet: async (_team: string, id: string) => {
      gets.push(id)

      return detail()
    },
  },
}))
mock.module('../../components/ui/toast', () => ({ toast: { apiError: () => {} } }))

const { useDashboardData } = await import('./useDashboardData')
const { notifyDashboardsChanged } = await import('../dashboardEvents')

async function withDom(run: (env: { act: typeof reactAct; root: Root }) => Promise<void>) {
  const { Window } = await import('happy-dom')
  const dom = new Window()
  const values = {
    window: dom,
    document: dom.document,
    CustomEvent: dom.CustomEvent,
    IS_REACT_ACT_ENVIRONMENT: true,
  }
  const original = Object.keys(values).map(
    (key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)] as const,
  )

  for (const [key, value] of Object.entries(values))
    Object.defineProperty(globalThis, key, { configurable: true, value })
  const { act } = await import('react')
  const { createRoot } = await import('react-dom/client')
  const root = createRoot(dom.document.createElement('div') as unknown as HTMLElement)

  try {
    await run({ act, root })
  } finally {
    await act(async () => root.unmount())
    await dom.happyDOM.close()
    for (const [key, descriptor] of original) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor)
      else Reflect.deleteProperty(globalThis, key)
    }
  }
}

const settle = (act: typeof reactAct) =>
  act(async () => new Promise((resolve) => setTimeout(resolve, 0)))

test('a refresh re-reads the open page quietly, and a Bot report ends its "updating" state', () =>
  withDom(async ({ act, root }) => {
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

    await act(async () => root.render(createElement(Harness, { refreshKey: 0 })))
    await settle(act)
    assert.equal(gets.length, 1)
    const panel = hook.current?.detail?.panels[0]

    assert.ok(panel)
    await act(async () => hook.current?.markAgentPanelPending(panel))
    assert.deepEqual([...(hook.current?.pendingAgentPanels ?? [])], ['p1'])

    // The Bot has not reported yet: the refresh reads the page without a spinner.
    const flagsBefore = loadingFlags.length

    await act(async () => root.render(createElement(Harness, { refreshKey: 1 })))
    await settle(act)
    assert.equal(gets.length, 2)
    assert.ok(!loadingFlags.slice(flagsBefore).includes(true))
    assert.deepEqual([...(hook.current?.pendingAgentPanels ?? [])], ['p1'])

    reportedAt = '2026-12-01T12:05:00.000Z'
    await act(async () => root.render(createElement(Harness, { refreshKey: 2 })))
    await settle(act)
    assert.equal(hook.current?.detail?.panels[0].currentSnapshot?.requestedAt, reportedAt)
    assert.equal(hook.current?.pendingAgentPanels.size, 0)
  }))

test('an older list response never overwrites a newer refresh from a dashboards-changed event', () =>
  withDom(async ({ act, root }) => {
    const old = [{ id: 'd1', name: 'Social' }] as unknown as CerinDashboard[]
    const fresh = [...old, { id: 'd2', name: 'Growth' }] as unknown as CerinDashboard[]
    let resolveInitial!: (list: CerinDashboard[]) => void

    listDashboards = () =>
      new Promise((resolve) => {
        resolveInitial = resolve
      })
    const hook: { current?: ReturnType<typeof useDashboardData> } = {}
    const loadingFlags: boolean[] = []
    const onLoading = (v: boolean) => {
      loadingFlags.push(v)
    }
    const Harness = () => {
      hook.current = useDashboardData({ teamId: 't1', refreshKey: 0, selectedId: null, onLoading })

      return null
    }

    await act(async () => root.render(createElement(Harness)))
    listDashboards = async () => fresh
    await act(async () => notifyDashboardsChanged('t1'))
    await settle(act)
    assert.deepEqual(hook.current?.dashboards, fresh)
    assert.equal(loadingFlags.at(-1), false)

    await act(async () => resolveInitial(old))
    await settle(act)
    assert.deepEqual(hook.current?.dashboards, fresh)
    assert.equal(hook.current?.loading, false)
  }))
