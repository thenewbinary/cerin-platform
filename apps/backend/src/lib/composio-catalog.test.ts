import { afterAll, beforeEach, describe, expect, spyOn, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import {
  getBusinessConnectorCatalog,
  getComposioToolPage,
  resetComposioCatalogCacheForTests,
} from './composio-catalog'

import { config } from '@/config'
import { AppError } from '@/lib/errors'
import { useModels } from '@/lib/test/doubles/models'

const TEAM = new ObjectId().toHexString()
const OTHER_TEAM = new ObjectId().toHexString()
const personalRows: Record<string, unknown>[] = []

useModels({
  personalCredentials: () => ({
    find: (filter: { userId?: string }) => ({
      toArray: () =>
        Promise.resolve(
          personalRows.filter((row) => !filter.userId || row.userId === filter.userId),
        ),
    }),
  }),
})

const toolkits = [
  {
    slug: 'quickbooks',
    name: 'QuickBooks',
    type: 'native',
    auth_schemes: ['OAUTH2'],
    composio_managed_auth_schemes: ['OAUTH2'],
    is_local_toolkit: false,
    no_auth: false,
    deprecated: { toolkitId: 't1' },
    meta: {
      description: 'Accounting and invoices',
      categories: [{ id: 'accounting', name: 'Accounting' }],
      tools_count: 2,
    },
  },
  {
    slug: 'notion',
    name: 'Notion',
    type: 'native',
    auth_schemes: ['API_KEY'],
    composio_managed_auth_schemes: [],
    is_local_toolkit: false,
    no_auth: false,
    deprecated: { toolkitId: 't2' },
    meta: {
      description: 'Personal Notion workspace',
      categories: [{ id: 'notes', name: 'Notes' }],
      tools_count: 1,
    },
  },
  {
    slug: 'notion_mcp',
    name: 'Notion MCP',
    type: 'native',
    auth_schemes: ['API_KEY'],
    composio_managed_auth_schemes: [],
    is_local_toolkit: false,
    no_auth: false,
    deprecated: { toolkitId: 't3' },
    meta: {
      description: 'Hosted Notion MCP',
      categories: [{ id: 'notes', name: 'Notes' }],
      tools_count: 1,
    },
  },
  {
    slug: 'mercury_mcp',
    name: 'Mercury',
    type: 'native',
    auth_schemes: ['DCR_OAUTH'],
    composio_managed_auth_schemes: [],
    is_local_toolkit: false,
    no_auth: false,
    deprecated: { toolkitId: 't4' },
    meta: {
      description: 'Read-only business banking data',
      categories: [{ id: 'productivity', name: 'Productivity' }],
      tools_count: 1,
    },
  },
  {
    slug: 'googledrive',
    name: 'Google Drive',
    type: 'native',
    auth_schemes: ['OAUTH2'],
    composio_managed_auth_schemes: ['OAUTH2'],
    is_local_toolkit: false,
    no_auth: false,
    deprecated: { toolkitId: 't5' },
    meta: {
      description: 'Files',
      categories: [{ id: 'file-management-&-storage', name: 'Files' }],
      tools_count: 1,
    },
  },
  {
    slug: 'unknown_toolkit',
    name: 'Unknown Toolkit',
    type: 'native',
    auth_schemes: ['OAUTH2'],
    composio_managed_auth_schemes: ['OAUTH2'],
    is_local_toolkit: false,
    no_auth: false,
    deprecated: { toolkitId: 't6' },
    meta: {
      description: 'Developer tool',
      categories: [{ id: 'developer-tools', name: 'Developer Tools' }],
      tools_count: 1,
    },
  },
]

const authConfigs = [
  {
    id: 'ac_mercury',
    auth_scheme: 'DCR_OAUTH',
    is_composio_managed: false,
    status: 'ENABLED',
    toolkit: { slug: 'mercury_mcp' },
  },
  {
    id: 'ac_drive',
    auth_scheme: 'OAUTH2',
    is_composio_managed: true,
    status: 'ENABLED',
    toolkit: { slug: 'googledrive' },
  },
]

const tools = [
  {
    slug: 'QUICKBOOKS_GET_INVOICE',
    name: 'Get Invoice',
    description: 'Read an invoice',
    toolkit: { slug: 'quickbooks', name: 'QuickBooks' },
    version: 'v1',
    tags: ['readOnlyHint'],
    input_parameters: { invoiceId: { type: 'string', required: true } },
    is_deprecated: false,
    deprecated: { toolkitId: 't1' },
  },
  {
    slug: 'QUICKBOOKS_CREATE_INVOICE',
    name: 'Create Invoice',
    description: 'Create an invoice',
    toolkit: { slug: 'quickbooks', name: 'QuickBooks' },
    version: 'v1',
    tags: ['createHint'],
    input_parameters: { amount: { type: 'number', required: true } },
    is_deprecated: false,
    deprecated: { toolkitId: 't1' },
  },
  {
    slug: 'PLAID_CREATE_TRANSFER',
    name: 'Create Transfer',
    description: 'Move money',
    toolkit: { slug: 'plaid', name: 'Plaid' },
    version: 'v1',
    tags: ['createHint'],
    input_parameters: { amount: { type: 'number', required: true } },
    is_deprecated: false,
    deprecated: { toolkitId: 't7' },
  },
  {
    slug: 'QUICKBOOKS_DELETE_INVOICE',
    name: 'Delete Invoice',
    description: 'Delete permanently',
    toolkit: { slug: 'quickbooks', name: 'QuickBooks' },
    version: 'v1',
    tags: ['destructiveHint'],
    input_parameters: { invoiceId: { type: 'string', required: true } },
    is_deprecated: false,
    deprecated: { toolkitId: 't1' },
  },
]

const saved = { ...config.byos.composio }
const fetchSpy = spyOn(globalThis, 'fetch')

afterAll(() => {
  fetchSpy.mockRestore()
  Object.assign(config.byos.composio, saved)
})

beforeEach(() => {
  Object.assign(config.byos.composio, {
    apiKey: 'fixture-key',
    apiBaseUrl: 'https://backend.composio.dev/api/v3.1',
    dcrVerifiedToolkits: [],
  })
  personalRows.length = 0
  resetComposioCatalogCacheForTests()
  fetchSpy.mockClear()
  fetchSpy.mockImplementation((async (input: string | URL | Request) => {
    const url = new URL(String(input instanceof Request ? input.url : input))

    if (url.pathname.endsWith('/toolkits'))
      return Response.json({ items: toolkits, next_cursor: null })
    if (url.pathname.endsWith('/auth_configs'))
      return Response.json({ items: authConfigs, next_cursor: null })
    if (url.pathname.endsWith('/tools')) {
      const toolkit = url.searchParams.get('toolkit_slug')

      return Response.json({
        items: tools.filter((tool) => tool.toolkit.slug === toolkit),
        next_cursor: null,
      })
    }

    return Response.json({ error: { message: 'unexpected request' } }, { status: 404 })
  }) as typeof fetch)
})

const query = (overrides: Record<string, unknown> = {}) =>
  getBusinessConnectorCatalog({
    userId: 'owner',
    teamId: TEAM,
    limit: 50,
    ...overrides,
  })

describe('business connector catalog', () => {
  test('default business browse keeps setup and unavailable states without developer spillover', async () => {
    const page = await query()

    expect(page.enabled).toBe(true)
    expect(page.scope).toBe('business')
    expect(page.entries.map((entry) => entry.toolkit)).not.toContain('unknown_toolkit')
    expect(page.entries.find((entry) => entry.toolkit === 'mercury_mcp')).toMatchObject({
      status: 'setup_required',
      statusReasonCode: 'dcr_not_smoke_tested',
      connect: { mode: 'dcr_oauth', action: 'details' },
    })
    expect(page.entries.find((entry) => entry.toolkit === 'notion')).toMatchObject({
      status: 'available',
      connect: { mode: 'hosted_api_key', action: 'connect' },
      collision: { nativeServiceKey: 'notion' },
    })
  })

  test('search defaults to all-catalog scope and pagination is bounded', async () => {
    const found = await query({ q: 'developer' })

    expect(found.scope).toBe('all')
    expect(found.entries.map((entry) => entry.toolkit)).toEqual(['unknown_toolkit'])

    const first = await query({ scope: 'all', limit: 2 })

    expect(first.entries).toHaveLength(2)
    expect(first.nextCursor).not.toBeNull()
    const second = await query({ scope: 'all', limit: 2, cursor: first.nextCursor! })

    expect([...first.entries, ...second.entries].map((entry) => entry.providerId)).toEqual([
      'composio:quickbooks',
      'composio:notion',
      'composio:notion_mcp',
      'composio:mercury_mcp',
    ])
  })

  test('cursor binds query, scope, group and revision', async () => {
    const first = await query({ scope: 'all', limit: 1 })
    const changed = () => query({ scope: 'all', limit: 1, q: 'notion', cursor: first.nextCursor! })

    await expect(changed()).rejects.toMatchObject({
      code: 'catalog_revision_changed',
    })
  })

  test('Google toolkit IDs canonicalize to the existing aliases', async () => {
    const page = await query({ scope: 'all' })
    const drive = page.entries.find((entry) => entry.toolkit === 'googledrive')

    expect(drive?.providerId).toBe('google-drive')
    expect(page.entries.some((entry) => entry.providerId === 'composio:googledrive')).toBe(false)
  })

  test('a verified DCR toolkit slug opens conditional hosted-start availability', async () => {
    config.byos.composio.dcrVerifiedToolkits = ['mercury_mcp']
    const page = await query()

    expect(page.entries.find((entry) => entry.toolkit === 'mercury_mcp')).toMatchObject({
      status: 'available',
      connect: { mode: 'dcr_oauth', action: 'connect', conditional: true },
    })
  })

  test('connected accounts are owner/team scoped and add-another is explicit', async () => {
    personalRows.push(
      {
        _id: new ObjectId(),
        userId: 'owner',
        provider: 'composio:quickbooks',
        teamId: TEAM,
        login: null,
      },
      {
        _id: new ObjectId(),
        userId: 'owner',
        provider: 'composio:quickbooks',
        teamId: OTHER_TEAM,
        login: 'other',
      },
    )
    const page = await query()
    const entry = page.entries.find((item) => item.toolkit === 'quickbooks')

    expect(entry).toMatchObject({
      status: 'connected',
      connect: { action: 'add_another', canAddAnother: true },
    })
    expect(entry?.connectedAccounts).toHaveLength(1)
  })

  test('facet counts are raw toolkits, including distinct reviewed collisions', async () => {
    const page = await query()

    expect(page.groups.find((group) => group.id === 'productivity')?.count).toBe(3)
  })

  test('tool pages expose truthful policy instead of treating the app as wholly usable', async () => {
    const page = await getComposioToolPage({ providerId: 'composio:quickbooks', limit: 20 })

    expect(page.counts).toEqual({
      tools: 3,
      read: 1,
      approvalRequired: 1,
      serverDenied: 1,
    })
    expect(page.entries.find((entry) => entry.slug === 'QUICKBOOKS_GET_INVOICE')).toMatchObject({
      availability: 'allowed',
      riskClass: 'read',
    })
    expect(page.entries.find((entry) => entry.slug === 'QUICKBOOKS_CREATE_INVOICE')).toMatchObject({
      availability: 'approval_required',
      riskClass: 'write',
    })
    expect(page.entries.find((entry) => entry.slug === 'QUICKBOOKS_DELETE_INVOICE')).toMatchObject({
      availability: 'server_denied',
      riskClass: 'destructive',
    })
  })

  test('catalog is disabled without a server key', async () => {
    config.byos.composio.apiKey = undefined
    expect(await query()).toMatchObject({ enabled: false, entries: [] })
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  test('bad cursors fail closed', async () => {
    await expect(query({ cursor: 'not-a-cursor' })).rejects.toBeInstanceOf(AppError)
  })
})
