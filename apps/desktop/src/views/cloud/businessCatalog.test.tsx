import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createContext, createElement, useContext, useState } from 'react'

import type {
  BusinessConnectorCatalogPage,
  BusinessConnectorCatalogQuery,
  ConnectorCatalogItem,
} from '../../types/business-connectors'
import type { PersonalCredential } from '../../types'
import type { ReactNode } from 'react'

// The DOM exists before any module reads it (i18n picks its locale at import).
const dom = new Window()

for (const [key, value] of Object.entries({
  window: dom,
  document: dom.document,
  navigator: dom.navigator,
  HTMLElement: dom.HTMLElement,
  HTMLInputElement: dom.HTMLInputElement,
  HTMLButtonElement: dom.HTMLButtonElement,
  Element: dom.Element,
  Node: dom.Node,
  KeyboardEvent: dom.KeyboardEvent,
  CSS: { escape: (value: string) => value.replace(/["\\]/g, '\\$&') },
  ResizeObserver: class {
    observe() {}
    disconnect() {}
  },
  matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
  IS_REACT_ACT_ENVIRONMENT: true,
}))
  Object.defineProperty(globalThis, key, { configurable: true, value })

type Read = (teamId: string, query: BusinessConnectorCatalogQuery) => Promise<unknown>

const calls = {
  catalog: [] as BusinessConnectorCatalogQuery[],
  starts: [] as unknown[][],
  toasts: [] as unknown[][],
  tools: [] as (string | null)[],
}
let readTools: (cursor?: string) => Promise<unknown> = (_cursor) => Promise.resolve(null)
let readCatalog: Read = (_teamId, _query) => Promise.resolve(catalogPage([]))
let readCredentials: () => Promise<PersonalCredential[]> = () => Promise.resolve([])

mock.module('../../api', () => ({
  api: {
    atlasListConnectorCatalog: (teamId: string, query: BusinessConnectorCatalogQuery) => {
      calls.catalog.push(query)

      return readCatalog(teamId, query)
    },
    atlasListPersonalCredentials: () => readCredentials(),
    atlasGetTeamGoogleClient: () => Promise.resolve({ clientId: 'x', composio: true }),
    atlasStartPersonalCredential: (...args: unknown[]) => {
      calls.starts.push(args)

      return Promise.resolve({ authorizeUrl: 'https://connect.test/link', state: 'st-1' })
    },
    appOpenExternal: () => Promise.resolve(),
    atlasListTeamConnectors: () => Promise.resolve({ sharing: {} }),
    atlasListTeams: () => Promise.resolve([{ id: 'team-1', name: 'Team' }]),
    atlasListConnectorTools: (_teamId: string, _provider: string, cursor?: string) => {
      calls.tools.push(cursor ?? null)

      return readTools(cursor)
    },
    atlasDeletePersonalCredential: () => Promise.resolve(),
  },
}))
mock.module('../../components/ui/toast', () => ({
  toast: {
    apiError: (...args: unknown[]) => calls.toasts.push(['apiError', ...args]),
    error: (...args: unknown[]) => calls.toasts.push(['error', ...args]),
    success: (...args: unknown[]) => calls.toasts.push(['success', ...args]),
  },
}))
mock.module('../../hooks/useTeamRole', () => ({ useTeamRole: () => 'MEMBER' }))

// Base UI's combobox does not render in happy-dom: these keep the props the search passes.
const ComboState = createContext<{ open: boolean; setOpen: (open: boolean) => void }>({
  open: false,
  setOpen: () => {},
})

mock.module('../../components/ui/combobox', () => ({
  Combobox: ({
    open,
    onOpenChange,
    children,
  }: {
    open: boolean
    onOpenChange: (open: boolean) => void
    children: ReactNode
  }) => createElement(ComboState.Provider, { value: { open, setOpen: onOpenChange } }, children),
  ComboboxInput: (props: Record<string, unknown>) => {
    const { open } = useContext(ComboState)

    return createElement('input', {
      'aria-label': props['aria-label'],
      'aria-expanded': open,
      onFocus: props.onFocus,
      onKeyDown: props.onKeyDown,
    })
  },
  ComboboxContent: ({ children }: { children: ReactNode }) => {
    const { open } = useContext(ComboState)

    return open ? createElement('div', { role: 'listbox' }, children) : null
  },
  ComboboxEmpty: ({ children }: { children: ReactNode }) => createElement('div', null, children),
  ComboboxList: () => null,
  ComboboxItem: () => null,
}))

const { QueryClient, QueryClientProvider } = await import('@tanstack/react-query')
const { createRoot } = await import('react-dom/client')
const { BusinessGroups, BusinessResults } = await import('./business-catalog')
const { BusinessRow } = await import('./business-catalog-rows')
const { useCatalogPages } = await import('./business-catalog-hooks')
const { PersonalAccountManager } = await import('./personal-account-manager')
const { ConnectorSearch } = await import('./connector-search')
const { IntegrationCatalog } = await import('./team-home-table')
const { ConnectorHeaderContext } = await import('./connector-header')
const { ConnectorServiceDetail } = await import('./ConnectorServiceDetail')

function entry(over: Partial<ConnectorCatalogItem> = {}): ConnectorCatalogItem {
  const toolkit = over.toolkit ?? 'quickbooks'

  return {
    providerId: `composio:${toolkit}`,
    toolkit,
    source: 'composio',
    ownership: 'personal',
    displayName: 'QuickBooks',
    description: 'Books for small businesses.',
    group: 'accounting',
    status: 'available',
    statusReasonCode: null,
    statusDetail: null,
    connect: {
      mode: 'managed_oauth',
      action: 'connect',
      conditional: false,
      canAddAnother: false,
      setupUrl: null,
    },
    connectedAccounts: [],
    rank: 1,
    iconKey: null,
    ...over,
  }
}

function catalogPage(
  entries: ConnectorCatalogItem[],
  over: Partial<BusinessConnectorCatalogPage> = {},
): BusinessConnectorCatalogPage {
  return {
    enabled: true,
    scope: 'business',
    entries,
    groups: [],
    nextCursor: null,
    stale: false,
    revision: 'r1',
    ...over,
  }
}

const atlasError = (code: string, message: string) =>
  new Error(`__ATLAS_API_ERROR__${JSON.stringify({ code, message })}`)

async function mount(node: ReactNode) {
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })

  await act(async () => {
    root.render(createElement(QueryClientProvider, { client }, node))
  })
  const settle = () =>
    act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 5))
    })

  await settle()

  return {
    container: container as unknown as HTMLElement,
    settle,
    unmount: () => act(() => root.unmount()),
  }
}

