import assert from 'node:assert/strict'
import test from 'node:test'

import {
  canStart,
  capabilityText,
  entriesOf,
  entryState,
  groupOf,
  matchScore,
  needsAttention,
  previewOf,
  rankByScore,
  reasonText,
  rowActionLabel,
  serviceKeyOf,
} from './business-catalog-model.ts'

import type {
  BusinessConnectorCatalogPage,
  ConnectorCatalogItem,
} from '../../types/business-connectors.ts'

export function entry(over: Partial<ConnectorCatalogItem> = {}): ConnectorCatalogItem {
  const toolkit = over.toolkit ?? 'quickbooks'

  return {
    providerId: `composio:${toolkit}`,
    toolkit,
    source: 'composio',
    ownership: 'personal',
    displayName: 'QuickBooks',
    description: 'Accounting for small businesses.',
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
    collision: { nativeServiceKey: null, nativePersonalProvider: false },
    keywords: 'invoices bills books',
    rank: 10,
    iconKey: null,
    ...over,
  }
}

const page = (entries: ConnectorCatalogItem[], revision = 'r1'): BusinessConnectorCatalogPage => ({
  enabled: true,
  scope: 'business',
  entries,
  groups: [],
  nextCursor: null,
  stale: false,
  revision,
})

test('an unknown group files under Other', () => {
  assert.equal(groupOf({ group: 'finance' }), 'finance')
  assert.equal(groupOf({ group: 'developer-tools' as never }), 'other')
})

test('state and action follow the server, never the auth mode', () => {
  assert.equal(entryState(entry()), 'available')
  assert.equal(canStart(entry()), true)
  assert.equal(rowActionLabel(entry()), 'Connect')

  // Hosted API keys start the same hosted flow; no local form is involved.
  assert.equal(canStart(entry({ connect: { ...entry().connect, mode: 'hosted_api_key' } })), true)

  const setup = entry({
    status: 'setup_required',
    statusReasonCode: 'dcr_not_smoke_tested',
    connect: { ...entry().connect, mode: 'dcr_oauth', action: 'details' },
  })

  assert.equal(entryState(setup), 'setup_required')
  assert.equal(canStart(setup), false)
  assert.equal(rowActionLabel(setup), 'Details')
  assert.equal(reasonText(setup), 'This app needs setup before you can connect it.')

  const unavailable = entry({
    status: 'unavailable',
    statusReasonCode: 'auth_mode_unsupported',
    connect: { ...entry().connect, mode: null, action: 'none' },
  })

  assert.equal(canStart(unavailable), false)
  assert.equal(rowActionLabel(unavailable), 'Details')
  assert.equal(reasonText(unavailable), "Cerin can't connect to this app yet.")
  assert.equal(
    reasonText(entry({ ...unavailable, statusReasonCode: 'source_unavailable' })),
    'Not available right now.',
  )

  // A status this client does not know offers information only.
  const odd = entry({ status: 'paused' as never })

  assert.equal(entryState(odd), 'unavailable')
  assert.equal(canStart(odd), false)

  // Available but the action does not say connect: no start.
  assert.equal(canStart(entry({ connect: { ...entry().connect, action: 'details' } })), false)
  // Available with no supported mode: no start.
  assert.equal(canStart(entry({ connect: { ...entry().connect, mode: null } })), false)
})

test('a connected service is managed; another account starts only when the server allows it', () => {
  const connected = entry({
    status: 'connected',
    connectedAccounts: [{ id: 'c1', label: 'books@example.com', status: 'active' }],
    connect: { ...entry().connect, action: 'manage' },
  })

  assert.equal(entryState(connected), 'connected')
  assert.equal(rowActionLabel(connected), 'Manage')
  assert.equal(canStart(connected), false)
  assert.equal(
    canStart(
      entry({
        ...connected,
        connect: { ...connected.connect, action: 'add_another', canAddAnother: true },
      }),
    ),
    true,
  )
  // An account saved under a status that says otherwise is still something to manage.
  assert.equal(entryState(entry({ ...connected, status: 'unavailable' })), 'connected')
})

test('one healthy account does not hide another that needs attention', () => {
  const mixed = entry({
    status: 'connected',
    connectedAccounts: [
      { id: 'a', label: 'one', status: 'active' },
      { id: 'b', label: 'two', status: 'needs_attention' },
    ],
  })

  assert.equal(needsAttention(mixed), true)
  // An account whose health the server has not checked is not a warning.
  assert.equal(
    needsAttention(
      entry({ ...mixed, connectedAccounts: [{ id: 'u', label: 'x', status: 'unknown' }] }),
    ),
    false,
  )
  assert.equal(
    needsAttention(entry({ ...mixed, connectedAccounts: [mixed.connectedAccounts[0]] })),
    false,
  )
})

