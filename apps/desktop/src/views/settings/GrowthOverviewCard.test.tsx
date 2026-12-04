import assert from 'node:assert/strict'

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { GrowthOverview } from '../../types/growth'
import type { ReactNode } from 'react'

// The menu renders inline, so its packs can be picked without a real popup.
mock.module('../../components/ui/menu', () => ({
  Menu: ({ children }: { children: ReactNode }) => createElement('div', null, children),
  MenuTrigger: ({ children }: { children: ReactNode }) =>
    createElement('button', { type: 'button' }, children),
  MenuContent: ({ children }: { children: ReactNode }) => createElement('div', null, children),
  MenuItem: ({ children, onClick }: { children: ReactNode; onClick: () => void }) =>
    createElement('div', { role: 'menuitem', onClick }, children),
}))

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
const checkouts: string[] = []
const opened: string[] = []

Object.assign(dom, {
  api: {
    atlasGetGrowthOverview: () => answer(),
    boxBillingCreditsPage: async (_teamId: string, pack: string) => {
      checkouts.push(pack)

      return { url: `https://checkout.example/${pack}` }
    },
    appOpenExternal: async (url: string) => {
      opened.push(url)
    },
  },
})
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

async function render(canBuy = false) {
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })

  await act(async () => {
    root.render(
      createElement(
        QueryClientProvider,
        { client },
        createElement(GrowthOverviewCard, { teamId: 'team-1', canBuy }),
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
  assert.match(text, /Cerin Boxes/)
  assert.match(text, /Configured · Northwind Studio/)
  assert.doesNotMatch(text, /OpenRouter/i)
  assert.equal(pill(container, 'Social Intel')?.getAttribute('title'), 'Connected')
  assert.equal(pill(container, 'Social Publishing')?.getAttribute('title'), 'Connected')
  assert.equal(pill(container, 'Voice Outreach')?.getAttribute('title'), 'Not connected')
  assert.equal(pill(container, 'Commerce')?.getAttribute('title'), 'Not connected')
  assert.match(text, /Capabilities/)
  assert.doesNotMatch(text, /Treg|Phonic|OpenCommerce|ScrapeCreators/)
  assert.doesNotMatch(text, /Buy credits/)
  await unmount()
})

test('an empty balance says so, and an admin can buy a credit pack', async () => {
  answer = async () => ({
    ...overview,
    modelRouter: { enabled: true, grantedUsd: 0, usedUsd: 0, remainingUsd: 0 },
  })
  const { container, unmount } = await render(true)
  const text = container.textContent ?? ''

  assert.match(text, /\$0\.00 balance/)
  assert.doesNotMatch(text, /Included with workspace/)
  assert.ok(
    [...container.querySelectorAll('button')].some((b) => b.textContent?.includes('Buy credits')),
  )
  const item = [...container.querySelectorAll('[role="menuitem"]')].find(
    (el) => el.textContent?.trim() === '$100.00 credits',
  ) as HTMLElement | undefined

  assert.ok(item)
  await act(async () => {
    item.click()
    await new Promise((resolve) => setTimeout(resolve, 0))
  })
  assert.deepEqual(checkouts, ['cerin_credits_100'])
  assert.deepEqual(opened, ['https://checkout.example/cerin_credits_100'])
  answer = async () => overview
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
  assert.match(container.textContent ?? '', /Cerin Boxes/)
  answer = async () => overview
  await unmount()
})
