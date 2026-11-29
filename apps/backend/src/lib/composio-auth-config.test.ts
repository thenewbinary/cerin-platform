import { afterAll, afterEach, beforeEach, describe, expect, spyOn, test } from 'bun:test'

import { resolveExactComposioAuthConfig } from './composio'

import { config } from '@/config'

const saved = { ...config.byos.composio }
const fetchSpy = spyOn(globalThis, 'fetch')
let configs: Record<string, unknown>[] = []
let posts = 0

afterAll(() => {
  fetchSpy.mockRestore()
  Object.assign(config.byos.composio, saved)
})

beforeEach(() => {
  Object.assign(config.byos.composio, {
    apiKey: 'fixture-key',
    apiBaseUrl: 'https://backend.composio.dev/api/v3.1',
  })
  configs = []
  posts = 0
  fetchSpy.mockImplementation((async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input instanceof Request ? input.url : input))

    if (init?.method === 'POST' && url.pathname.endsWith('/auth_configs')) {
      posts++
      const body = JSON.parse(typeof init.body === 'string' ? init.body : '{}') as {
        toolkit: { slug: string }
        auth_config: { type: string; authScheme?: string }
      }

      configs.push({
        id: 'ac_created',
        auth_scheme: body.auth_config.authScheme ?? 'OAUTH2',
        is_composio_managed: body.auth_config.type === 'use_composio_managed_auth',
        status: 'ENABLED',
        toolkit: { slug: body.toolkit.slug },
      })

      return Response.json({ id: 'ac_created' }, { status: 201 })
    }
    if (url.pathname.endsWith('/auth_configs')) return Response.json({ items: configs })

    return Response.json({ error: { message: 'unexpected request' } }, { status: 404 })
  }) as typeof fetch)
})

afterEach(() => fetchSpy.mockClear())

describe('exact generic Composio auth configs', () => {
  test('pins the unique enabled managed config', async () => {
    configs = [
      {
        id: 'ac_gmail_expected',
        auth_scheme: 'OAUTH2',
        is_composio_managed: true,
        status: 'ENABLED',
        toolkit: { slug: 'gmail' },
      },
    ]

    expect(
      await resolveExactComposioAuthConfig({ toolkitSlug: 'gmail', mode: 'managed_oauth' }),
    ).toEqual({
      status: 'ready',
      id: 'ac_gmail_expected',
      scheme: 'OAUTH2',
      mode: 'managed_oauth',
    })
    expect(posts).toBe(0)
  })

  test('ambiguous configs fail rather than selecting the oldest', async () => {
    configs = ['ac_first', 'ac_second'].map((id) => ({
      id,
      auth_scheme: 'OAUTH2',
      is_composio_managed: true,
      status: 'ENABLED',
      toolkit: { slug: 'instagram' },
    }))

    expect(
      await resolveExactComposioAuthConfig({
        toolkitSlug: 'instagram',
        mode: 'managed_oauth',
      }),
    ).toEqual({ status: 'needs_setup', reason: 'auth_config_ambiguous' })
    expect(posts).toBe(0)
  })

  test('catalog-style resolution does not create a missing API-key config', async () => {
    expect(
      await resolveExactComposioAuthConfig({
        toolkitSlug: 'notion',
        mode: 'hosted_api_key',
      }),
    ).toEqual({ status: 'needs_setup', reason: 'auth_config_missing' })
    expect(posts).toBe(0)
  })

  test('an explicit start may create and then pin one empty hosted API-key config', async () => {
    expect(
      await resolveExactComposioAuthConfig({
        toolkitSlug: 'notion',
        mode: 'hosted_api_key',
        createIfMissing: true,
      }),
    ).toEqual({
      status: 'ready',
      id: 'ac_created',
      scheme: 'API_KEY',
      mode: 'hosted_api_key',
    })
    expect(posts).toBe(1)
  })

  test('DCR uses only an existing enabled config and never creates one', async () => {
    configs = [
      {
        id: 'ac_dcr',
        auth_scheme: 'DCR_OAUTH',
        is_composio_managed: false,
        status: 'ENABLED',
        toolkit: { slug: 'mercury_mcp' },
      },
    ]

    expect(
      await resolveExactComposioAuthConfig({
        toolkitSlug: 'mercury_mcp',
        mode: 'dcr_oauth',
        createIfMissing: true,
      }),
    ).toMatchObject({ status: 'ready', scheme: 'DCR_OAUTH' })
    expect(posts).toBe(0)
  })
})
