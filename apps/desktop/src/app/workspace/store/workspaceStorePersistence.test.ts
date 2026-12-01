import assert from 'node:assert/strict'
import { beforeEach, test } from 'node:test'

import { emptyNavigation } from '../../../lib/app-routes/parseShared.ts'
import { restorePersistedTab, serializeWorkspace } from '../../workspacePersistence.ts'
import {
  createWorkspaceTab,
  createWorkspaceTabFromNavigation,
  navigationSnapshot,
  retargetWorkspaceTabToNavigation,
  withBrowserProfile,
} from '../../workspaceTabFactory.ts'
import {
  LEGACY_WORKSPACE_TABS_STORAGE_KEY,
  NO_SESSION_TAB_BUCKET_KEY,
  WORKSPACE_PROFILE_TABS_STORAGE_KEY,
  WORKSPACE_TABS_STORAGE_KEY,
} from '../../workspaceTabState.ts'

import { createWorkspaceStore } from './workspaceStore.ts'
import {
  hydrateWorkspaceState,
  persistWorkspaceStore,
  serializeWorkspaceBuckets,
} from './workspaceStorePersistence.ts'

import type { PersistedWorkspaceBySession } from '../../workspacePersistence'

const TEAM = 'cccccccccccccccccccccccc'
const storage = new Map<string, string>()

Object.assign(globalThis, {
  window: globalThis,
  localStorage: {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
  },
})

beforeEach(() => storage.clear())

function persistedStrip(count: number, activeIndex: number) {
  const tabs = Array.from({ length: count }, () => ({
    ...createWorkspaceTab(TEAM),
    active: 'team.monitoring',
  }))
  const persisted = serializeWorkspace(tabs, tabs[activeIndex].id)

  assert.ok(persisted)

  return persisted
}

test('hydrates each session’s strip with its active tab and a closed dock', () => {
  const state = hydrateWorkspaceState({ 'session-a': persistedStrip(3, 1) })
  const bucket = state.buckets['session-a']

  assert.equal(bucket.tabs.length, 3)
  assert.equal(bucket.activeTabId, bucket.tabs[1].id)
  assert.equal(bucket.dockOpen, false)
})

test('adopts the pre-per-session strip as the no-session bucket', () => {
  storage.set(LEGACY_WORKSPACE_TABS_STORAGE_KEY, JSON.stringify(persistedStrip(2, 0)))

  const state = hydrateWorkspaceState()

  assert.deepEqual(Object.keys(state.buckets), [NO_SESSION_TAB_BUCKET_KEY])
  assert.equal(state.buckets[NO_SESSION_TAB_BUCKET_KEY].tabs.length, 2)
})

test('upgrades a restored legacy Connectors launcher tab to a New Tab', () => {
  const launcher = { ...createWorkspaceTab(TEAM), active: 'team.integrations' }
  const persisted = serializeWorkspace(
    [{ ...launcher, navHistory: [{ ...launcher.navHistory[0], active: 'team.integrations' }] }],
    launcher.id,
  )

  assert.ok(persisted)
  const state = hydrateWorkspaceState({ s: persisted })

  assert.equal(state.buckets.s.tabs[0].active, 'team.new-tab')
})

test('restores a tab saved on Connectors on the agent home, its history included', () => {
  const tab = createWorkspaceTab(TEAM)
  const connectors = emptyNavigation({ kind: 'team', teamId: TEAM }, 'team.integrations', {
    connectorDetail: { provider: 'aws', connectorId: 'c-1', name: 'AWS' },
  })
  const state = hydrateWorkspaceState({
    s: {
      tabs: [
        {
          navHistory: [{ ...tab.navHistory[0], active: 'team.architecture' }, connectors],
          navHistoryIndex: 1,
        },
        { navHistory: [{ ...tab.navHistory[0], active: 'team.accounts' }], navHistoryIndex: 0 },
      ],
      activeIndex: 0,
    },
  })
  const [detail, legacy] = state.buckets.s.tabs

  assert.equal(detail.active, 'team.agent')
  assert.equal(detail.connectorDetail, null)
  assert.deepEqual(
    detail.navHistory.map((page) => page.active),
    ['team.architecture', 'team.agent'],
  )
  assert.equal(legacy.active, 'team.agent')
})

