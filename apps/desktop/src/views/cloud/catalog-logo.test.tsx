import assert from 'node:assert/strict'

import { afterEach, beforeEach, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

const dom = new Window()

for (const [key, value] of Object.entries({
  window: dom,
  document: dom.document,
  navigator: dom.navigator,
  HTMLElement: dom.HTMLElement,
  Element: dom.Element,
  Node: dom.Node,
  Event: dom.Event,
  IS_REACT_ACT_ENVIRONMENT: true,
})) {
  Object.defineProperty(globalThis, key, { configurable: true, value })
}

const { createRoot } = await import('react-dom/client')
const { ServiceMark } = await import('./catalog-logo')
const { resolveConnectorLogoSrc } = await import('./connectorLogoUrl')

beforeEach(() => {
  Object.defineProperty(dom, 'api', {
    configurable: true,
    value: { apiUrlSync: () => 'https://api.cerin.ai/v1' },
  })
})

afterEach(() => {
  Object.defineProperty(dom, 'api', { configurable: true, value: undefined })
})

async function mount(node: ReturnType<typeof createElement>) {
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container)

  await act(async () => {
    root.render(node)
  })

  return {
    container,
    unmount: async () => {
      await act(async () => {
        root.unmount()
      })
      container.remove()
    },
  }
}

test('renders bundled local icon when toolkit maps to a native mark', async () => {
  const view = await mount(
    createElement(ServiceMark, { provider: 'composio:slack', name: 'Slack' }),
  )
  const img = view.container.querySelector('img')

  assert.equal(img?.getAttribute('src'), '/slack.svg')
  await view.unmount()
})

test('renders backend-proxied logo for Composio catalog connectors and falls back on error', async () => {
  const view = await mount(
    createElement(ServiceMark, {
      iconKey: null,
      logoUrl: '/connector-logos/quickbooks',
      toolkit: 'quickbooks',
      name: 'QuickBooks',
    }),
  )
  const img = view.container.querySelector('img')

  assert.equal(img?.getAttribute('src'), 'https://api.cerin.ai/connector-logos/quickbooks')

  await act(async () => {
    img?.dispatchEvent(new dom.Event('error'))
  })

  assert.equal(view.container.querySelector('img'), null)
  assert.equal(view.container.textContent?.trim(), 'Q')
  await view.unmount()
})

test('derives proxied logo URL from composio provider when logoUrl is omitted and respects explicit null', () => {
  assert.equal(
    resolveConnectorLogoSrc({ provider: 'composio:instagram' }),
    'https://api.cerin.ai/connector-logos/instagram',
  )
  assert.equal(resolveConnectorLogoSrc({ provider: 'composio:instagram', logoUrl: null }), null)
})
