import assert from 'node:assert/strict'

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { AtlasTeam } from '../../types'
import type { BusinessContextRecord } from '../../types/business-context'
import type { BootstrapBusinessResult } from '../../types/growth'

// Run with: cd apps/desktop && bun test src/views/settings/BrandKitQuickSetup.test.tsx

const toasts: { kind: string; title: unknown }[] = []

mock.module('../../components/ui/toast', () => ({
  toast: {
    success: (title: unknown) => toasts.push({ kind: 'success', title }),
    error: (title: unknown) => toasts.push({ kind: 'error', title }),
    apiError: (title: unknown) => toasts.push({ kind: 'apiError', title }),
  },
}))

// Loaded before the DOM globals exist, so analytics stays off as it does in the other tests.
const { BrandKitSection } = await import('./BrandKitSection')
const { unsavedDrafts } = await import('./brandKit')
const { queryKeys } = await import('../../lib/query/keys')
const { onDashboardsChanged } = await import('../../dashboards/dashboardEvents')
const { useDashboardData } = await import('../../dashboards/view/useDashboardData')

const team: AtlasTeam = { id: 'team-1', name: 'Workspace', role: 'EDITOR' }

const bootstrapped: BusinessContextRecord = {
  teamId: 'team-1',
  createdAt: '2026-12-02T00:00:00.000Z',
  updatedAt: '2026-12-02T00:00:00.000Z',
  companyName: 'Northwind Studio',
  websiteUrl: 'https://northwind.studio',
  tagline: 'Furniture, honestly made',
}

const ready: BootstrapBusinessResult = {
  context: bootstrapped,
  dashboard: { id: 'dash-9', name: 'Social Command Center' },
  createdDashboard: true,
  growthBotMissionPrompt: 'Mission: grow Northwind Studio on TikTok.',
  credits: { enabled: false, grantedUsd: 0, usedUsd: 0, remainingUsd: 0 },
  growthRails: { socialIntel: true, treg: false, phonicVoice: false, openCommerce: false },
}

const dom = new Window()
const calls: unknown[][] = []
let bootstrap: () => Promise<BootstrapBusinessResult> = async () => ready
let dashboardLists = 0

Object.assign(dom, {
  api: {
    atlasGetBusinessContext: async () => ({ configured: false, context: null }),
    atlasBootstrapBusiness: async (...args: unknown[]) => {
      calls.push(args)

      return bootstrap()
    },
    dashboardsList: async () => {
      dashboardLists += 1

      return dashboardLists > 1 ? [{ id: 'dash-9', name: 'Social Command Center' }] : []
    },
  },
})
for (const [key, value] of Object.entries({
  window: dom,
  document: dom.document,
  navigator: dom.navigator,
  HTMLElement: dom.HTMLElement,
  HTMLInputElement: dom.HTMLInputElement,
  CustomEvent: dom.CustomEvent,
  Element: dom.Element,
  Node: dom.Node,
  getComputedStyle: dom.getComputedStyle.bind(dom),
  requestAnimationFrame: dom.requestAnimationFrame.bind(dom),
  cancelAnimationFrame: dom.cancelAnimationFrame.bind(dom),
  IS_REACT_ACT_ENVIRONMENT: true,
}))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })

const { createRoot } = await import('react-dom/client')

const settle = () => act(async () => new Promise((resolve) => setTimeout(resolve, 0)))

async function mount() {
  unsavedDrafts.clear()
  calls.length = 0
  toasts.length = 0
  const client = new QueryClient()
  const opened: { prompt: string; options?: { send?: boolean } }[] = []
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  await act(async () => {
    root.render(
      createElement(
        QueryClientProvider,
        { client },
        createElement(BrandKitSection, {
          team,
          onOpenAgentChat: (prompt: string, options?: { send?: boolean }) =>
            opened.push({ prompt, options }),
        }),
      ),
    )
  })
  await settle()
  const button = (text: string) =>
    [...container.querySelectorAll('button')].find((b) => b.textContent?.trim() === text) as
      HTMLButtonElement | undefined
  const input = (placeholder: string) =>
    container.querySelector(`[placeholder="${placeholder}"]`) as unknown as HTMLInputElement
  const type = (placeholder: string, value: string) =>
    act(() => {
      const field = input(placeholder)
      const setter = Object.getOwnPropertyDescriptor(
        Object.getPrototypeOf(field) as object,
        'value',
      )?.set

      setter?.call(field, value)
      field.dispatchEvent(new dom.Event('input', { bubbles: true }) as unknown as Event)
    })
  const quickSetup = async () => {
    await type('https://yourcompany.com', 'northwind.studio')
    await act(() => button('Quick setup: Brand Kit + Social Studio')?.click())
  }

  return {
    client,
    container,
    opened,
    button,
    input,
    type,
    quickSetup,
    unmount: () => act(() => root.unmount()),
  }
}