test('restores a Cost Management tab as Dashboards with its open dashboard', () => {
  const tab = createWorkspaceTab(TEAM)
  const legacySnapshot = {
    ...tab.navHistory[0],
    active: 'team.cost-management',
    costDashboard: { dashboardId: 'dash-1', dashboardName: 'AWS spend' },
  }
  const state = hydrateWorkspaceState({
    s: {
      tabs: [
        { navHistory: [legacySnapshot], navHistoryIndex: 0, title: 'AWS spend' },
        { navHistory: [{ ...legacySnapshot, costDashboard: null }], title: 'Cost Management' },
      ] as PersistedWorkspaceBySession[string]['tabs'],
      activeIndex: 0,
    },
  })
  const [open, list] = state.buckets.s.tabs

  assert.equal(open.active, 'team.dashboards')
  assert.deepEqual(open.cerinDashboard, { dashboardId: 'dash-1', dashboardName: 'AWS spend' })
  assert.equal(open.navHistory[0].active, 'team.dashboards')
  assert.equal(open.restoredTitle, 'AWS spend')
  assert.equal(list.active, 'team.dashboards')
  assert.equal(list.cerinDashboard, null)
  assert.equal(list.restoredTitle, 'Dashboards')
})

test('writes every resident session and skips churn that does not change navigation', () => {
  const writes: PersistedWorkspaceBySession[] = []
  const store = createWorkspaceStore(hydrateWorkspaceState({ 'session-a': persistedStrip(1, 0) }))
  const stop = persistWorkspaceStore(
    store,
    () => ({}),
    (bySession) => writes.push(bySession),
  )

  assert.equal(writes.length, 1)
  store.actions.selectSession('session-a')
  store.actions.updateActiveTab((tab) => ({ ...tab, pollTick: tab.pollTick + 1 }))
  assert.equal(writes.length, 1)

  store.actions.updateActiveTab((tab) => ({ ...tab, active: 'team.architecture' }))
  assert.equal(writes.length, 2)
  assert.deepEqual(writes[1], serializeWorkspaceBuckets(store.getState().buckets))
  stop()
})

test('panes and windows each write only the docks they changed', () => {
  let disk: PersistedWorkspaceBySession = {
    'session-a': persistedStrip(1, 0),
    'session-b': persistedStrip(1, 0),
  }
  const read = () => ({ ...disk })
  const write = (bySession: PersistedWorkspaceBySession) => {
    disk = bySession
  }
  // Two panes (or windows) that each hydrated every dock.
  const left = createWorkspaceStore(hydrateWorkspaceState(disk))
  const right = createWorkspaceStore(hydrateWorkspaceState(disk))
  const stops = [
    persistWorkspaceStore(left, read, write),
    persistWorkspaceStore(right, read, write),
  ]

  left.actions.selectSession('session-a')
  left.actions.updateActiveTab((tab) => ({ ...tab, active: 'team.architecture' }))
  right.actions.selectSession('session-b')
  right.actions.updateActiveTab((tab) => ({ ...tab, active: 'team.browser' }))

  const reloaded = hydrateWorkspaceState(disk)

  assert.equal(reloaded.buckets['session-a'].tabs[0].active, 'team.architecture')
  assert.equal(reloaded.buckets['session-b'].tabs[0].active, 'team.browser')

  // A pane that closes its last tab in a dock removes that dock only.
  right.actions.closeTab(right.getState().buckets['session-b'].tabs[0].id)
  assert.equal(disk['session-b'], undefined)
  assert.ok(disk['session-a'])
  for (const stop of stops) stop()
})

test('round-trips through the per-session storage key', () => {
  const store = createWorkspaceStore(hydrateWorkspaceState({ 'session-a': persistedStrip(2, 1) }))
  const stop = persistWorkspaceStore(store)

  stop()
  assert.ok(storage.has(WORKSPACE_TABS_STORAGE_KEY))
  const reloaded = hydrateWorkspaceState()

  assert.equal(reloaded.buckets['session-a'].tabs.length, 2)
  assert.equal(reloaded.buckets['session-a'].activeTabId, reloaded.buckets['session-a'].tabs[1].id)
})