test('capability text appears only for summaries the server gives', () => {
  assert.equal(capabilityText(entry({ capability: cap('data_access') })), 'Read access')
  assert.equal(capabilityText(entry({ capability: cap('limited') })), 'Limited access')
  assert.equal(capabilityText(entry({ capability: cap('unknown') })), null)
  assert.equal(capabilityText(entry()), null)
})

function cap(summary: string) {
  return { tools: 3, read: null, approvalRequired: null, serverDenied: null, summary }
}

test('pages that repeat a service list it once, in server order', () => {
  const a = entry({ toolkit: 'quickbooks' })
  const b = entry({ toolkit: 'xero', displayName: 'Xero' })
  const out = entriesOf([
    page([a, b]),
    page([b, entry({ toolkit: 'stripe', displayName: 'Stripe' })]),
  ])

  assert.deepEqual(
    out.map((item) => item.providerId),
    ['composio:quickbooks', 'composio:xero', 'composio:stripe'],
  )
})

test('a catalog entry joins the Cerin service it is, and only that one', () => {
  const listed = new Set(['notion', 'slack', 'google-drive', 'github', 'linear'])

  assert.equal(serviceKeyOf(entry({ toolkit: 'notion' }), listed), 'notion')
  assert.equal(serviceKeyOf(entry({ toolkit: 'slack' }), listed), 'slack')
  // A suffixed toolkit is a different service, whatever its name says.
  assert.equal(serviceKeyOf(entry({ toolkit: 'notion_mcp' }), listed), null)
  // The legacy Drive alias is Drive's own personal path.
  assert.equal(
    serviceKeyOf(entry({ providerId: 'google-drive', toolkit: 'googledrive' }), listed),
    'google-drive',
  )
  // A server-declared mapping wins when Cerin lists that service.
  assert.equal(
    serviceKeyOf(
      entry({
        toolkit: 'github_enterprise',
        collision: { nativeServiceKey: 'github', nativePersonalProvider: false },
      }),
      listed,
    ),
    'github',
  )
  // A declared key Cerin does not list never hides the entry.
  assert.equal(
    serviceKeyOf(
      entry({ collision: { nativeServiceKey: 'nowhere', nativePersonalProvider: false } }),
      listed,
    ),
    null,
  )
  // An app no one reviewed renders as its own service.
  assert.equal(serviceKeyOf(entry({ toolkit: 'brand_new_app' }), listed), null)
})

test('a group preview shows connected and connectable services first, never setup-only ones', () => {
  const items = [
    entry({ toolkit: 'a', rank: 1, status: 'setup_required' }),
    entry({ toolkit: 'b', rank: 5 }),
    entry({ toolkit: 'c', rank: 9, status: 'connected' }),
    entry({ toolkit: 'd', rank: 2, status: 'unavailable' }),
    entry({ toolkit: 'e', rank: 3 }),
  ]

  assert.deepEqual(
    previewOf(items).map((item) => item.toolkit),
    ['c', 'e', 'b'],
  )
  assert.equal(previewOf(items, 1).length, 1)
  // A group with nothing connectable previews what it has rather than nothing.
  assert.deepEqual(
    previewOf([items[3], items[0]]).map((item) => item.toolkit),
    ['a', 'd'],
  )
})

test('an exact name or alias outranks every partial match', () => {
  assert.equal(matchScore('Xero', 'Xero', [], ''), 0)
  assert.equal(matchScore('amazon', 'AWS', ['amazon'], ''), 0)
  assert.equal(matchScore('quick', 'QuickBooks', [], ''), 1)
  assert.equal(matchScore('books', 'Zoho Books', [], ''), 2)
  assert.equal(matchScore('ook', 'QuickBooks', [], ''), 3)
  assert.equal(matchScore('invoices', 'QuickBooks', [], 'invoices bills'), 4)
  assert.equal(matchScore('payroll', 'QuickBooks', [], 'invoices'), null)
  assert.equal(matchScore('  ', 'QuickBooks', [], ''), null)
})

test('ranking keeps each source order among equals before cutting to the limit', () => {
  assert.deepEqual(
    rankByScore(
      [
        { item: 'weak-1', score: 3 },
        { item: 'exact', score: 0 },
        { item: 'weak-2', score: 3 },
      ],
      2,
    ),
    ['exact', 'weak-1'],
  )
})
