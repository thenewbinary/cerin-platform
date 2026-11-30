import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { HomeSourceTarget } from './businessHomeSources.ts'
import type { useBusinessHome } from './useBusinessHome.ts'
import type { WorkspaceState } from '../../app/workspace/store/workspaceState.ts'
import type { WorkspaceTabState } from '../../app/workspaceTabState.ts'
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
// The page's element is inspected for its bound callbacks; Home itself is not mounted here.
mock.module('./MorningPaperView.tsx', () => ({ MorningPaperView: () => null }))
const { renderTeamMorningPaperPage } =
  await import('../../app/scopeContent/teamMorningPaperPage.tsx')
const { createWorkspaceTab } = await import('../../app/workspaceTabFactory.ts')
const { createWorkspaceState, selectMainPageTab } =
  await import('../../app/workspace/store/workspaceState.ts')
const { createWorkspaceStore } = await import('../../app/workspace/store/workspaceStore.ts')
const { HomeBusiness } = await import('./businessHomeCharts.tsx')
const { HomeDetails } = await import('./businessHomeDetails.tsx')
const { homeOpenTarget, homeSources } = await import('./businessHomeSources.ts')
const { createRoot } = await import('react-dom/client')

const TEAM = 'aaaaaaaaaaaaaaaaaaaaaaaa'

type HomeProps = {
  onOpenConnectors: () => void
  onOpenDashboard: (id?: string, name?: string) => void
  onOpenHetznerAccount?: (accountId: string) => void
  onOpenMonitoring?: () => void
}

/** Home open as a main page in a real workspace store, with the page's actual bindings. */
function openHome() {
  let seq = 0
  const createTab = (teamId: string): WorkspaceTabState => ({
    ...createWorkspaceTab(teamId),
    id: `tab-${String(++seq)}`,
  })
  const store = createWorkspaceStore(createWorkspaceState(), { createTab })
  const { actions } = store

  actions.retainTeams([TEAM], TEAM)
  actions.openMainPage(TEAM, (tab) => ({ ...tab, active: 'team.morning-paper' }))
  const exits: string[] = []
  const ctx = {
    scope: { kind: 'team', teamId: TEAM },
    active: 'team.morning-paper',
    currentUserId: 'user-1',
    teamName: 'Team',
    renderPage: (_key: string, _title: string, _icon: unknown, element: ReactElement) => element,
    // What useTabViewSetters.onSelectActive does to the tab.
    onSelectActive: (key: string) =>
      actions.updateActiveTab((tab) => ({ ...tab, active: key, target: null })),
    // What useTabConnectorActions.onExitToConnectors does: the team root, New Bot.
    onExitToConnectors: () => {
      exits.push('exit')
      actions.updateActiveTab((tab) => ({ ...tab, active: 'team.agent' }))
    },
    onOpenHetznerAccount: () => {},
    onOpenConversation: () => {},
    onOpenAgentChat: () => {},
    setCerinDashboard: () => {},
  }
  const element = renderTeamMorningPaperPage(ctx as never) as ReactElement<HomeProps>

  return { store, actions, ctx, props: element.props, exits }
}

/** Connectors opened as its dialog over Home: Home stays the page, nothing else is created. */
function assertConnectorsOverHome(state: WorkspaceState, exits: string[]) {
  assert.deepEqual(state.connectorsDialog, { detail: null, addIntegrationOpen: false })
  assert.equal(state.mainPageOpen, true)
  assert.equal(selectMainPageTab(state)?.active, 'team.morning-paper')
  assert.notEqual(selectMainPageTab(state)?.active, 'team.agent')
  assert.deepEqual(exits, [])
}

async function mount(element: ReactElement, check: (body: HTMLElement) => Promise<void>) {
  const container = dom.document.createElement('div') as unknown as HTMLElement

  dom.document.body.append(container as never)
  const root = createRoot(container)

  try {
    await act(() => root.render(element))
    await check(dom.document.body as unknown as HTMLElement)
  } finally {
    await act(() => root.unmount())
    container.remove()
  }
}

const answered = <T,>(data: T) => ({ data, isError: false, isPending: false, dataUpdatedAt: 1 })

test('the old binding is the wrong destination: it leaves Home for New Bot', () => {
  const { store, ctx } = openHome()

  // Control: what Home was wired to before. These assertions are what the fix must not do.
  ctx.onExitToConnectors()
  assert.equal(selectMainPageTab(store.getState())?.active, 'team.agent')
  assert.equal(store.getState().connectorsDialog, null)
})

test('Business trends Connectors opens the Connectors dialog over Home', async () => {
  const { store, actions, props, exits } = openHome()
  const feed = {
    dashboards: answered([]),
    details: [],
  } as unknown as ReturnType<typeof useBusinessHome>

  await mount(
    createElement(HomeBusiness, {
      feed,
      period: '30d',
      now: Date.now(),
      onOpenDashboard: props.onOpenDashboard,
      onOpenConnectors: props.onOpenConnectors,
    }),
    async (body) => {
      const button = [...body.querySelectorAll('.business-home-setup button')].find(
        (b) => b.textContent.trim() === 'Connectors',
      ) as HTMLButtonElement

      await act(() => button.click())
    },
  )
  assertConnectorsOverHome(store.getState(), exits)
  // Closing the dialog returns to Home as it was.
  actions.setConnectorsDialog(null)
  assert.equal(store.getState().connectorsDialog, null)
  assert.equal(selectMainPageTab(store.getState())?.active, 'team.morning-paper')
})

test('Sources: a calendar account and Manage connections open the Connectors dialog over Home', async () => {
  for (const control of ['account', 'manage'] as const) {
    const { store, props, exits } = openHome()
    const sources = homeSources({
      now: Date.now(),
      dashboards: answered([]),
      details: [],
      accounts: [],
      servers: [],
      connectors: answered({}),
      monitoring: answered({ rows: [], providerErrors: [] }),
      // A healthy account, as in the rendered report.
      calendar: answered({
        sources: [
          {
            id: 'c',
            account: 'owner@example.com',
            state: 'current',
            checkedAt: new Date().toISOString(),
            events: [],
          },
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

    await mount(
      createElement(HomeDetails, {
        feed,
        sources,
        activeDays: [],
        teamId: TEAM,
        detail: { kind: 'sources' },
        onClose: () => {},
        onOpenConnectors: props.onOpenConnectors,
        // Home's own routing, with the page's bound destinations.
        onTarget: (target: HomeSourceTarget) => homeOpenTarget(target, { period: '30d', ...props }),
      }),
      async (body) => {
        const button = (
          control === 'account'
            ? body.querySelector('button[aria-label="Open owner@example.com"]')
            : [...body.querySelectorAll('.business-home-details > button')].find((b) =>
                /Manage connections/.test(b.textContent),
              )
        ) as HTMLButtonElement

        assert.ok(button, control)
        await act(() => button.click())
      },
    )
    assertConnectorsOverHome(store.getState(), exits)
  }
})

test('the other Home destinations keep their pages', () => {
  const { store, props } = openHome()

  homeOpenTarget({ kind: 'monitoring' }, { period: '30d', ...props })
  assert.equal(selectMainPageTab(store.getState())?.active, 'team.monitoring')
  assert.equal(store.getState().connectorsDialog, null)
})
