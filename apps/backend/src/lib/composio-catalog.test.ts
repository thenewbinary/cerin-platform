import { afterAll, beforeEach, describe, expect, spyOn, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import {
  getBusinessConnectorCatalog,
  getComposioToolkit,
  getComposioToolPage,
  getExactComposioTool,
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
      logo: 'https://logos.composio.dev/api/quickbooks',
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

const polymarket = (slug: string, version: string, description = 'Polymarket US only') => ({
  slug,
  name: 'Polymarket US',
  app: 'Polymarket US',
  type: 'native',
  toolkit_type: 'api',
  auth_schemes: ['API_KEY'],
  composio_managed_auth_schemes: [],
  is_local_toolkit: false,
  no_auth: false,
  deprecated: { toolkitId: slug },
  meta: {
    app_url: 'https://polymarket.us',
    description,
    categories: [
      { id: 'commerce', name: 'commerce' },
      { id: 'payment-processing', name: 'payment processing' },
    ],
    tools_count: 44,
    triggers_count: 0,
    version,
  },
})

const tools = [
  {
    slug: 'QUICKBOOKS_GET_INVOICE',
    name: 'Get Invoice',
    description: 'Read an invoice',
    toolkit: { slug: 'quickbooks', name: 'QuickBooks' },
    version: '20261120_00',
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
    version: '20261120_00',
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
    version: '20261120_00',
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
    version: '20261120_00',
    tags: ['destructiveHint'],
    input_parameters: { invoiceId: { type: 'string', required: true } },
    is_deprecated: false,
    deprecated: { toolkitId: 't1' },
  },
]

const saved = { ...config.byos.composio }
let toolkitSnapshotRows: Record<string, unknown>[] = toolkits
let toolSnapshotRows: {
  slug: string
  name: string
  description?: string
  toolkit: { slug: string; name?: string }
  version?: string
  tags?: string[]
  input_parameters?: Record<string, unknown> | null
  is_deprecated?: boolean
  deprecated?: unknown
}[] = tools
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
    businessConnectorsEnabled: true,
  })
  toolkitSnapshotRows = toolkits
  toolSnapshotRows = tools
  personalRows.length = 0
  resetComposioCatalogCacheForTests()
  fetchSpy.mockClear()
  fetchSpy.mockImplementation((async (input: string | URL | Request) => {
    const url = new URL(String(input instanceof Request ? input.url : input))

    if (url.pathname.endsWith('/toolkits'))
      return Response.json({ items: toolkitSnapshotRows, next_cursor: null })
    if (url.pathname.endsWith('/auth_configs'))
      return Response.json({ items: authConfigs, next_cursor: null })
    if (url.pathname.endsWith('/tools')) {
      const toolkit = url.searchParams.get('toolkit_slug')

      return Response.json({
        items: toolSnapshotRows.filter((tool) => tool.toolkit.slug === toolkit),
        next_cursor: null,
      })
    }
    if (url.pathname.includes('/tools/')) {
      const slug = decodeURIComponent(url.pathname.split('/').at(-1) ?? '')
      const item = toolSnapshotRows.find((tool) => tool.slug === slug)

      return item
        ? Response.json(item)
        : Response.json({ error: { message: 'missing' } }, { status: 404 })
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

  test('exact toolkit slug participates in search and facet counts consistently', async () => {
    const bySlug = await query({ q: 'mercury_mcp' })
    const byName = await query({ q: 'mercury' })

    expect(bySlug.entries.map((entry) => entry.providerId)).toEqual(['composio:mercury_mcp'])
    expect(bySlug.groups).toEqual(byName.groups)
    expect(bySlug.groups.reduce((sum, group) => sum + group.count, 0)).toBe(bySlug.entries.length)
  })

  test('placeholder duplicate is hidden from pages/search/counts but remains directly addressable', async () => {
    toolkitSnapshotRows = [
      ...toolkits,
      polymarket('polymarket', '20261101_00'),
      polymarket('polymarket_us', '00000000_00'),
    ]
    resetComposioCatalogCacheForTests()

    const full = await query({ scope: 'all', limit: 50 })
    const searched = await query({ scope: 'all', q: 'polymarket', limit: 50 })

    expect(searched.entries.map((entry) => entry.providerId)).toEqual(['composio:polymarket'])
    expect(searched.groups.reduce((sum, group) => sum + group.count, 0)).toBe(1)
    expect(full.entries.map((entry) => entry.providerId)).not.toContain('composio:polymarket_us')

    const paged: string[] = []
    let cursor: string | null = null

    do {
      const page = await query({ scope: 'all', limit: 1, ...(cursor ? { cursor } : {}) })

      paged.push(...page.entries.map((entry) => entry.providerId))
      cursor = page.nextCursor
    } while (cursor && paged.length < 20)

    expect(paged).toEqual(full.entries.map((entry) => entry.providerId))
    expect(paged).not.toContain('composio:polymarket_us')
    expect((await getComposioToolkit('composio:polymarket_us', 'owner', TEAM)).providerId).toBe(
      'composio:polymarket_us',
    )
  })

  test('a placeholder alias stays visible when owned and a distinct same-name app is retained', async () => {
    toolkitSnapshotRows = [
      ...toolkits,
      polymarket('polymarket', '20261101_00'),
      polymarket('polymarket_us', '00000000_00'),
      polymarket('polymarket_eu', '00000000_00', 'Polymarket EU is a distinct app'),
    ]
    resetComposioCatalogCacheForTests()

    const unowned = await query({ scope: 'all', q: 'polymarket', limit: 50 })

    expect(unowned.entries.map((entry) => entry.providerId)).toEqual([
      'composio:polymarket',
      'composio:polymarket_eu',
    ])
    personalRows.push({
      _id: new ObjectId(),
      userId: 'owner',
      provider: 'composio:polymarket_us',
      teamId: TEAM,
      login: null,
    })
    const owned = await query({ scope: 'all', q: 'polymarket', limit: 50 })
    const alias = owned.entries.find((entry) => entry.providerId === 'composio:polymarket_us')

    expect(alias).toMatchObject({ status: 'connected' })
    expect(alias?.connectedAccounts).toHaveLength(1)
    expect(alias?.connect.action === 'manage' || alias?.connect.action === 'add_another').toBe(true)
  })

  test('catalog descriptions truncate at a word boundary with an ellipsis', async () => {
    toolkitSnapshotRows = toolkits.map((toolkit) =>
      toolkit.slug === 'mercury_mcp'
        ? {
            ...toolkit,
            meta: {
              ...toolkit.meta,
              description:
                "Mercury's official MCP server (Beta) for read-only access to your Mercury business banking data — accounts, balances, transactions, cards, recipients, statements, and treasury. Cannot initiate transactions or modify account data; all mutations are blocked server-side.",
            },
          }
        : toolkit,
    )
    resetComposioCatalogCacheForTests()
    const page = await query()
    const description = page.entries.find((entry) => entry.toolkit === 'mercury_mcp')?.description

    expect(description?.length).toBeLessThanOrEqual(200)
    expect(description?.endsWith('Cannot initiate…')).toBe(true)
    expect(description).not.toContain('transac…')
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

  test('tool cursors continue across three pages without duplicates', async () => {
    toolSnapshotRows = Array.from({ length: 5 }, (_, index) => ({
      slug: `QUICKBOOKS_GET_PAGE_${String(index + 1)}`,
      name: `Get Page ${String(index + 1)}`,
      description: 'Read a record',
      toolkit: { slug: 'quickbooks', name: 'QuickBooks' },
      version: '20261120_00',
      tags: ['readOnlyHint'],
      input_parameters: { id: { type: 'string', required: true } },
      is_deprecated: false,
    }))
    resetComposioCatalogCacheForTests()

    const first = await getComposioToolPage({ providerId: 'composio:quickbooks', limit: 2 })
    const second = await getComposioToolPage({
      providerId: 'composio:quickbooks',
      limit: 2,
      cursor: first.nextCursor!,
    })
    const third = await getComposioToolPage({
      providerId: 'composio:quickbooks',
      limit: 2,
      cursor: second.nextCursor!,
    })

    expect(first.nextCursor).not.toBe('2')
    expect(
      [...first.entries, ...second.entries, ...third.entries].map((entry) => entry.slug),
    ).toEqual(Array.from({ length: 5 }, (_, index) => `QUICKBOOKS_GET_PAGE_${String(index + 1)}`))
    expect(third.nextCursor).toBeNull()
  })

  test('tool cursors reject a changed query, another provider, and a stale snapshot', async () => {
    const invoice = await getComposioToolPage({
      providerId: 'composio:quickbooks',
      q: 'invoice',
      limit: 1,
    })

    await expect(
      getComposioToolPage({
        providerId: 'composio:quickbooks',
        q: 'amount',
        limit: 1,
        cursor: invoice.nextCursor!,
      }),
    ).rejects.toMatchObject({ code: 'invalid_cursor' })
    await expect(
      getComposioToolPage({
        providerId: 'composio:notion',
        q: 'invoice',
        limit: 1,
        cursor: invoice.nextCursor!,
      }),
    ).rejects.toMatchObject({ code: 'invalid_cursor' })

    toolSnapshotRows = tools.map((tool) => ({ ...tool, version: '20261121_00' }))
    resetComposioCatalogCacheForTests()
    await expect(
      getComposioToolPage({
        providerId: 'composio:quickbooks',
        q: 'invoice',
        limit: 1,
        cursor: invoice.nextCursor!,
      }),
    ).rejects.toMatchObject({ code: 'tool_metadata_changed' })
  })

  test('missing version or schema is visible as denied and cannot be fetched exactly', async () => {
    toolSnapshotRows = [
      {
        slug: 'QUICKBOOKS_GET_NO_VERSION',
        name: 'Get No Version',
        description: 'Read a record',
        toolkit: { slug: 'quickbooks', name: 'QuickBooks' },
        tags: ['readOnlyHint'],
        input_parameters: { id: { type: 'string' } },
        is_deprecated: false,
      },
      {
        slug: 'QUICKBOOKS_GET_NO_SCHEMA',
        name: 'Get No Schema',
        description: 'Read a record',
        toolkit: { slug: 'quickbooks', name: 'QuickBooks' },
        version: '20261120_00',
        tags: ['readOnlyHint'],
        is_deprecated: false,
      },
    ]
    resetComposioCatalogCacheForTests()

    const page = await getComposioToolPage({ providerId: 'composio:quickbooks' })

    expect(page.entries).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          availability: 'server_denied',
          riskClass: 'unknown',
          toolkitVersion: '',
        }),
        expect.objectContaining({
          availability: 'server_denied',
          riskClass: 'unknown',
          schemaDigest: '',
        }),
      ]),
    )

    for (const slug of ['QUICKBOOKS_GET_NO_VERSION', 'QUICKBOOKS_GET_NO_SCHEMA'])
      await expect(getExactComposioTool(slug)).rejects.toMatchObject({
        code: 'tool_metadata_changed',
      })
  })

  test('catalog is disabled without the independent business flag', async () => {
    config.byos.composio.businessConnectorsEnabled = false
    expect(await query()).toMatchObject({ enabled: false, entries: [] })
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  test('catalog remains disabled without the server key even when the flag is on', async () => {
    config.byos.composio.apiKey = undefined
    expect(await query()).toMatchObject({ enabled: false, entries: [] })
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  test('bad cursors fail closed', async () => {
    await expect(query({ cursor: 'not-a-cursor' })).rejects.toBeInstanceOf(AppError)
  })

  test('exposes native iconKey and safe proxied logoUrl for Composio toolkits', async () => {
    const page = await query({ scope: 'all', limit: 50 })
    const byToolkit = new Map(page.entries.map((item) => [item.toolkit, item]))

    expect(byToolkit.get('quickbooks')).toMatchObject({
      iconKey: null,
      logoUrl: '/connector-logos/quickbooks',
    })
    expect(byToolkit.get('notion')).toMatchObject({
      iconKey: 'notion',
      logoUrl: null,
    })
    expect(byToolkit.get('googledrive')).toMatchObject({
      iconKey: 'google-drive',
      logoUrl: null,
    })
  })
})