const buttons = (container: HTMLElement) =>
  [...container.querySelectorAll('button')] as HTMLButtonElement[]
const byText = (container: HTMLElement, text: string) =>
  buttons(container).find((button) => button.textContent?.trim() === text)

function reset() {
  calls.catalog = []
  calls.starts = []
  calls.toasts = []
  calls.tools = []
  readCatalog = () => Promise.resolve(catalogPage([]))
  readCredentials = () => Promise.resolve([])
}

/** BusinessGroups with its own page sequence, as the catalog page wires it. */
function Groups({ onOpen = () => {} }: { onOpen?: (entry: ConnectorCatalogItem) => void }) {
  const browse = useCatalogPages('team-1', { q: '', scope: 'business', group: null }, true, false)
  const [expanded, setExpanded] = useState<Set<'finance' | 'accounting'>>(new Set())

  return createElement(BusinessGroups, {
    teamId: 'team-1',
    browse,
    hidden: () => false,
    expanded,
    onExpandedChange: (group: 'finance' | 'accounting', open: boolean) =>
      setExpanded((current) => {
        const next = new Set(current)

        if (open) next.add(group)
        else next.delete(group)

        return next
      }),
    onOpen,
  })
}

test('a catalog row is one button whose name, state and action are what it announces', async () => {
  reset()
  const opened: string[] = []
  const setup = entry({
    toolkit: 'mercury_mcp',
    displayName: 'Mercury',
    status: 'setup_required',
    statusReasonCode: 'dcr_not_smoke_tested',
    connect: { ...entry().connect, mode: 'dcr_oauth', action: 'details' },
  })
  const view = await mount(
    createElement(BusinessRow, {
      teamId: 'team-1',
      entry: setup,
      onOpen: (item: ConnectorCatalogItem) => opened.push(item.providerId),
    }),
  )
  const [row] = buttons(view.container)
  const describedBy = (row.getAttribute('aria-describedby') ?? '').split(' ')
  const text = (id: string) => view.container.querySelector(`[id="${id}"]`)?.textContent

  assert.equal(buttons(view.container).length, 1)
  assert.equal(text(row.getAttribute('aria-labelledby') ?? ''), 'Mercury')
  assert.deepEqual(describedBy.map(text), ['Setup required', 'Details'])
  // No raw id, toolkit slug or auth mode reaches the screen.
  assert.doesNotMatch(view.container.textContent ?? '', /composio|mercury_mcp|dcr|oauth/i)

  await act(async () => row.click())
  assert.deepEqual(opened, ['composio:mercury_mcp'])
  // Opening it is not connecting it.
  assert.deepEqual(calls.starts, [])
  await view.unmount()
})

