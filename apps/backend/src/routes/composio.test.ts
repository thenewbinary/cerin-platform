import { afterAll, beforeEach, describe, expect, spyOn, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import * as externalUsage from '@/lib/billing/external-usage'
import { mintPreviewMcpToken } from '@/lib/claude-code-preview/mcp-token'
import * as brokerApproval from '@/lib/composio-broker-approval'
import {
  getBusinessConnectorCatalog,
  resetComposioCatalogCacheForTests,
} from '@/lib/composio-catalog'
import { AppError } from '@/lib/errors'
import { composioToolProvider } from '@/lib/personal-credentials/composio'
import { GOOGLE_PROVIDERS } from '@/lib/personal-credentials/google'
import liveReads from '@/lib/test/fixtures/composio-live-policy-reads.json'
import { useAgentDb } from '@/lib/test/doubles/agent-db'
import { useAuthMiddleware } from '@/lib/test/doubles/auth-middleware'
import { useByosSecrets } from '@/lib/test/doubles/byos-secrets'
import { useIdentity } from '@/lib/test/doubles/identity'
import { useModels } from '@/lib/test/doubles/models'
import { useTokenRevocation } from '@/lib/test/doubles/token-revocation'

import {
  composioRoutes,
  personalCredentialRoutes,
  personalCredentialTokenRoutes,
} from './personal-credentials'

import type { EncryptedSecret } from '@/lib/byos/secrets'
import type { AuthVariables } from '@/middleware/auth'
import type { Context, Next } from 'hono'

// Gmail and Google Drive through Cerin's Composio project, for teams without
// their own Google OAuth client. Composio's API is mocked: no key is used.
useTokenRevocation({ isTokenRevoked: async () => false, inheritRevocation: async () => false })
const beginUsageSpy = spyOn(externalUsage, 'beginExternalUsageAttempt').mockImplementation(
  async () => ({
    attemptId: 'test-attempt',
    startedAtMs: Date.now(),
  }),
)
const settleUsageSpy = spyOn(externalUsage, 'settleExternalUsageAttempt').mockImplementation(
  async () => ({
    debited: false,
    retailCostUsd: 0,
  }),
)

afterAll(() => {
  beginUsageSpy.mockRestore()
  settleUsageSpy.mockRestore()
})

type Doc = Record<string, unknown>

const pending: Doc[] = []
const saved: Doc[] = []

function matches(doc: Doc, filter: Doc): boolean {
  return Object.entries(filter).every(([key, value]) => {
    if (value && typeof value === 'object' && !(value instanceof Date)) {
      if ('$exists' in value) return (doc[key] !== undefined) === value.$exists
      if ('$gt' in value) return (doc[key] as Date) > (value.$gt as Date)
    }

    return doc[key] === value
  })
}

function collection(rows: Doc[]) {
  return {
    insertOne: (doc: Doc) => Promise.resolve(rows.push(doc)),
    findOne: (filter: Doc) => Promise.resolve(rows.find((doc) => matches(doc, filter)) ?? null),
    find: (filter: Doc) => ({
      toArray: () => Promise.resolve(rows.filter((doc) => matches(doc, filter))),
    }),
    countDocuments: (filter: Doc) =>
      Promise.resolve(rows.filter((doc) => matches(doc, filter)).length),
    findOneAndDelete: (filter: Doc) => {
      const index = rows.findIndex((doc) => matches(doc, filter))

      return Promise.resolve(index < 0 ? null : rows.splice(index, 1)[0])
    },
    findOneAndUpdate: (filter: Doc, update: { $set: Doc; $unset: Doc; $setOnInsert: Doc }) => {
      const doc = rows.find((row) => matches(row, filter))
      const before = doc ? { ...doc } : null

      if (doc) Object.assign(doc, update.$set)
      else rows.push({ ...filter, ...update.$setOnInsert, ...update.$set })
      const row = doc ?? rows.at(-1)!

      for (const key of Object.keys(update.$unset)) delete row[key]

      return Promise.resolve(before)
    },
  }
}

const TEAM = new ObjectId().toHexString()
const OTHER_TEAM = new ObjectId().toHexString()
let teamClient: Doc | null = null

useModels({
  personalCredentialPendingOAuth: () => collection(pending),
  personalCredentials: () => collection(saved),
  teamByosBindings: () => ({
    findOne: () => Promise.resolve(teamClient ? { googleOAuthClient: teamClient } : null),
  }),
})
useIdentity({
  getTeamMembership: (userId: string, teamId: string) =>
    Promise.resolve(
      [TEAM, OTHER_TEAM].includes(teamId) && userId !== 'outsider'
        ? { role: 'MEMBER', team: { id: teamId, name: 'Acme' } }
        : null,
    ),
})
const fakeSeal = (plaintext: string) => ({ plaintext }) as unknown as EncryptedSecret

useByosSecrets({
  encryptLinearSecret: fakeSeal,
  decryptLinearSecret: (e: EncryptedSecret) => (e as unknown as { plaintext: string }).plaintext,
})
useAuthMiddleware({
  requireAuth: async (c: Context<{ Variables: AuthVariables }>, next: Next) => {
    c.set('userId', c.req.header('x-test-user') ?? '')
    await next()
  },
})

const saveConfig = {
  ...config.byos.composio,
  publicBackendUrl: config.agent.publicBackendUrl,
  linearKey: config.byos.linear.encryptionKey,
}
const COMPOSIO = { apiKey: 'composio-key', googleEnabled: true, businessConnectorsEnabled: true }
const noComposio = { apiKey: undefined }
const brokerApprovalSpy = spyOn(brokerApproval, 'requestBrokerApproval')

brokerApprovalSpy.mockImplementation(async () => ({ status: 'unavailable' }))

Object.assign(config.agent, { publicBackendUrl: 'https://api.cerin.test/' })
// Seals a team-client grant's PKCE verifier.
Object.assign(config.byos.linear, { encryptionKey: 'k' })
afterAll(() => {
  brokerApprovalSpy.mockRestore()
  const { publicBackendUrl, linearKey, ...composio } = saveConfig

  Object.assign(config.byos.composio, composio)
  Object.assign(config.byos.linear, { encryptionKey: linearKey })
  Object.assign(config.agent, { publicBackendUrl })
})

// Composio's API: every request is recorded; the account is ACTIVE unless a test says otherwise.
const requests: { method: string; path: string; key: string | null; body: Doc | null }[] = []
let accountStatus = 'ACTIVE'
let accountConfigOverride: string | null = null
let toolVersion: string | null = '20261120_00'
let toolNameOverride: string | null = null
let toolTagsOverride: string[] | null = null
let toolDescriptionOverride: string | null = null
let toolInputParametersOverride: Record<string, unknown> | null | undefined = undefined
let linkedToolkit = 'gmail'
let linkedAuthConfig = 'ac_gmail'
let linkedUserId = `${TEAM}:alice`
let genericConfigs: Doc[] = []
const fetchSpy = spyOn(globalThis, 'fetch')

afterAll(() => fetchSpy.mockRestore())
fetchSpy.mockImplementation(((input: string | URL | Request, init?: RequestInit) => {
  const url = new URL(String(input instanceof Request ? input.url : input))

  if (url.host !== 'backend.composio.dev') return Promise.reject(new Error(`unexpected ${url}`))
  const path = url.pathname.replace('/api/v3.1', '') + url.search
  const method = init?.method ?? 'GET'

  requests.push({
    method,
    path,
    key: new Headers(init?.headers).get('x-api-key'),
    body: init?.body ? (JSON.parse(init.body as string) as Doc) : null,
  })
  if (path === '/connected_accounts/link') {
    const body = JSON.parse(typeof init?.body === 'string' ? init.body : '{}') as {
      auth_config_id?: string
      user_id?: string
    }

    linkedAuthConfig = body.auth_config_id ?? 'ac_gmail'
    linkedUserId = body.user_id ?? `${TEAM}:alice`
    linkedToolkit =
      linkedAuthConfig === 'ac_generic_quickbooks'
        ? 'quickbooks'
        : linkedAuthConfig === 'ac_mercury'
          ? 'mercury_mcp'
          : linkedAuthConfig === 'ac_googledrive'
            ? 'googledrive'
            : linkedAuthConfig === 'ac_googlecalendar'
              ? 'googlecalendar'
              : 'gmail'

    return Promise.resolve(
      Response.json(
        { redirect_url: 'https://connect.composio.dev/link/lk_1', connected_account_id: 'ca_new' },
        { status: 201 },
      ),
    )
  }
  if (method === 'GET' && url.pathname.endsWith('/auth_configs'))
    return Promise.resolve(Response.json({ items: genericConfigs, next_cursor: null }))
  if (method === 'GET' && url.pathname.endsWith('/toolkits')) {
    return Promise.resolve(
      Response.json({
        items: [
          {
            slug: 'quickbooks',
            name: 'QuickBooks',
            auth_schemes: ['OAUTH2'],
            composio_managed_auth_schemes: ['OAUTH2'],
            is_local_toolkit: false,
            deprecated: { toolkitId: 't1' },
            meta: {
              description: 'Accounting',
              categories: [{ id: 'accounting', name: 'Accounting' }],
              tools_count: 1,
            },
          },
          {
            slug: 'mercury_mcp',
            name: 'Mercury',
            auth_schemes: ['DCR_OAUTH'],
            composio_managed_auth_schemes: [],
            is_local_toolkit: false,
            deprecated: { toolkitId: 't2' },
            meta: {
              description: 'Read-only banking data',
              categories: [{ id: 'productivity', name: 'Productivity' }],
              tools_count: 1,
            },
          },
        ],
        next_cursor: null,
      }),
    )
  }
  if (method === 'GET' && url.pathname.endsWith('/tools')) {
    const toolkit = url.searchParams.get('toolkit_slug')
    const slugs =
      toolkit === 'quickbooks'
        ? ['QUICKBOOKS_GET_INVOICE', 'QUICKBOOKS_CREATE_INVOICE']
        : toolkit === 'plaid'
          ? ['PLAID_CREATE_TRANSFER']
          : ['FACEBOOK_CREATE_POST']

    return Promise.resolve(
      Response.json({
        items: slugs.map((slug) => ({
          slug,
          name: slug,
          description: slug,
          toolkit: { slug: toolkit, name: toolkit },
          input_parameters: {},
          tags:
            slug.includes('CREATE_INVOICE') ||
            slug.includes('CREATE_TRANSFER') ||
            slug.includes('CREATE_POST')
              ? ['createHint']
              : ['readOnlyHint'],
          version: toolVersion,
          is_deprecated: false,
        })),
        next_cursor: null,
      }),
    )
  }
  if (method === 'GET' && /^\/tools\/(?!execute\/)/u.test(url.pathname.replace('/api/v3.1', ''))) {
    const slug = url.pathname.split('/').at(-1) ?? ''
    const toolkit = slug.startsWith('QUICKBOOKS_')
      ? 'quickbooks'
      : slug.startsWith('PLAID_')
        ? 'plaid'
        : slug.startsWith('FACEBOOK_')
          ? 'facebook'
          : slug.startsWith('SLACK_')
            ? 'slack'
            : slug.startsWith('GMAIL_')
              ? 'gmail'
              : slug.startsWith('XERO_')
                ? 'xero'
                : slug.startsWith('GOOGLEDRIVE_')
                  ? 'googledrive'
                  : slug.startsWith('GOOGLECALENDAR_')
                    ? 'googlecalendar'
                    : slug.startsWith('MYSTERY_')
                      ? 'mystery'
                      : null

    if (!toolkit)
      return Promise.resolve(Response.json({ error: { message: 'missing' } }, { status: 404 }))
    const tags = slug.startsWith('MYSTERY_')
      ? []
      : slug.includes('EXPORT_CREDENTIALS')
        ? ['readOnlyHint']
        : slug.includes('CHANGE_PERMISSIONS')
          ? ['updateHint']
          : slug.includes('DELETE')
            ? ['destructiveHint']
            : slug.includes('CREATE_TRANSFER') || slug.includes('CREATE_PAYMENT')
              ? ['createHint', 'destructiveHint']
              : slug.includes('CREATE_INVOICE')
                ? ['createHint']
                : slug.includes('CREATE_POST')
                  ? ['createHint']
                  : ['readOnlyHint']

    return Promise.resolve(
      Response.json({
        slug,
        name: toolNameOverride ?? slug,
        description: toolDescriptionOverride ?? slug,
        toolkit: { slug: toolkit, name: toolkit },
        input_parameters:
          toolInputParametersOverride === null
            ? null
            : (toolInputParametersOverride ?? { amount: { type: 'number', required: false } }),
        tags: toolTagsOverride ?? tags,
        version: toolVersion,
        is_deprecated: false,
      }),
    )
  }
  if (method === 'GET' && url.pathname.includes('/connected_accounts/')) {
    const id = url.pathname.split('/').at(-1) ?? ''
    const account = saved.find((row) => row.composioAccountId === id)

    return Promise.resolve(
      Response.json({
        id,
        status: accountStatus,
        user_id: account ? `${TEAM}:${String(account.userId)}` : linkedUserId,
        toolkit: {
          slug:
            account?.toolkit ??
            (account?.provider === 'google-drive'
              ? 'googledrive'
              : account?.provider === 'google-calendar'
                ? 'googlecalendar'
                : linkedToolkit),
        },
        auth_config: {
          id:
            accountConfigOverride ??
            account?.composioAuthConfigId ??
            (account?.provider === 'google-drive'
              ? 'ac_googledrive'
              : account?.provider === 'google-calendar'
                ? 'ac_googlecalendar'
                : linkedAuthConfig),
          auth_scheme: account?.composioAuthScheme ?? 'OAUTH2',
        },
      }),
    )
  }
  if (method === 'GET') return Promise.resolve(Response.json({ status: accountStatus }))
  if (method === 'DELETE') return Promise.resolve(Response.json({ success: true }))
  if (path === '/tools/execute/GOOGLECALENDAR_GET_CURRENT_USER') {
    return Promise.resolve(
      Response.json({ successful: true, data: { email: 'alice@gmail.test' }, error: null }),
    )
  }
  if (path === '/tools/execute/GMAIL_NO_SUCH_TOOL') {
    return Promise.resolve(
      Response.json({ error: { message: 'Tool GMAIL_NO_SUCH_TOOL not found' } }, { status: 404 }),
    )
  }
  if (path === '/tools/execute/GMAIL_GET_PROFILE') {
    return Promise.resolve(
      Response.json({ successful: true, data: { emailAddress: 'alice@gmail.test' }, error: null }),
    )
  }

  return Promise.resolve(Response.json({ successful: true, data: { ok: 1 }, error: null }))
}) as typeof fetch)

const app = new Hono<{ Variables: AuthVariables }>()

app.onError((error, c) =>
  error instanceof AppError
    ? c.json({ code: error.code }, error.status as 400)
    : c.json({ code: 'internal' }, 500),
)
app.route('/personal-credentials', personalCredentialRoutes)
app.route('/personal-credentials', personalCredentialTokenRoutes)
app.route('/composio', composioRoutes)

const as = (userId: string) => ({ 'x-test-user': userId, 'content-type': 'application/json' })

async function start(provider: string, userId = 'alice') {
  return app.request(`/personal-credentials/${provider}/start`, {
    method: 'POST',
    headers: as(userId),
    body: JSON.stringify({ teamId: TEAM }),
  })
}

/** Composio's return to the callback; gives the deep link the page opens. */
async function callback(provider: string, query: string): Promise<URL> {
  const html = await (
    await app.request(`/personal-credentials/${provider}/callback?${query}`)
  ).text()
  const href = /location\.href = "([^"]+)"/u.exec(html)?.[1] ?? ''

  return new URL(JSON.parse(`"${href}"`) as string)
}