const desktopTab = (options: { filter?: string; browserUrl?: string }) =>
  createWorkspaceTabFromNavigation(
    emptyNavigation({ kind: 'team', teamId: TEAM }, 'team.desktop', options),
  )

test('only a Box desktop tab restores; a targetless or bare-display one is dropped', () => {
  // Before desktops named their Box, a Box desktop held only its expiring link.
  const tabs = [
    desktopTab({ browserUrl: 'https://box.example/stream?token=old' }),
    desktopTab({ filter: 'box-device-1' }),
    desktopTab({ filter: '3' }),
  ]
  const persisted = serializeWorkspace(tabs, tabs[0].id)

  assert.ok(persisted)
  const bucket = hydrateWorkspaceState({ 'session-a': persisted }).buckets['session-a']

  // A session's display comes back as its conversation's own tab, from the snapshot.
  assert.deepEqual(
    bucket.tabs.map((tab) => tab.filter),
    ['box-device-1'],
  )
  assert.equal(bucket.activeTabId, bucket.tabs[0].id)
})

test('a targetless desktop in a tab’s history is dropped and the current page kept', () => {
  const persisted = serializeWorkspace([desktopTab({ filter: 'box-device-1' })], null)

  assert.ok(persisted)
  const [entry] = persisted.tabs
  const target = entry.navHistory[0]

  entry.navHistory = [{ ...target, filter: '' }, target]
  entry.navHistoryIndex = 1
  const restored = hydrateWorkspaceState({ 'session-a': persisted }).buckets['session-a'].tabs[0]

  assert.equal(restored.filter, 'box-device-1')
  assert.equal(restored.navHistory.length, 1)
  assert.equal(restored.navHistoryIndex, 0)
})

const browserTab = (url: string, browserProfileId?: string) => ({
  ...createWorkspaceTabFromNavigation(
    emptyNavigation({ kind: 'team', teamId: TEAM }, 'team.browser', { browserUrl: url }),
  ),
  ...(browserProfileId && { browserProfileId }),
})

test('profile tabs keep their place and profile; the v2 key stays Default-only', () => {
  const tabs = [
    browserTab('https://a.example/'),
    browserTab('https://b.example/', 'work'),
    browserTab('https://c.example/'),
  ]
  const persisted = serializeWorkspace(tabs, tabs[1].id)

  assert.ok(persisted)
  persistWorkspaceStore(createWorkspaceStore(hydrateWorkspaceState({ 'session-a': persisted })))()
  const v2 = JSON.parse(
    storage.get(WORKSPACE_TABS_STORAGE_KEY) ?? '{}',
  ) as PersistedWorkspaceBySession

  // A build before profiles reads only v2, so it never sees the Work tab to open it in Default.
  assert.deepEqual(
    v2['session-a'].tabs.map((tab) => tab.browserProfileId ?? 'default'),
    ['default', 'default'],
  )
  assert.equal(v2['session-a'].activeIndex, 0)
  const bucket = hydrateWorkspaceState().buckets['session-a']

  assert.deepEqual(
    bucket.tabs.map((tab) => [tab.browserUrl, tab.browserProfileId]),
    [
      ['https://a.example/', undefined],
      ['https://b.example/', 'work'],
      ['https://c.example/', undefined],
    ],
  )
  assert.equal(bucket.activeTabId, bucket.tabs[1].id)
})

test('a strip of only profile tabs is left out of v2 and still restores', () => {
  const tabs = [browserTab('https://b.example/', 'work')]
  const persisted = serializeWorkspace(tabs, tabs[0].id)

  assert.ok(persisted)
  persistWorkspaceStore(createWorkspaceStore(hydrateWorkspaceState({ 'session-a': persisted })))()
  assert.deepEqual(JSON.parse(storage.get(WORKSPACE_TABS_STORAGE_KEY) ?? ''), {})
  assert.equal(hydrateWorkspaceState().buckets['session-a'].tabs[0].browserProfileId, 'work')
})