test('a group with only services that need setup stays reachable through Show all', async () => {
  reset()
  readCatalog = (_team, query) =>
    Promise.resolve(
      query.group === 'finance'
        ? catalogPage(
            [
              entry({
                toolkit: 'plaid',
                displayName: 'Plaid',
                group: 'finance',
                status: 'setup_required',
              }),
            ],
            { nextCursor: 'finance-more' },
          )
        : catalogPage([entry()], {
            groups: [
              { id: 'accounting', count: 1 },
              { id: 'finance', count: 30 },
            ],
            nextCursor: 'more',
          }),
    )
  const view = await mount(createElement(Groups))

  await view.settle()
  // The global first page, plus the finance group's own first page because the global page
  // carried nothing for it; neither next cursor is drained.
  assert.deepEqual(calls.catalog, [
    { scope: 'business', limit: 24 },
    { scope: 'business', group: 'finance', limit: 24 },
  ])
  const headings = [...view.container.querySelectorAll('h2')].map((h) => h.textContent)

  // Canonical group order, whatever order the facets arrive in.
  assert.deepEqual(headings, ['Finance & payments', 'Accounting'])
  // With nothing connectable in the group, its setup-only service previews as it is.
  assert.match(view.container.textContent ?? '', /Plaid/)
  const showAll = buttons(view.container).filter((b) => b.textContent === 'Show all')

  assert.ok(showAll.length >= 1)
  const finance = showAll[0]

  assert.equal(finance.getAttribute('aria-expanded'), 'false')
  assert.ok(view.container.querySelector(`[id="${finance.getAttribute('aria-controls')}"]`))
  await act(async () => finance.click())
  await view.settle()
  // Show all reuses the group page already read: no second read of the same page.
  assert.match(view.container.textContent ?? '', /Plaid/)
  assert.equal(finance.getAttribute('aria-expanded'), 'true')
  assert.equal(finance.textContent, 'Show less')
  assert.equal(calls.catalog.length, 2)
  // The group's further pages wait for Load more.
  assert.ok(byText(view.container, 'Load more'))
  await view.unmount()
})