const turn = (actor: string, humanTurn: boolean, teamId = TEAM) =>
  mintPreviewMcpToken({
    userId: actor,
    conversationOwnerUserId: 'owner',
    sessionId: 'conv-1',
    teamId,
    humanTurn,
  })

function execute(token: string, body: Doc) {
  return app.request('/composio/execute', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
}

const connection = (userId: string, provider: string, id: string): Doc => ({
  _id: new ObjectId(),
  userId,
  provider,
  teamId: TEAM,
  providerUserId: id,
  login: `${userId}@gmail.test`,
  composioAccountId: id,
  encryptedRefreshToken: null,
  accessTokenExpiresAt: null,
  createdAt: new Date(),
  updatedAt: new Date(),
})

const genericConnection = (userId: string, provider: string, toolkit: string, id: string): Doc => ({
  ...connection(userId, provider, id),
  login: null,
  toolkit,
  composioAuthConfigId: `ac_${toolkit}`,
  composioAuthScheme: 'OAUTH2',
  providerIdentityVersion: 2,
})

const connectionIdOf = (row: Doc) => (row._id as ObjectId).toHexString()

beforeEach(() => {
  Object.assign(config.byos.composio, COMPOSIO)
  config.byos.composio.dcrVerifiedToolkits = []
  teamClient = null
  accountStatus = 'ACTIVE'
  accountConfigOverride = null
  toolVersion = '20261120_00'
  toolNameOverride = null
  toolTagsOverride = null
  toolDescriptionOverride = null
  toolInputParametersOverride = undefined
  linkedToolkit = 'gmail'
  linkedAuthConfig = 'ac_gmail'
  linkedUserId = `${TEAM}:alice`
  genericConfigs = ['gmail', 'googledrive', 'googlecalendar'].map((toolkit) => ({
    id: `ac_${toolkit}`,
    auth_scheme: 'OAUTH2',
    is_composio_managed: true,
    status: 'ENABLED',
    toolkit: { slug: toolkit },
  }))
  resetComposioCatalogCacheForTests()
  pending.length = 0
  saved.length = 0
  requests.length = 0
  brokerApprovalSpy.mockReset()
  brokerApprovalSpy.mockImplementation(async () => ({ status: 'unavailable' }))
})

describe('connecting through Composio', () => {
  test('a generic service pins toolkit, scheme, config, owner and account and completes without a login label', async () => {
    genericConfigs = [
      {
        id: 'ac_generic_quickbooks',
        auth_scheme: 'OAUTH2',
        is_composio_managed: true,
        status: 'ENABLED',
        toolkit: { slug: 'quickbooks' },
      },
    ]
    const provider = 'composio:quickbooks'
    const encoded = encodeURIComponent(provider)
    const res = await start(provider)
    const { state, authorizeUrl } = (await res.json()) as { state: string; authorizeUrl: string }

    expect(authorizeUrl).toBe('https://connect.composio.dev/link/lk_1')
    expect(requests.find((r) => r.path === '/connected_accounts/link')).toMatchObject({
      body: {
        auth_config_id: 'ac_generic_quickbooks',
        user_id: `${TEAM}:alice`,
        allow_multiple: true,
      },
    })
    const link = await callback(
      encoded,
      `state=${state}&status=success&connected_account_id=ca_someone_else`,
    )
    const code = link.searchParams.get('code') ?? ''

    expect(requests.some((request) => request.path.includes('ca_someone_else'))).toBe(false)
    const claim = await app.request(`/personal-credentials/${encoded}/complete`, {
      method: 'POST',
      headers: as('alice'),
      body: JSON.stringify({ state, code }),
    })

    expect(claim.status).toBe(200)
    expect(await claim.json()).toMatchObject({
      provider,
      login: null,
      teamId: TEAM,
      toolkit: 'quickbooks',
      completed: true,
    })
    expect(saved).toEqual([
      expect.objectContaining({
        provider,
        teamId: TEAM,
        toolkit: 'quickbooks',
        name: 'QuickBooks',
        composioAccountId: 'ca_new',
        composioAuthConfigId: 'ac_generic_quickbooks',
        composioAuthScheme: 'OAUTH2',
        providerIdentityVersion: 2,
        login: null,
      }),
    ])
  })

  test('a generic callback rejects a changed owner, toolkit or auth config without consuming another attempt', async () => {
    genericConfigs = [
      {
        id: 'ac_generic_quickbooks',
        auth_scheme: 'OAUTH2',
        is_composio_managed: true,
        status: 'ENABLED',
        toolkit: { slug: 'quickbooks' },
      },
    ]
    const provider = 'composio:quickbooks'
    const encoded = encodeURIComponent(provider)
    const { state } = (await (await start(provider)).json()) as { state: string }

    accountConfigOverride = 'ac_changed'
    const mismatch = await callback(encoded, `state=${state}&status=success`)

    expect(mismatch.searchParams.get('error')).toBe('composio_connection_binding_mismatch')
    expect(saved).toHaveLength(0)
  })

  test('ambiguous generic auth configs fail setup with no link and no account', async () => {
    genericConfigs = ['ac_one', 'ac_two'].map((id) => ({
      id,
      auth_scheme: 'OAUTH2',
      is_composio_managed: true,
      status: 'ENABLED',
      toolkit: { slug: 'quickbooks' },
    }))

    const res = await start('composio:quickbooks')

    expect(res.status).toBe(409)
    expect(await res.json()).toEqual({ code: 'composio_service_not_ready' })
    expect(requests.some((request) => request.path === '/connected_accounts/link')).toBe(false)
    expect(pending).toHaveLength(0)
  })

  test('DCR is blocked until its canonical toolkit is configured, then opens only the hosted start', async () => {
    genericConfigs = [
      {
        id: 'ac_mercury',
        auth_scheme: 'DCR_OAUTH',
        is_composio_managed: false,
        status: 'ENABLED',
        toolkit: { slug: 'mercury_mcp' },
      },
    ]
    config.byos.composio.dcrVerifiedToolkits = []
    const blocked = await start('composio:mercury_mcp')

    expect(blocked.status).toBe(409)
    expect(requests.some((request) => request.path === '/connected_accounts/link')).toBe(false)

    resetComposioCatalogCacheForTests()
    config.byos.composio.dcrVerifiedToolkits = ['mercury_mcp']
    const allowed = await start('composio:mercury_mcp')

    expect(allowed.status).toBe(200)
    expect(await allowed.json()).toMatchObject({
      authorizeUrl: 'https://connect.composio.dev/link/lk_1',
    })
    expect(saved).toHaveLength(0)
    expect(accountStatus).toBe('ACTIVE')
  })

  test('generic Google aliases are rejected and cannot bypass the legacy routes', async () => {
    for (const provider of ['composio:gmail', 'composio:googledrive', 'composio:googlecalendar']) {
      const res = await start(provider)

      expect(res.status).toBe(400)
      expect(await res.json()).toEqual({ code: 'duplicate_generic_provider' })
    }
    expect(requests).toHaveLength(0)
  })

  test('the business rollout switch blocks generic start before any provider call', async () => {
    config.byos.composio.businessConnectorsEnabled = false
    const res = await start('composio:quickbooks')

    expect(res.status).toBe(404)
    expect(await res.json()).toEqual({ code: 'connector_not_found' })
    expect(requests).toEqual([])
  })

  test('a team without its own client connects with one Connect Link, and nothing but the account id is kept', async () => {
    const res = await start('gmail')
    const { state, authorizeUrl } = (await res.json()) as { state: string; authorizeUrl: string }

    expect(authorizeUrl).toBe('https://connect.composio.dev/link/lk_1')
    expect(requests.find((request) => request.path === '/connected_accounts/link')).toEqual({
      method: 'POST',
      path: '/connected_accounts/link',
      key: 'composio-key',
      body: {
        auth_config_id: 'ac_gmail',
        user_id: `${TEAM}:alice`,
        callback_url: `https://api.cerin.test/personal-credentials/gmail/callback?state=${state}`,
      },
    })

    // An account id in the callback URL is ignored: only the one the link created is checked.
    const link = await callback(
      'gmail',
      `state=${state}&status=success&connected_account_id=ca_someone_else`,
    )

    expect(link.protocol).toBe('cerin:')
    expect(link.hostname).toBe('personal-credential')
    expect(requests.map((r) => `${r.method} ${r.path}`)).toContain('GET /connected_accounts/ca_new')
    expect(requests.some((r) => r.path.includes('ca_someone_else'))).toBe(false)
    const code = link.searchParams.get('code') ?? ''

    // Only the member who started it can claim it.
    const claim = (userId: string) =>
      app.request('/personal-credentials/gmail/complete', {
        method: 'POST',
        headers: as(userId),
        body: JSON.stringify({ state, code }),
      })

    expect((await claim('mallory')).status).toBe(404)
    expect(saved).toHaveLength(0)
    expect((await claim('alice')).status).toBe(200)
    expect(saved).toEqual([
      expect.objectContaining({
        userId: 'alice',
        provider: 'gmail',
        teamId: TEAM,
        login: 'alice@gmail.test',
        composioAccountId: 'ca_new',
      }),
    ])
    expect(saved[0]).not.toHaveProperty('encryptedAccessToken')
  })

  test('Google Calendar connects through its own toolkit and records the account email', async () => {
    const { state } = (await (await start('google-calendar')).json()) as { state: string }

    expect(
      requests.find((request) => request.path === '/connected_accounts/link')?.body,
    ).toMatchObject({ auth_config_id: 'ac_googlecalendar' })
    const code =
      (await callback('google-calendar', `state=${state}&status=success`)).searchParams.get(
        'code',
      ) ?? ''
    const res = await app.request('/personal-credentials/google-calendar/complete', {
      method: 'POST',
      headers: as('alice'),
      body: JSON.stringify({ state, code }),
    })

    expect(res.status).toBe(200)
    expect(saved).toEqual([
      expect.objectContaining({
        provider: 'google-calendar',
        login: 'alice@gmail.test',
        composioAccountId: 'ca_new',
      }),
    ])
  })

  test('a declined or unfinished connection stages nothing', async () => {
    let { state } = (await (await start('gmail')).json()) as { state: string }

    expect(
      (await callback('gmail', `state=${state}&status=failed`)).searchParams.get('error'),
    ).toBe('access_denied')
    accountStatus = 'INITIATED'
    ;({ state } = (await (await start('gmail')).json()) as { state: string })
    const link = await callback('gmail', `state=${state}&status=success`)

    expect(link.searchParams.get('error')).toBe('composio_not_connected')
    expect(link.searchParams.get('code')).toBeNull()
  })

  test.each([
    ['cancelled', 'error=access_denied', 'access_denied'],
    ['failed', 'status=failed', 'access_denied'],
  ])('%s callback errors echo the exact opaque state', async (_name, query, expectedError) => {
    const state = 'opaque-state_Abc-123'
    const link = await callback('gmail', `state=${state}&${query}`)

    expect(link.searchParams.get('state')).toBe(state)
    expect(link.searchParams.get('error')).toBe(expectedError)
    expect(saved).toHaveLength(0)
    expect(requests).toHaveLength(0)
  })

  test('expired, unknown-state, or stateless callback links return 410 Gone with no redirect', async () => {
    for (const query of [
      'state=opaque-state_Abc-123&code=untrusted',
      'state=opaque-state_Abc-123&status=success&connected_account_id=ca_stale',
      'status=failed',
    ]) {
      const res = await app.request(`/personal-credentials/gmail/callback?${query}`)
      const html = await res.text()

      expect(res.status).toBe(410)
      expect(res.headers.get('cache-control')).toBe('no-store')
      expect(html).toContain('This connection link has expired')
      expect(html).not.toContain('location.href')
    }
    expect(saved).toHaveLength(0)
    expect(requests).toHaveLength(0)
  })

  test('an off-page null-login generic account carries a cached provider name without a new request', async () => {
    saved.push(genericConnection('owner', 'composio:quickbooks', 'quickbooks', 'ca_quickbooks'))
    await getBusinessConnectorCatalog({
      userId: 'owner',
      teamId: TEAM,
      q: 'mercury',
      scope: 'all',
      limit: 1,
    })
    const before = requests.length
    const res = await app.request('/personal-credentials', { headers: as('owner') })
    const { credentials } = (await res.json()) as { credentials: Doc[] }

    expect(credentials.find((row) => row.provider === 'composio:quickbooks')).toMatchObject({
      name: 'QuickBooks',
      login: null,
    })
    expect(requests).toHaveLength(before)
  })

  test('a persisted generic name works with a cold catalog cache and native summaries stay unchanged', async () => {
    const generic = genericConnection('owner', 'composio:quickbooks', 'quickbooks', 'ca_quickbooks')

    generic.name = 'QuickBooks'
    saved.push(generic, connection('owner', 'gmail', 'ca_gmail'))
    resetComposioCatalogCacheForTests()
    const before = requests.length
    const res = await app.request('/personal-credentials', { headers: as('owner') })
    const { credentials } = (await res.json()) as { credentials: Doc[] }

    expect(credentials.find((row) => row.provider === 'composio:quickbooks')).toMatchObject({
      name: 'QuickBooks',
      login: null,
    })
    expect(credentials.find((row) => row.provider === 'gmail')).not.toHaveProperty('name')
    expect(requests).toHaveLength(before)
  })

  test('reconnecting replaces the old Composio connection and deletes it', async () => {
    saved.push(connection('alice', 'gmail', 'ca_old'))
    const { state } = (await (await start('gmail')).json()) as { state: string }
    const code = (await callback('gmail', `state=${state}&status=success`)).searchParams.get('code')

    await app.request('/personal-credentials/gmail/complete', {
      method: 'POST',
      headers: as('alice'),
      body: JSON.stringify({ state, code }),
    })
    await Bun.sleep(0)

    expect(saved).toEqual([expect.objectContaining({ composioAccountId: 'ca_new' })])
    expect(requests.map((r) => `${r.method} ${r.path}`)).toContain(
      'DELETE /connected_accounts/ca_old',
    )
  })

  test.each([true, false])(
    'a team with its own Google client keeps using it, Google Composio %s',
    async (googleEnabled) => {
      config.byos.composio.googleEnabled = googleEnabled
      teamClient = {
        clientId: 'team.apps.googleusercontent.com',
        encryptedClientSecret: fakeSeal('s'),
      }
      const { authorizeUrl } = (await (await start('gmail')).json()) as { authorizeUrl: string }

      expect(new URL(authorizeUrl).host).toBe('accounts.google.com')
      expect(requests).toHaveLength(0)
    },
  )

  test('without the server key (self-hosted) a team without a client is told to add one', async () => {
    Object.assign(config.byos.composio, noComposio)
    const res = await start('gmail')

    expect(res.status).toBe(409)
    expect(await res.json()).toEqual({ code: 'google_oauth_client_not_configured' })
    expect(requests).toHaveLength(0)
  })

  test.each([...GOOGLE_PROVIDERS])(
    '%s needs a team client when Google Composio is disabled',
    async (provider) => {
      config.byos.composio.googleEnabled = false
      const res = await start(provider)

      expect(res.status).toBe(409)
      expect(await res.json()).toEqual({ code: 'google_oauth_client_not_configured' })
      expect(requests).toHaveLength(0)
      expect(pending).toHaveLength(0)
    },
  )

  test('a pending Google Composio callback cannot stage a grant after Google Composio is disabled', async () => {
    const { state } = (await (await start('gmail')).json()) as { state: string }

    requests.length = 0
    config.byos.composio.googleEnabled = false
    const link = await callback('gmail', `state=${state}&status=success`)

    expect(link.searchParams.get('error')).toBe('personal_credential_not_configured')
    expect(link.searchParams.get('code')).toBeNull()
    expect(requests).toHaveLength(0)
    expect(saved).toHaveLength(0)
  })

  test('a staged Google Composio grant cannot be claimed after Google Composio is disabled', async () => {
    const { state } = (await (await start('gmail')).json()) as { state: string }
    const code = (await callback('gmail', `state=${state}&status=success`)).searchParams.get('code')

    requests.length = 0
    config.byos.composio.googleEnabled = false
    const res = await app.request('/personal-credentials/gmail/complete', {
      method: 'POST',
      headers: as('alice'),
      body: JSON.stringify({ state, code }),
    })

    expect(res.status).toBe(503)
    expect(await res.json()).toEqual({ code: 'personal_credential_not_configured' })
    expect(requests).toHaveLength(0)
    expect(saved).toHaveLength(0)
  })

  test.each([true, false])(
    'disconnecting deletes the Composio connection, Google Composio %s',
    async (googleEnabled) => {
      config.byos.composio.googleEnabled = googleEnabled
      saved.push(connection('alice', 'gmail', 'ca_1'), connection('alice', 'google-drive', 'ca_2'))
      const res = await app.request(`/personal-credentials/gmail?teamId=${TEAM}`, {
        method: 'DELETE',
        headers: as('alice'),
      })

      expect(res.status).toBe(204)
      expect(requests.map((r) => `${r.method} ${r.path}`)).toEqual([
        'DELETE /connected_accounts/ca_1',
      ])
      expect(saved).toEqual([expect.objectContaining({ provider: 'google-drive' })])
    },
  )
})

// The conversation's selection, as its document stores it.
let selected: string[] = []
let allCredentials = false
let omitPersonalSelection = false

useAgentDb({
  getConversationBySessionId: async () => ({
    userId: 'owner',
    credentialAccess: omitPersonalSelection
      ? undefined
      : {
          personalCredentialIds: selected,
          ...(allCredentials ? { allCredentials: true } : {}),
        },
  }),
})

describe('agents running tools through Composio', () => {
  beforeEach(() => {
    saved.push(connection('owner', 'gmail', 'ca_owner'))
    selected = ['gmail', 'google-drive', 'google-calendar']
    allCredentials = false
    omitPersonalSelection = false
  })

  test('nothing runs without the conversation’s selection', async () => {
    selected = ['google-calendar']
    const res = await execute(await turn('owner', true), { tool: 'GMAIL_FETCH_EMAILS' })

    expect(res.status).toBe(403)
    expect(await res.json()).toEqual({ code: 'personal_credential_not_selected' })
    expect(requests).toHaveLength(0)
  })

  test('the token handout points the agent at execute instead of handing out a token', async () => {
    const res = await app.request('/personal-credentials/gmail/token', {
      headers: { Authorization: `Bearer ${await turn('owner', true)}` },
    })

    expect(res.status).toBe(409)
    expect(await res.json()).toEqual({ code: 'personal_credential_via_composio' })
  })

  test.each([
    { provider: 'gmail', tool: 'GMAIL_FETCH_EMAILS' },
    { provider: 'google-drive', tool: 'GOOGLEDRIVE_FIND_FILE' },
    { provider: 'google-calendar', tool: 'GOOGLECALENDAR_EVENTS_LIST' },
  ] as const)(
    'an existing $provider connection cannot run when Google Composio is disabled',
    async ({ provider, tool }) => {
      saved.length = 0
      saved.push(connection('owner', provider, 'ca_owner'))
      config.byos.composio.googleEnabled = false
      const token = await turn('owner', true)
      const handout = await app.request(`/personal-credentials/${provider}/token`, {
        headers: { Authorization: `Bearer ${token}` },
      })
      const res = await execute(token, { tool })

      expect(handout.status).toBe(409)
      expect(await handout.json()).toEqual({ code: 'personal_credential_via_composio' })
      expect(res.status).toBe(503)
      expect(await res.json()).toEqual({ code: 'personal_credential_not_configured' })
      expect(requests).toHaveLength(0)
    },
  )

  test('a tool Composio does not know is a 404 for the caller, not a backend 502', async () => {
    const res = await execute(await turn('owner', true), { tool: 'GMAIL_NO_SUCH_TOOL' })

    expect(res.status).toBe(404)
    expect(await res.json()).toEqual({ code: 'composio_request_failed' })
  })

  test('runs a Gmail tool as the session owner, with the server key', async () => {
    const res = await execute(await turn('owner', true), {
      tool: 'GMAIL_FETCH_EMAILS',
      arguments: { query: 'is:unread' },
    })

    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ successful: true, data: { ok: 1 }, error: null })
    expect(
      requests.filter((request) => request.path === '/tools/execute/GMAIL_FETCH_EMAILS'),
    ).toEqual([
      {
        method: 'POST',
        path: '/tools/execute/GMAIL_FETCH_EMAILS',
        key: 'composio-key',
        body: {
          connected_account_id: 'ca_owner',
          user_id: `${TEAM}:owner`,
          arguments: { query: 'is:unread' },
          version: '20261120_00',
        },
      },
    ])
  })

  test.each([
    { label: 'custom', configId: 'ac_custom_gmail', managed: false },
    { label: 'managed', configId: 'ac_gmail', managed: true },
  ])(
    'an existing $label Google account runs despite another candidate config',
    async ({ configId, managed }) => {
      saved[0]!.composioAuthConfigId = configId
      saved[0]!.composioAuthScheme = 'OAUTH2'
      genericConfigs = [
        {
          id: configId,
          auth_scheme: 'OAUTH2',
          is_composio_managed: managed,
          status: 'ENABLED',
          toolkit: { slug: 'gmail' },
        },
        {
          id: 'ac_unrelated_gmail',
          auth_scheme: 'OAUTH2',
          is_composio_managed: true,
          status: 'ENABLED',
          toolkit: { slug: 'gmail' },
        },
      ]

      const res = await execute(await turn('owner', true), { tool: 'GMAIL_FETCH_EMAILS' })

      expect(res.status).toBe(200)
      expect(requests.filter((request) => request.path.startsWith('/tools/execute/'))).toHaveLength(
        1,
      )
    },
  )

  test('a disabled actual Google config is not replaced by an enabled unrelated config', async () => {
    saved[0]!.composioAuthConfigId = 'ac_disabled_gmail'
    saved[0]!.composioAuthScheme = 'OAUTH2'
    genericConfigs = [
      {
        id: 'ac_disabled_gmail',
        auth_scheme: 'OAUTH2',
        is_composio_managed: true,
        status: 'DISABLED',
        toolkit: { slug: 'gmail' },
      },
      {
        id: 'ac_unrelated_gmail',
        auth_scheme: 'OAUTH2',
        is_composio_managed: true,
        status: 'ENABLED',
        toolkit: { slug: 'gmail' },
      },
    ]

    const res = await execute(await turn('owner', true), { tool: 'GMAIL_FETCH_EMAILS' })

    expect(res.status).toBe(409)
    expect(requests.filter((request) => request.path.startsWith('/tools/execute/'))).toHaveLength(0)
  })

  test('a changed actual Google config never falls back to the stored pin', async () => {
    saved[0]!.composioAuthConfigId = 'ac_gmail'
    saved[0]!.composioAuthScheme = 'OAUTH2'
    accountConfigOverride = 'ac_changed'

    const res = await execute(await turn('owner', true), { tool: 'GMAIL_FETCH_EMAILS' })

    expect(res.status).toBe(409)
    expect(requests.filter((request) => request.path.startsWith('/tools/execute/'))).toHaveLength(0)
  })

  test('a direct OAuth account of the same member never takes part in execute', async () => {
    const { composioAccountId: _, ...direct } = connection('owner', 'gmail', 'direct')

    saved.push(direct)

    const res = await execute(await turn('owner', true), { tool: 'GMAIL_FETCH_EMAILS' })

    expect(res.status).toBe(200)
    expect(
      requests.find((request) => request.path === '/tools/execute/GMAIL_FETCH_EMAILS')?.body,
    ).toMatchObject({ connected_account_id: 'ca_owner' })
  })

  test('runs a Google Calendar tool through the Calendar connection', async () => {
    saved.push(connection('owner', 'google-calendar', 'ca_cal'))
    const res = await execute(await turn('owner', true), { tool: 'GOOGLECALENDAR_EVENTS_LIST' })

    expect(res.status).toBe(200)
    expect(
      requests.find((request) => request.path === '/tools/execute/GOOGLECALENDAR_EVENTS_LIST'),
    ).toMatchObject({
      path: '/tools/execute/GOOGLECALENDAR_EVENTS_LIST',
      body: { connected_account_id: 'ca_cal' },
    })
  })

  test('refuses permanent mail deletion and invalid legacy Google tool names', async () => {
    const token = await turn('owner', true)

    for (const tool of ['GMAIL_DELETE_MESSAGE', 'gmail_send_email']) {
      const res = await execute(token, { tool })

      expect(res.status).toBe(400)
    }
    expect(requests).toHaveLength(0)
  })

  test('Calendar runs event tools only, as a calendar.events grant would', () => {
    for (const tool of [
      'GOOGLECALENDAR_EVENTS_LIST',
      'GOOGLECALENDAR_CREATE_EVENT',
      'GOOGLECALENDAR_PATCH_EVENT',
      'GOOGLECALENDAR_DELETE_EVENT',
      'GOOGLECALENDAR_QUICK_ADD',
    ]) {
      expect(composioToolProvider(tool)).toBe('google-calendar')
    }
    for (const tool of [
      'GOOGLECALENDAR_ACL_INSERT',
      'GOOGLECALENDAR_ACL_PATCH',
      'GOOGLECALENDAR_ACL_UPDATE',
      'GOOGLECALENDAR_ACL_DELETE',
      'GOOGLECALENDAR_ACL_LIST',
      'GOOGLECALENDAR_ACL_GET',
      'GOOGLECALENDAR_ACL_WATCH',
      'GOOGLECALENDAR_LIST_ACL_RULES',
      'GOOGLECALENDAR_CREATE_CALENDAR',
      'GOOGLECALENDAR_DUPLICATE_CALENDAR',
      'GOOGLECALENDAR_CALENDARS_UPDATE',
      'GOOGLECALENDAR_PATCH_CALENDAR',
      'GOOGLECALENDAR_CALENDARS_DELETE',
      'GOOGLECALENDAR_CLEAR_CALENDAR',
      'GOOGLECALENDAR_CALENDAR_LIST_INSERT',
      'GOOGLECALENDAR_CALENDAR_LIST_DELETE',
      'GOOGLECALENDAR_SETTINGS_LIST',
      'GOOGLECALENDAR_EVENTS_WATCH',
    ]) {
      expect(composioToolProvider(tool)).toBeNull()
    }
  })

  test('a teammate’s message, another team, or an unconnected toolkit gets nothing', async () => {
    const teammate = await execute(await turn('teammate', true), { tool: 'GMAIL_FETCH_EMAILS' })

    expect(teammate.status).toBe(403)
    expect(await teammate.json()).toEqual({ code: 'personal_credential_owner_only' })
    expect(
      (await execute(await turn('owner', true, OTHER_TEAM), { tool: 'GMAIL_FETCH_EMAILS' })).status,
    ).toBe(404)
    expect(
      (await execute(await turn('owner', true), { tool: 'GOOGLEDRIVE_FIND_FILE' })).status,
    ).toBe(404)
    // A signed-in session is not a conversation token.
    expect((await execute('not-a-token', { tool: 'GMAIL_FETCH_EMAILS' })).status).toBe(403)
    expect(requests).toHaveLength(0)
  })

  test.each([
    { tool: 'PLAID_CREATE_TRANSFER', provider: 'composio:plaid', toolkit: 'plaid' },
    { tool: 'PLAID_CREATE_PAYMENT', provider: 'composio:plaid', toolkit: 'plaid' },
    { tool: 'QUICKBOOKS_DELETE_INVOICE', provider: 'composio:quickbooks', toolkit: 'quickbooks' },
    {
      tool: 'QUICKBOOKS_EXPORT_CREDENTIALS',
      provider: 'composio:quickbooks',
      toolkit: 'quickbooks',
    },
    {
      tool: 'SLACK_CHANGE_PERMISSIONS',
      provider: 'composio:slack',
      toolkit: 'slack',
    },
    {
      tool: 'MYSTERY_OPERATION',
      provider: 'composio:mystery',
      toolkit: 'mystery',
    },
  ])(
    'hard-denied $tool makes zero provider execution calls',
    async ({ tool, provider, toolkit }) => {
      saved.push(genericConnection('owner', provider, toolkit, `ca_${toolkit}`))
      selected = [provider]

      const res = await execute(await turn('owner', true), { tool })

      expect(res.status).toBe(403)
      expect(await res.json()).toMatchObject({ code: 'tool_policy_denied' })
      expect(requests.filter((request) => request.path.startsWith('/tools/execute/'))).toHaveLength(
        0,
      )
      expect(brokerApprovalSpy).not.toHaveBeenCalled()
    },
  )

  test('ordinary write requires exact approval and executes once', async () => {
    saved.push(genericConnection('owner', 'composio:quickbooks', 'quickbooks', 'ca_quickbooks'))
    selected = ['composio:quickbooks']
    brokerApprovalSpy.mockImplementation(async () => ({ status: 'approved', waitId: 'wait-1' }))

    const res = await execute(await turn('owner', true), {
      tool: 'QUICKBOOKS_CREATE_INVOICE',
      connectionId: connectionIdOf(saved[1]!),
      arguments: { customer: 'Acme', amount: 125 },
    })

    expect(res.status).toBe(200)
    expect(brokerApprovalSpy).toHaveBeenCalledTimes(1)
    expect(brokerApprovalSpy.mock.calls[0]?.[1]).toMatchObject({
      binding: {
        userId: 'owner',
        teamId: TEAM,
        sessionId: 'conv-1',
        connectionId: connectionIdOf(saved[1]!),
        providerId: 'composio:quickbooks',
        toolkit: 'quickbooks',
        tool: 'QUICKBOOKS_CREATE_INVOICE',
        toolkitVersion: '20261120_00',
        schemaDigest: expect.any(String),
        policyVersion: expect.any(String),
        actionDigest: expect.any(String),
      },
      appName: 'QuickBooks',
      accountLabel: 'Connected account',
      riskClass: 'write',
    })
    expect(requests.filter((request) => request.path.startsWith('/tools/execute/'))).toHaveLength(1)
  })

  test.each([
    {
      tool: 'FACEBOOK_SEND_POST',
      risk: 'publish',
      description: 'Retrieve records and send a post',
    },
    {
      tool: 'QUICKBOOKS_PAY_INVOICE',
      risk: 'money',
      description: 'Retrieve and pay the invoice',
    },
    {
      tool: 'QUICKBOOKS_CAPTURE_PAYMENT',
      risk: 'money',
      description: 'Get details and capture payment',
    },
    {
      tool: 'QUICKBOOKS_EXECUTE_ACTION',
      risk: 'unknown',
      description: 'Retrieve data and execute an action',
    },
  ])('readOnlyHint cannot hide $risk action $tool', async ({ tool, description }) => {
    const toolkit = tool.startsWith('FACEBOOK_') ? 'facebook' : 'quickbooks'
    const provider = `composio:${toolkit}`

    saved.push(genericConnection('owner', provider, toolkit, `ca_${toolkit}`))
    selected = [provider]
    toolTagsOverride = ['readOnlyHint']
    toolDescriptionOverride = description

    const res = await execute(await turn('owner', true), { tool })

    expect(res.status).toBe(403)
    expect(requests.filter((request) => request.path.startsWith('/tools/execute/'))).toHaveLength(0)
  })

  test('a raw HTTP proxy schema is denied with zero execution calls', async () => {
    saved.push(genericConnection('owner', 'composio:quickbooks', 'quickbooks', 'ca_quickbooks'))
    selected = ['composio:quickbooks']
    toolTagsOverride = ['readOnlyHint']
    toolInputParametersOverride = {
      type: 'object',
      title: 'HTTPGetResourceRequest',
      required: ['url', 'method', 'headers'],
      properties: {
        url: { type: 'string' },
        method: { type: 'string' },
        headers: { type: 'object' },
      },
    }

    const res = await execute(await turn('owner', true), { tool: 'QUICKBOOKS_FETCH_DATA' })

    expect(res.status).toBe(403)
    expect(requests.filter((request) => request.path.startsWith('/tools/execute/'))).toHaveLength(0)
  })

  test.each(liveReads)('live read $slug still executes once', async (live) => {
    const toolkit = live.toolkit.slug
    const provider = `composio:${toolkit}`

    saved.push(genericConnection('owner', provider, toolkit, `ca_${toolkit}`))
    selected = [provider]
    toolVersion = live.version
    toolNameOverride = live.name
    toolTagsOverride = live.tags
    toolDescriptionOverride = live.description
    toolInputParametersOverride = live.input_parameters

    const res = await execute(await turn('owner', true), { tool: live.slug })

    expect(res.status).toBe(200)
    expect(requests.filter((request) => request.path.startsWith('/tools/execute/'))).toHaveLength(1)
  })

  test('a concrete ordinary data read executes with its checked version', async () => {
    saved.push(genericConnection('owner', 'composio:quickbooks', 'quickbooks', 'ca_quickbooks'))
    selected = ['composio:quickbooks']

    const res = await execute(await turn('owner', true), { tool: 'QUICKBOOKS_GET_INVOICE' })

    expect(res.status).toBe(200)
    expect(
      requests.find((request) => request.path === '/tools/execute/QUICKBOOKS_GET_INVOICE')?.body,
    ).toMatchObject({ version: '20261120_00' })
  })

  test.each(['version', 'schema'] as const)(
    'missing %s is rejected before account/provider execution',
    async (field) => {
      saved.push(genericConnection('owner', 'composio:quickbooks', 'quickbooks', 'ca_quickbooks'))
      selected = ['composio:quickbooks']
      if (field === 'version') toolVersion = null
      else toolInputParametersOverride = null

      const res = await execute(await turn('owner', true), { tool: 'QUICKBOOKS_GET_INVOICE' })

      expect(res.status).toBe(409)
      expect(await res.json()).toEqual({ code: 'tool_metadata_changed' })
      expect(requests.filter((request) => request.path.startsWith('/tools/execute/'))).toHaveLength(
        0,
      )
    },
  )

  test('publication requires exact approval and executes once', async () => {
    saved.push(genericConnection('owner', 'composio:facebook', 'facebook', 'ca_facebook'))
    selected = ['composio:facebook']
    brokerApprovalSpy.mockImplementation(async () => ({ status: 'approved', waitId: 'wait-post' }))

    const res = await execute(await turn('owner', true), {
      tool: 'FACEBOOK_CREATE_POST',
      arguments: { message: 'hello', pageId: '1' },
    })

    expect(res.status).toBe(200)
    expect(brokerApprovalSpy).toHaveBeenCalledTimes(1)
    expect(brokerApprovalSpy.mock.calls[0]?.[1]).toMatchObject({ riskClass: 'publish' })
    expect(requests.filter((request) => request.path.startsWith('/tools/execute/'))).toHaveLength(1)
  })

  test('tool metadata drift after approval makes zero provider execution calls', async () => {
    saved.push(genericConnection('owner', 'composio:quickbooks', 'quickbooks', 'ca_quickbooks'))
    selected = ['composio:quickbooks']
    brokerApprovalSpy.mockImplementation(async () => {
      toolVersion = '20261121_00'

      return { status: 'approved', waitId: 'wait-1' }
    })

    const res = await execute(await turn('owner', true), {
      tool: 'QUICKBOOKS_CREATE_INVOICE',
      arguments: { amount: 10 },
    })

    expect(res.status).toBe(409)
    expect(await res.json()).toEqual({ code: 'action_changed' })
    expect(requests.filter((request) => request.path.startsWith('/tools/execute/'))).toHaveLength(0)
  })

  test.each(['denied', 'expired', 'unavailable'] as const)(
    'a %s approval makes zero provider execution calls',
    async (status) => {
      saved.push(genericConnection('owner', 'composio:quickbooks', 'quickbooks', 'ca_quickbooks'))
      selected = ['composio:quickbooks']
      brokerApprovalSpy.mockImplementation(async () =>
        status === 'unavailable' ? { status: 'unavailable' } : { status, waitId: 'wait-1' },
      )

      const res = await execute(await turn('owner', true), {
        tool: 'QUICKBOOKS_CREATE_INVOICE',
        arguments: { amount: 1 },
      })

      expect(res.status).toBe(403)
      expect(requests.filter((request) => request.path.startsWith('/tools/execute/'))).toHaveLength(
        0,
      )
    },
  )

  test('allCredentials grants a generic provider while a legacy missing selection does not', async () => {
    saved.push(genericConnection('owner', 'composio:quickbooks', 'quickbooks', 'ca_quickbooks'))
    selected = []
    allCredentials = true
    const all = await execute(await turn('owner', true), { tool: 'QUICKBOOKS_GET_INVOICE' })

    expect(all.status).toBe(200)
    const before = requests.filter((request) => request.path.startsWith('/tools/execute/')).length

    allCredentials = false
    omitPersonalSelection = true
    const legacy = await execute(await turn('owner', true), { tool: 'QUICKBOOKS_GET_INVOICE' })

    expect(legacy.status).toBe(403)
    expect(await legacy.json()).toEqual({ code: 'personal_credential_not_selected' })
    expect(requests.filter((request) => request.path.startsWith('/tools/execute/'))).toHaveLength(
      before,
    )
  })

  test('agent tool search is selected-provider scoped, bounded, and has no execution side effect', async () => {
    saved.push(genericConnection('owner', 'composio:quickbooks', 'quickbooks', 'ca_quickbooks'))
    selected = ['composio:quickbooks']
    const res = await app.request('/composio/tools?providerId=composio%3Aquickbooks&limit=1', {
      headers: { Authorization: `Bearer ${await turn('owner', true)}` },
    })

    expect(res.status).toBe(200)
    const page = (await res.json()) as { nextCursor: string }
    const cursor = page.nextCursor

    expect(page).toMatchObject({
      providerId: 'composio:quickbooks',
      toolkit: 'quickbooks',
      entries: [{ slug: 'QUICKBOOKS_GET_INVOICE', availability: 'allowed' }],
      counts: { tools: 2, read: 1, approvalRequired: 1, serverDenied: 0 },
      nextCursor: expect.any(String),
    })
    expect(requests.some((request) => request.path.startsWith('/tools/execute/'))).toBe(false)

    const second = await app.request(
      `/composio/tools?providerId=composio%3Aquickbooks&limit=1&cursor=${encodeURIComponent(cursor)}`,
      { headers: { Authorization: `Bearer ${await turn('owner', true)}` } },
    )

    const secondPage = await second.json()

    expect(second.status).toBe(200)
    expect(secondPage).toMatchObject({
      entries: [{ slug: 'QUICKBOOKS_CREATE_INVOICE' }],
      nextCursor: null,
    })
  })

  test('the business rollout switch blocks generic tools and execute with zero provider calls', async () => {
    saved.push(genericConnection('owner', 'composio:quickbooks', 'quickbooks', 'ca_quickbooks'))
    selected = ['composio:quickbooks']
    config.byos.composio.businessConnectorsEnabled = false
    const token = await turn('owner', true)

    const tools = await app.request('/composio/tools?providerId=composio%3Aquickbooks', {
      headers: { Authorization: `Bearer ${token}` },
    })
    const executed = await execute(token, { tool: 'QUICKBOOKS_GET_INVOICE' })
    const listed = await app.request('/personal-credentials', { headers: as('owner') })

    expect(tools.status).toBe(404)
    expect(executed.status).toBe(404)
    expect(((await listed.json()) as { credentials: unknown[] }).credentials).toContainEqual(
      expect.objectContaining({ provider: 'composio:quickbooks' }),
    )
    expect(requests).toEqual([])
  })

  test('the business switch does not disable an existing legacy Gmail connection', async () => {
    config.byos.composio.businessConnectorsEnabled = false
    const res = await execute(await turn('owner', true), { tool: 'GMAIL_FETCH_EMAILS' })

    expect(res.status).toBe(200)
    expect(requests.filter((request) => request.path.startsWith('/tools/execute/'))).toHaveLength(1)
  })

  test('agent tool search rejects duplicate generic Google identities', async () => {
    const res = await app.request('/composio/tools?providerId=composio%3Agmail', {
      headers: { Authorization: `Bearer ${await turn('owner', true)}` },
    })

    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ code: 'duplicate_generic_provider' })
    expect(requests).toHaveLength(0)
  })

  test('ambiguous accounts, another owner, and a changed auth binding never execute', async () => {
    saved.push(
      genericConnection('owner', 'composio:quickbooks', 'quickbooks', 'ca_one'),
      genericConnection('owner', 'composio:quickbooks', 'quickbooks', 'ca_two'),
      genericConnection('other', 'composio:quickbooks', 'quickbooks', 'ca_other'),
    )
    selected = ['composio:quickbooks']

    expect(
      (await execute(await turn('owner', true), { tool: 'QUICKBOOKS_GET_INVOICE' })).status,
    ).toBe(409)
    expect(
      (
        await execute(await turn('owner', true), {
          tool: 'QUICKBOOKS_GET_INVOICE',
          connectionId: connectionIdOf(saved[3]!),
        })
      ).status,
    ).toBe(404)
    saved[1]!.composioAuthConfigId = 'ac_changed'
    accountConfigOverride = 'ac_from_account'
    expect(
      (
        await execute(await turn('owner', true), {
          tool: 'QUICKBOOKS_GET_INVOICE',
          connectionId: connectionIdOf(saved[1]!),
        })
      ).status,
    ).toBe(409)
    expect(requests.filter((request) => request.path.startsWith('/tools/execute/'))).toHaveLength(0)
  })
})
