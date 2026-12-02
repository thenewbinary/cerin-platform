import { afterAll, beforeEach, describe, expect, spyOn, test } from 'bun:test'
import { Hono } from 'hono'

import { config } from '@/config'
import { resetComposioCatalogCacheForTests } from '@/lib/composio-catalog'
import { resetComposioLogoCacheForTests } from '@/lib/composio-logo'

import { connectorLogosRoutes } from './connector-logos'

const app = new Hono()

app.route('/connector-logos', connectorLogosRoutes)

const originalKey = config.byos.composio.apiKey
const originalEnabled = config.byos.composio.businessConnectorsEnabled
const SVG_BYTES = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"></svg>')

let currentToolkits: Record<string, unknown>[] = []
let logoResponses = new Map<string, () => Response>()
let logoFetchCount = 0

function urlOf(input: Parameters<typeof fetch>[0]): string {
  if (typeof input === 'string') return input
  if (input instanceof URL) return input.href

  return input.url
}

const fetchSpy = spyOn(globalThis, 'fetch').mockImplementation(((
  input: Parameters<typeof fetch>[0],
) => {
  const url = urlOf(input)

  if (url.includes('/toolkits?')) {
    return Promise.resolve(Response.json({ items: currentToolkits, next_cursor: null }))
  }
  if (url.includes('/auth_configs?')) {
    return Promise.resolve(Response.json({ items: [], next_cursor: null }))
  }
  logoFetchCount += 1
  const handler = logoResponses.get(url)

  return Promise.resolve(handler ? handler() : new Response('not found', { status: 404 }))
}) as typeof fetch)

afterAll(() => {
  fetchSpy.mockRestore()
  config.byos.composio.apiKey = originalKey
  config.byos.composio.businessConnectorsEnabled = originalEnabled
  resetComposioCatalogCacheForTests()
  resetComposioLogoCacheForTests()
})

beforeEach(() => {
  config.byos.composio.apiKey = 'test-composio-key'
  config.byos.composio.businessConnectorsEnabled = true
  resetComposioCatalogCacheForTests()
  resetComposioLogoCacheForTests()
  logoFetchCount = 0
  logoResponses = new Map()
  currentToolkits = [
    {
      slug: 'quickbooks',
      name: 'QuickBooks',
      auth_schemes: ['OAUTH2'],
      composio_managed_auth_schemes: ['OAUTH2'],
      meta: { logo: 'https://logos.composio.dev/api/quickbooks' },
    },
    {
      slug: 'bad_scheme',
      name: 'Bad Scheme',
      auth_schemes: ['OAUTH2'],
      composio_managed_auth_schemes: ['OAUTH2'],
      meta: { logo: 'http://logos.composio.dev/insecure.svg' },
    },
    {
      slug: 'private_host',
      name: 'Private Host',
      auth_schemes: ['OAUTH2'],
      composio_managed_auth_schemes: ['OAUTH2'],
      meta: { logo: 'https://127.0.0.1/logo.svg' },
    },
    {
      slug: 'html_payload',
      name: 'HTML Payload',
      auth_schemes: ['OAUTH2'],
      composio_managed_auth_schemes: ['OAUTH2'],
      meta: { logo: 'https://logos.composio.dev/api/html_payload' },
    },
  ]
})

describe('GET /connector-logos/:toolkit', () => {
  test('proxies a valid Composio logo with sandboxed headers and caches it', async () => {
    logoResponses.set(
      'https://logos.composio.dev/api/quickbooks',
      () => new Response(SVG_BYTES, { status: 200, headers: { 'content-type': 'image/svg+xml' } }),
    )

    const first = await app.request('/connector-logos/quickbooks')
    const second = await app.request('/connector-logos/quickbooks')

    expect(first.status).toBe(200)
    expect(first.headers.get('content-type')).toBe('image/svg+xml')
    expect(first.headers.get('x-content-type-options')).toBe('nosniff')
    expect(first.headers.get('content-security-policy')).toBe("default-src 'none'; sandbox")
    expect(await first.text()).toBe('<svg xmlns="http://www.w3.org/2000/svg"></svg>')
    expect(second.status).toBe(200)
    expect(logoFetchCount).toBe(1)
  })

  test('rejects invalid slugs, unsafe logo URLs, and non-image responses with 404', async () => {
    logoResponses.set(
      'https://logos.composio.dev/api/html_payload',
      () =>
        new Response('<html>nope</html>', {
          status: 200,
          headers: { 'content-type': 'text/html' },
        }),
    )

    expect((await app.request('/connector-logos/INVALID!')).status).toBe(404)
    expect((await app.request('/connector-logos/unknown_app')).status).toBe(404)
    expect((await app.request('/connector-logos/bad_scheme')).status).toBe(404)
    expect((await app.request('/connector-logos/private_host')).status).toBe(404)
    expect((await app.request('/connector-logos/html_payload')).status).toBe(404)
    expect(logoFetchCount).toBe(1)
  })
})