test('a failed first page offers Retry, never "no matches", and recovers', async () => {
  reset()
  let fail = true

  readCatalog = () =>
    fail
      ? Promise.reject(atlasError('catalog_unavailable', 'The catalog could not be read.'))
      : Promise.resolve(catalogPage([entry()], { groups: [{ id: 'accounting', count: 1 }] }))
  const view = await mount(createElement(Groups))
  const retry = byText(view.container, 'Retry')

  assert.ok(retry)
  assert.doesNotMatch(view.container.textContent ?? '', /No connectors match/)
  assert.equal(calls.toasts.filter((t) => t[1] === 'Could not load business connectors').length, 1)
  fail = false
  await act(async () => retry?.click())
  await view.settle()
  assert.match(view.container.textContent ?? '', /QuickBooks/)
  await view.unmount()
})

test('an older backend without the catalog shows nothing extra and says nothing', async () => {
  reset()
  readCatalog = () =>
    Promise.reject(
      atlasError('route_not_found', 'Route GET /teams/team-1/connectors/catalog not found'),
    )
  const view = await mount(createElement(Groups))

  assert.equal(view.container.textContent, '')
  assert.deepEqual(calls.toasts, [])
  await view.unmount()
})

test('search results never claim an empty answer while the search is still on its way', async () => {
  reset()
  let release: (page: BusinessConnectorCatalogPage) => void = () => {}

  readCatalog = () =>
    new Promise((resolve) => {
      release = resolve
    })
  function Results() {
    const results = useCatalogPages('team-1', { q: 'xero', scope: 'all', group: null }, true, true)

    return createElement(BusinessResults, {
      teamId: 'team-1',
      results,
      pending: false,
      hidden: () => false,
      onOpen: () => {},
    })
  }
  const view = await mount(createElement(Results))

  assert.match(view.container.textContent ?? '', /Searching…/)
  await act(async () =>
    release(catalogPage([entry({ toolkit: 'xero', displayName: 'Xero' })], { scope: 'all' })),
  )
  await view.settle()
  // Results file into the catalog's own sections, never a separate list of their own.
  assert.deepEqual(
    [...view.container.querySelectorAll('h2')].map((h) => h.textContent),
    ['Accounting'],
  )
  assert.match(view.container.textContent ?? '', /Xero/)
  await view.unmount()
})

test('a hosted key flow starts with the provider and team only; Cerin shows no fields', async () => {
  reset()
  const hosted = entry({
    toolkit: 'pipedrive',
    displayName: 'Pipedrive',
    connect: { ...entry().connect, mode: 'hosted_api_key' },
  })
  const view = await mount(
    createElement(PersonalAccountManager, {
      teamId: 'team-1',
      provider: hosted.providerId,
      entry: hosted,
      onOpenTeamSettings: () => {},
    }),
  )

  assert.equal(view.container.querySelectorAll('input, textarea').length, 0)
  const connect = byText(view.container, 'Connect')

  assert.ok(connect)
  await act(async () => connect?.click())
  await view.settle()
  assert.deepEqual(calls.starts, [['composio:pipedrive', 'team-1']])
  // The attempt shows from here until its return, with a way to give up on it.
  assert.ok(byText(view.container, 'Connecting…'))
  await act(async () => byText(view.container, 'Cancel')?.click())
  assert.ok(byText(view.container, 'Connect'))
  await view.unmount()
})