test('a malformed profile entry is dropped, never reopened in Default', () => {
  const persisted = serializeWorkspace([browserTab('https://a.example/')], null)

  assert.ok(persisted)
  storage.set(WORKSPACE_TABS_STORAGE_KEY, JSON.stringify({ 'session-a': persisted }))
  const [entry] = persisted.tabs
  const bad = [
    { index: 0, tab: { ...entry } },
    { index: 0, tab: { ...entry, browserProfileId: '' } },
    { index: -1, tab: { ...entry, browserProfileId: 'work' } },
    { index: 0, tab: null },
    null,
  ]

  for (const raw of [
    'not json',
    JSON.stringify({ version: 2, buckets: { 'session-a': { activeIndex: 0, tabs: [] } } }),
    JSON.stringify({ version: 1, buckets: { 'session-a': null, 'session-b': { tabs: bad } } }),
  ]) {
    storage.set(WORKSPACE_PROFILE_TABS_STORAGE_KEY, raw)
    const state = hydrateWorkspaceState()

    assert.deepEqual(Object.keys(state.buckets), ['session-a'])
    assert.deepEqual(
      state.buckets['session-a'].tabs.map((tab) => tab.browserProfileId),
      [undefined],
    )
  }
})

test('a restored tab keeps a profile that may no longer exist; Default is stored as absent', () => {
  const [entry] = serializeWorkspace([browserTab('https://a.example/')], null)?.tabs ?? []

  assert.equal(
    restorePersistedTab({ ...entry, browserProfileId: 'gone' })?.browserProfileId,
    'gone',
  )
  assert.equal(
    restorePersistedTab({ ...entry, browserProfileId: 'default' })?.browserProfileId,
    undefined,
  )
})

/** v2 as an older build reads it: every address any tab, or its Back, can reopen in Default. */
function v2Addresses(): (string | undefined)[] {
  const v2 = JSON.parse(
    storage.get(WORKSPACE_TABS_STORAGE_KEY) ?? '{}',
  ) as PersistedWorkspaceBySession

  return Object.values(v2).flatMap((bucket) =>
    bucket.tabs.flatMap((tab) => tab.navHistory.map((entry) => entry.browserUrl)),
  )
}

test('a Work tab gone to a non-browser page keeps its Work Back out of v2, and restores it', () => {
  const work = browserTab('http://localhost:3000/work', 'work')
  const files = retargetWorkspaceTabToNavigation(
    work,
    emptyNavigation({ kind: 'team', teamId: TEAM }, 'team.files'),
  )
  const tab = {
    ...files,
    navHistory: [navigationSnapshot(work), navigationSnapshot(files)],
    navHistoryIndex: 1,
  }
  const persisted = serializeWorkspace([tab], tab.id)

  assert.ok(persisted)
  persistWorkspaceStore(createWorkspaceStore(hydrateWorkspaceState({ 'session-a': persisted })))()
  assert.ok(!v2Addresses().includes('http://localhost:3000/work'))
  const [restored] = hydrateWorkspaceState().buckets['session-a'].tabs

  assert.equal(restored.browserProfileId, 'work')
  assert.equal(restored.active, 'team.files')
  assert.equal(restored.navHistory[0]?.browserUrl, 'http://localhost:3000/work')
})

test('a tab moved from Work to Default brings none of its Work Back into v2', () => {
  const first = browserTab('http://localhost:3000/work', 'work')
  const second = browserTab('http://localhost:3000/shared', 'work')
  const tab = withBrowserProfile(
    {
      ...second,
      navHistory: [navigationSnapshot(first), navigationSnapshot(second)],
      navHistoryIndex: 1,
    },
    'default',
  )
  const persisted = serializeWorkspace([tab], tab.id)

  assert.ok(persisted)
  persistWorkspaceStore(createWorkspaceStore(hydrateWorkspaceState({ 'session-a': persisted })))()
  assert.deepEqual(v2Addresses(), ['http://localhost:3000/shared'])
})
