import assert from 'node:assert/strict'

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { GrowthOverview } from '../../types/growth'

// Run with: cd apps/desktop && bun test src/views/settings/GrowthOverviewCard.test.tsx

// Loaded before the DOM globals exist, so analytics stays off as it does in the other tests.
const { GrowthOverviewCard } = await import('./GrowthOverviewCard')

const overview: GrowthOverview = {
  rails: { socialIntel: true, treg: true, phonicVoice: false, openCommerce: false },
  cloudComputerProvider: 'fly',
  modelRouter: { enabled: true, grantedUsd: 25, usedUsd: 7.5, remainingUsd: 17.5 },
  businessContext: {
    configured: true,
    companyName: 'Northwind Studio',
    websiteUrl: 'https://northwind.studio',
  },
}

const dom = new Window()
let answer: () => Promise<GrowthOverview> = async () => overview

Object.assign(dom, { api: { atlasGetGrowthOverview: () => answer() } })
for (const [key, value] of Object.entries({
  window: dom,
  document: dom.document,
  navigator: dom.navigator,
  HTMLElement: dom.HTMLElement,
  Element: dom.Element,
  Node: dom.Node,
  getComputedStyle: dom.getComputedStyle.bind(dom),
  requestAnimationFrame: dom.requestAnimationFrame.bind(dom),
  cancelAnimationFrame: dom.cancelAnimationFrame.bind(dom),
  IS_REACT_ACT_ENVIRONMENT: true,
}))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })

const { createRoot } = await import('react-dom/client')

async function render() {
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })

  await act(async () => {
    root.render(
      createElement(
        QueryClientProvider,
        { client },
        createElement(GrowthOverviewCard, { teamId: 'team-1' }),
      ),
    )
  })
  await act(async () => new Promise((resolve) => setTimeout(resolve, 0)))

  return { container, unmount: () => act(() => root.unmount()) }
}

const pill = (container: HTMLElement, label: string) =>
  [...container.querySelectorAll('span[title]')].find((s) => s.textContent?.trim() === label)

test('shows the credits left, the Fly provider, the Brand Kit and each rail status', async () => {
  const { container, unmount } = await render()
  const text = container.textContent ?? ''

  assert.match(text, /Cerin AI Credits/)
  assert.match(text, /\$17\.50 remaining of \$25\.00/)
  assert.equal(container.querySelector('[role="progressbar"]')?.getAttribute('aria-valuenow'), '70')
  assert.match(text, /Fly Machines/)
  assert.match(text, /Configured · Northwind Studio/)
  assert.doesNotMatch(text, /OpenRouter/i)
  assert.equal(pill(container, 'Social Intel')?.getAttribute('title'), 'Connected')
  assert.equal(pill(container, 'Treg')?.getAttribute('title'), 'Connected')
  assert.equal(pill(container, 'Voice')?.getAttribute('title'), 'Not connected')
  assert.equal(pill(container, 'Commerce')?.getAttribute('title'), 'Not connected')
  await unmount()
})

test('the unfilled credits track is visible on the white card', async () => {
  const { container, unmount } = await render()

  assert.match(
    container.querySelector('[role="progressbar"]')?.parentElement?.className ?? '',
    /\bbg-line-control\b/,
  )
  await unmount()
})

test('while loading it never claims the services are not configured', async () => {
  answer = () => new Promise<GrowthOverview>(() => undefined)
  const { container, unmount } = await render()
  const text = container.textContent ?? ''

  assert.match(text, /Loading…/)
  assert.doesNotMatch(text, /Not configured|Not set up yet/)
  assert.equal(pill(container, 'Social Intel'), undefined)
  answer = async () => overview
  await unmount()
})

test('a failed read says so and retries, without faking unconfigured services', async () => {
  let reads = 0

  answer = async () => {
    reads += 1
    throw new Error('offline')
  }
  const { container, unmount } = await render()
  const text = container.textContent ?? ''

  assert.match(text, /Couldn’t load growth overview\./)
  assert.doesNotMatch(text, /Not configured|Not set up yet/)
  assert.equal(container.querySelector('[role="progressbar"]'), null)
  assert.equal(pill(container, 'Social Intel'), undefined)
  answer = async () => {
    reads += 1

    return overview
  }
  await act(async () => {
    ;(
      [...container.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Retry') as
        HTMLButtonElement | undefined
    )?.click()
    await new Promise((resolve) => setTimeout(resolve, 0))
  })
  assert.equal(reads, 2)
  assert.match(container.textContent ?? '', /Fly Machines/)
  answer = async () => overview
  await unmount()
})