test('setup-required and unavailable services explain themselves without a Connect', async () => {
  reset()
  for (const [item, hint] of [
    [
      entry({ status: 'setup_required', statusReasonCode: 'auth_config_ambiguous' }),
      'This app needs setup before you can connect it.',
    ],
    [
      entry({
        status: 'unavailable',
        statusReasonCode: 'auth_mode_unsupported',
        connect: { ...entry().connect, mode: null, action: 'none' },
      }),
      "Cerin can't connect to this app yet.",
    ],
  ] as const) {
    const view = await mount(
      createElement(PersonalAccountManager, {
        teamId: 'team-1',
        provider: item.providerId,
        entry: item,
        onOpenTeamSettings: () => {},
      }),
    )

    assert.match(view.container.textContent ?? '', new RegExp(hint.replace(/[.']/g, '.')))
    assert.equal(byText(view.container, 'Connect'), undefined)
    await view.unmount()
  }
  assert.deepEqual(calls.starts, [])
})

test('accounts stay manageable off the catalog page, and an unnamed one claims no identity', async () => {
  reset()
  readCredentials = () =>
    Promise.resolve([
      {
        id: 'c1',
        provider: 'composio:quickbooks',
        login: null,
        teamId: 'team-1',
        connectedAt: '2026-11-20T10:00:00Z',
        name: 'QuickBooks',
      },
      {
        id: 'c2',
        provider: 'composio:quickbooks',
        login: 'books@example.com',
        teamId: 'team-1',
        connectedAt: '2026-11-21T10:00:00Z',
        name: 'QuickBooks',
        status: 'needs_attention',
      },
      {
        id: 'c3',
        provider: 'composio:quickbooks',
        login: 'other-team@example.com',
        teamId: 'team-2',
        connectedAt: '2026-11-21T10:00:00Z',
        name: 'QuickBooks',
      },
    ])
  // No catalog entry: the catalog page that would carry it is not loaded.
  const view = await mount(
    createElement(PersonalAccountManager, {
      teamId: 'team-1',
      provider: 'composio:quickbooks',
      onOpenTeamSettings: () => {},
    }),
  )
  const text = view.container.textContent ?? ''

  assert.match(text, /Connected on /)
  assert.match(text, /books@example\.com/)
  assert.match(text, /Needs attention/)
  assert.doesNotMatch(text, /other-team|null|composio/)
  assert.equal(buttons(view.container).filter((b) => b.textContent === 'Disconnect').length, 2)
  // Without the server's say-so no new connection starts.
  assert.equal(byText(view.container, 'Connect'), undefined)
  assert.equal(byText(view.container, 'Connect another account'), undefined)
  await view.unmount()
})

test('an account list that failed to load offers Retry, not Connect', async () => {
  reset()
  readCredentials = () => Promise.reject(new Error('fetch failed'))
  const view = await mount(
    createElement(PersonalAccountManager, {
      teamId: 'team-1',
      provider: 'composio:quickbooks',
      entry: entry(),
      onOpenTeamSettings: () => {},
    }),
  )

  assert.ok(byText(view.container, 'Retry'))
  assert.equal(byText(view.container, 'Connect'), undefined)
  await view.unmount()
})

test('the first Escape closes the suggestions; only the next one reaches the dialog', async () => {
  reset()
  const reachedDocument: string[] = []
  const onDocumentKey = (event: Event) => reachedDocument.push((event as KeyboardEvent).key)

  dom.document.addEventListener('keydown', onDocumentKey)
  const view = await mount(
    createElement(ConnectorSearch, {
      filter: '',
      onFilterChange: () => {},
      installed: new Set<string>(),
      personal: [],
      onPick: () => {},
      onPickPersonal: () => {},
    }),
  )
  const input = view.container.querySelector('input') as HTMLInputElement
  const escape = () =>
    act(async () => {
      input.dispatchEvent(
        new dom.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }) as never,
      )
    })

  await act(async () => input.focus())
  await act(async () => {
    input.dispatchEvent(new dom.FocusEvent('focus') as never)
  })
  assert.equal(input.getAttribute('aria-expanded'), 'true')
  await escape()
  assert.equal(input.getAttribute('aria-expanded'), 'false')
  assert.deepEqual(reachedDocument, [])
  await escape()
  assert.deepEqual(reachedDocument, ['Escape'])
  dom.document.removeEventListener('keydown', onDocumentKey)
  await view.unmount()
})

test('Notion from the catalog joins the Notion row; its detail keeps team and personal apart', async () => {
  reset()
  const notion = entry({
    toolkit: 'notion',
    displayName: 'Notion',
    group: 'productivity',
    collision: { nativeServiceKey: 'notion', nativePersonalProvider: false },
  })
  const unknown = entry({ toolkit: 'brand_new_app', displayName: 'Brand New App', group: 'other' })

  readCatalog = (_team, query) =>
    Promise.resolve(
      catalogPage(query.q ? [notion] : [notion, unknown], {
        groups: [
          { id: 'productivity', count: 1 },
          { id: 'other', count: 1 },
        ],
      }),
    )
  const added: string[] = []
  let header: { back?: () => void } | null = null
  const view = await mount(
    createElement(
      ConnectorHeaderContext.Provider,
      {
        value: (next: { back?: () => void } | null) => {
          header = next
        },
      },
      createElement(IntegrationCatalog, {
        teamId: 'team-1',
        rows: [],
        visibleRows: [],
        githubInstallations: [],
        loading: false,
        filter: '',
        onFilterChange: () => {},
        onAdd: (key: string) => added.push(key),
        onOpen: () => {},
        onOpenSettingsSection: () => {},
      }),
    ),
  )
  const notionRows = view.container.querySelectorAll(
    '[data-service-row="notion"], [data-service-row="composio:notion"]',
  )

  // One Notion, the Cerin row; the app nobody reviewed renders on its own.
  assert.equal(notionRows.length, 1)
  assert.equal(notionRows[0].getAttribute('data-service-row'), 'notion')
  assert.ok(view.container.querySelector('[data-service-row="composio:brand_new_app"]'))

  await act(async () => (notionRows[0] as HTMLButtonElement).click())
  await view.settle()
  const text = view.container.textContent ?? ''

  assert.equal(view.container.querySelector('h1')?.textContent, 'Notion')
  assert.equal(dom.document.activeElement, view.container.querySelector('h1'))
  assert.match(text, /Your personal account/)
  assert.match(text, /Team connector/)
  // The personal path starts its own connection; the team path keeps Cerin's own setup.
  assert.ok(byText(view.container, 'Connect'))
  await act(async () => byText(view.container, 'Add a connector')?.click())
  assert.deepEqual(added, ['notion'])

  // Back returns to the row the detail was opened from.
  await act(async () => header?.back?.())
  await view.settle()
  assert.equal(
    (dom.document.activeElement as Element | null)?.getAttribute('data-service-row'),
    'notion',
  )
  await view.unmount()
})

test('a verdict read before the first account arrived never offers another connection', async () => {
  reset()
  readCredentials = () =>
    Promise.resolve([
      {
        id: 'c1',
        provider: 'composio:quickbooks',
        login: 'books@example.com',
        teamId: 'team-1',
        connectedAt: '2026-11-20T10:00:00Z',
      },
    ])
  const stale = entry()
  const view = await mount(
    createElement(PersonalAccountManager, {
      teamId: 'team-1',
      provider: stale.providerId,
      entry: stale,
      onOpenTeamSettings: () => {},
    }),
  )

  assert.equal(byText(view.container, 'Connect another account'), undefined)
  assert.equal(byText(view.container, 'Connect'), undefined)
  await view.unmount()

  const fresh = entry({
    status: 'connected',
    connectedAccounts: [{ id: 'c1', label: 'books@example.com', status: 'active' }],
    connect: { ...entry().connect, action: 'add_another', canAddAnother: true },
  })
  const again = await mount(
    createElement(PersonalAccountManager, {
      teamId: 'team-1',
      provider: fresh.providerId,
      entry: fresh,
      onOpenTeamSettings: () => {},
    }),
  )

  assert.ok(byText(again.container, 'Connect another account'))
  await again.unmount()
})

test('a group the first page carries nothing for previews its own first page, read once', async () => {
  reset()
  readCatalog = (_team, query) => {
    if (query.group === 'social') {
      return Promise.resolve(
        catalogPage(
          [
            entry({ toolkit: 'instagram', displayName: 'Instagram', group: 'social' }),
            entry({ toolkit: 'facebook', displayName: 'Facebook', group: 'social' }),
          ],
          { nextCursor: 'more' },
        ),
      )
    }
    if (query.group === 'support') {
      // Nothing connectable yet: the preview shows what exists, as it is.
      return Promise.resolve(
        catalogPage([
          entry({
            toolkit: 'helpdesk_x',
            displayName: 'Helpdesk X',
            group: 'support',
            status: 'setup_required',
          }),
        ]),
      )
    }

    return Promise.resolve(
      catalogPage([entry()], {
        groups: [
          { id: 'social', count: 40 },
          { id: 'accounting', count: 1 },
          { id: 'support', count: 7 },
        ],
        nextCursor: 'global-more',
      }),
    )
  }
  const view = await mount(createElement(Groups))

  // Each group's own page is read only once the global page has rendered its section.
  await view.settle()
  const text = view.container.textContent ?? ''

  assert.match(text, /Instagram/)
  assert.match(text, /Facebook/)
  assert.match(text, /Helpdesk X/)
  assert.match(text, /Setup required/)
  // One global page, then one bounded page per group it left empty; nothing drains a cursor,
  // and a group the global page already previews reads nothing more.
  assert.deepEqual(calls.catalog.map((query) => query.group ?? 'global').sort(), [
    'global',
    'social',
    'support',
  ])
  assert.ok(calls.catalog.every((query) => query.cursor === undefined))
  await view.settle()
  assert.equal(calls.catalog.length, 3)
  await view.unmount()
})

test('a group whose own preview read failed offers Retry, not a bare heading', async () => {
  reset()
  readCatalog = (_team, query) =>
    query.group === 'social'
      ? Promise.reject(atlasError('catalog_unavailable', 'The catalog could not be read.'))
      : Promise.resolve(
          catalogPage([entry()], {
            groups: [
              { id: 'social', count: 3 },
              { id: 'accounting', count: 1 },
            ],
          }),
        )
  const view = await mount(createElement(Groups))

  // The social group's own read starts only once the global page has rendered its section.
  await view.settle()
  assert.ok(byText(view.container, 'Retry'))
  assert.deepEqual(
    [...view.container.querySelectorAll('h2')].map((h) => h.textContent),
    ['Social media', 'Accounting'],
  )
  await view.unmount()
})

test('the Tools disclosure keeps focus while it loads, opens and pages', async () => {
  reset()
  const toolPage = (names: string[], nextCursor: string | null) => ({
    providerId: 'composio:mercury_mcp',
    toolkit: 'mercury_mcp',
    entries: names.map((name) => ({
      slug: name,
      name,
      description: '',
      riskClass: 'read',
      availability: 'allowed',
    })),
    nextCursor,
    stale: false,
  })
  let releaseFirst: (value: unknown) => void = () => {}

  readTools = (cursor) =>
    cursor
      ? Promise.resolve(toolPage(['List transactions'], null))
      : new Promise((resolve) => {
          releaseFirst = () => resolve(toolPage(['List accounts'], 'p2'))
        })
  const mercury = entry({
    toolkit: 'mercury_mcp',
    displayName: 'Mercury',
    capability: { tools: 2, read: 2, approvalRequired: 0, serverDenied: 0, summary: 'data_access' },
  })
  const view = await mount(
    createElement(ConnectorServiceDetail, {
      teamId: 'team-1',
      target: {
        key: null,
        title: 'Mercury',
        nativePersonal: null,
        catalog: [{ provider: mercury.providerId, entry: mercury, name: 'Mercury' }],
      },
      listed: new Set<string>(),
      rows: [],
      sharing: undefined,
      onOpen: () => {},
      onAdd: () => {},
      onOpenSettingsSection: () => {},
    }),
  )
  const disclosure = byText(view.container, 'Tools') as HTMLButtonElement

  assert.equal(disclosure.getAttribute('aria-expanded'), 'false')
  // Nothing is read until the member asks.
  assert.deepEqual(calls.tools, [])
  await act(async () => disclosure.focus())
  await act(async () => disclosure.click())
  // Loading: the same control, still focused, now expanded.
  assert.equal(byText(view.container, 'Tools'), disclosure)
  assert.equal(disclosure.getAttribute('aria-expanded'), 'true')
  assert.equal(dom.document.activeElement, disclosure)
  assert.match(view.container.textContent ?? '', /Loading…/)

  await act(async () => releaseFirst(undefined))
  await view.settle()
  assert.equal(dom.document.activeElement, disclosure)
  assert.match(view.container.textContent ?? '', /List accounts/)
  assert.ok(view.container.querySelector(`[id="${disclosure.getAttribute('aria-controls')}"]`))

  // The last page removes Load more; focus returns to the disclosure, not the page root.
  const more = byText(view.container, 'Load more') as HTMLButtonElement

  await act(async () => more.focus())
  await act(async () => more.click())
  await view.settle()
  assert.match(view.container.textContent ?? '', /List transactions/)
  assert.equal(byText(view.container, 'Load more'), undefined)
  assert.equal(dom.document.activeElement, disclosure)
  assert.deepEqual(calls.tools, [null, 'p2'])

  // Closing keeps the same control and its focus.
  await act(async () => disclosure.click())
  assert.equal(disclosure.getAttribute('aria-expanded'), 'false')
  assert.equal(dom.document.activeElement, disclosure)
  await view.unmount()
})

test('business services share one catalog with Cerin connectors, section by section', async () => {
  reset()
  readCatalog = () =>
    Promise.resolve(
      catalogPage(
        [
          entry({ toolkit: 'todoist', displayName: 'Todoist', group: 'productivity' }),
          entry({ toolkit: 'dropbox', displayName: 'Dropbox', group: 'files' }),
          entry({ toolkit: 'stripe', displayName: 'Stripe', group: 'finance' }),
        ],
        {
          groups: [
            { id: 'productivity', count: 1 },
            { id: 'files', count: 1 },
            { id: 'finance', count: 1 },
          ],
        },
      ),
    )
  const view = await mount(
    createElement(IntegrationCatalog, {
      teamId: 'team-1',
      rows: [],
      visibleRows: [],
      githubInstallations: [],
      loading: false,
      filter: '',
      onFilterChange: () => {},
      onAdd: () => {},
      onOpen: () => {},
      onOpenSettingsSection: () => {},
    }),
  )

  await view.settle()
  const sections = [...view.container.querySelectorAll('section')].map((section) => ({
    title: section.querySelector('h2')?.textContent,
    rows: [...section.querySelectorAll('[data-service-row]')].map((row) =>
      row.getAttribute('data-service-row'),
    ),
  }))
  const titles = sections.map((section) => section.title)
  const of = (title: string) => sections.find((section) => section.title === title)?.rows ?? []

  // A business group covering a Cerin category joins its heading; no second heading for it.
  assert.ok(of('Projects & tasks').includes('linear'))
  assert.ok(of('Projects & tasks').includes('composio:todoist'))
  assert.ok(of('Docs & knowledge').includes('notion'))
  assert.ok(of('Docs & knowledge').includes('composio:dropbox'))
  assert.ok(!titles.includes('Productivity'))
  assert.ok(!titles.includes('Files & storage'))
  // One grid per section: Cerin rows first, the business rows beside them.
  const grid = [...view.container.querySelectorAll('section')]
    .find((section) => section.querySelector('h2')?.textContent === 'Projects & tasks')
    ?.querySelectorAll('.grid')

  assert.equal(grid?.length, 1)
  // Business-only groups sit with the everyday categories, before the engineering ones.
  assert.ok(titles.indexOf('Finance & payments') > titles.indexOf('Design'))
  assert.ok(titles.indexOf('Finance & payments') < titles.indexOf('Code'))
  await view.unmount()
})