test('Quick setup bootstraps an empty kit and offers the Growth Bot mission unsent', async () => {
  bootstrap = async () => ready
  const view = await mount()

  assert.ok(view.button('Extract from URL'), 'the preview-only extract stays available')
  await view.quickSetup()
  await settle()

  assert.deepEqual(calls, [['team-1', { url: 'northwind.studio', createSocialDashboard: true }]])
  assert.deepEqual(view.client.getQueryData(queryKeys.businessContext('team-1')), {
    configured: true,
    context: bootstrapped,
  })
  assert.equal(view.input('Acme Inc.').value, 'Northwind Studio')
  assert.equal(unsavedDrafts.has('team-1'), false)
  assert.equal(view.button('Quick setup: Brand Kit + Social Studio'), undefined)
  assert.equal(view.button('Save changes'), undefined, 'the bootstrapped kit is already saved')

  await act(() => view.button('Launch Growth Bot')?.click())
  assert.deepEqual(view.opened, [
    { prompt: 'Mission: grow Northwind Studio on TikTok.', options: { send: false } },
  ])
  await view.unmount()
})

test('a name typed before Quick setup is kept, and only the blanks are filled', async () => {
  bootstrap = async () => ready
  const view = await mount()

  await view.type('Acme Inc.', 'Mine Co')
  await view.quickSetup()
  await settle()

  assert.equal(view.input('Acme Inc.').value, 'Mine Co')
  assert.equal(unsavedDrafts.get('team-1')?.companyName, 'Mine Co')
  assert.equal(unsavedDrafts.get('team-1')?.tagline, 'Furniture, honestly made')
  assert.ok(view.button('Save changes'), 'the kept edit is left to review and save')
  assert.equal(
    (view.client.getQueryData(queryKeys.businessContext('team-1')) as { configured: boolean })
      .configured,
    true,
  )
  await view.unmount()
})

test('a name typed while Quick setup runs is kept', async () => {
  const pending = Promise.withResolvers<BootstrapBusinessResult>()

  bootstrap = () => pending.promise
  const view = await mount()

  await view.quickSetup()
  await view.type('Acme Inc.', 'Typed meanwhile')
  await act(async () => {
    pending.resolve(ready)
    await new Promise((resolve) => setTimeout(resolve, 0))
  })

  assert.equal(view.input('Acme Inc.').value, 'Typed meanwhile')
  assert.equal(unsavedDrafts.get('team-1')?.companyName, 'Typed meanwhile')
  assert.ok(view.button('Save changes'))
  await view.unmount()
})

test('a setup that returns no kit keeps the draft and announces no success', async () => {
  bootstrap = async () => ({ ...ready, context: null })
  const changes: string[] = []
  const stop = onDashboardsChanged('team-1', () => changes.push('team-1'))
  const view = await mount()

  await view.type('Acme Inc.', 'Mine Co')
  await view.quickSetup()
  await settle()

  assert.equal(view.input('Acme Inc.').value, 'Mine Co')
  assert.equal(unsavedDrafts.get('team-1')?.companyName, 'Mine Co')
  assert.equal(view.button('Launch Growth Bot'), undefined)
  assert.deepEqual(toasts, [{ kind: 'error', title: 'Couldn’t finish quick setup' }])
  assert.deepEqual(view.client.getQueryData(queryKeys.businessContext('team-1')), {
    configured: false,
    context: null,
  })
  assert.deepEqual(changes, ['team-1'], 'the dashboard it did create still joins the lists')
  stop()
  await view.unmount()
})

test('a dashboard made by Quick setup refreshes a mounted dashboard list', async () => {
  bootstrap = async () => ready
  dashboardLists = 0
  let names: string[] = []

  function Lists() {
    names = useDashboardData({ teamId: 'team-1', refreshKey: 0, selectedId: null }).dashboards.map(
      (d) => d.name,
    )

    return null
  }
  const host = dom.document.createElement('div')
  const listRoot = createRoot(host as unknown as HTMLElement)

  await act(async () => listRoot.render(createElement(Lists)))
  await settle()
  assert.deepEqual(names, [])

  const view = await mount()

  await view.quickSetup()
  await settle()
  await settle()
  assert.equal(dashboardLists, 2)
  assert.deepEqual(names, ['Social Command Center'])
  await view.unmount()
  await act(() => listRoot.unmount())
})
