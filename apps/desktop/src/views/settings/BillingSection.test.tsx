import assert from 'node:assert/strict'

import { QueryClientProvider } from '@tanstack/react-query'
import { test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { BillingSummary, BoxUsage } from '../../api/device-types'

const dom = new Window()
const neverResponds = () =>
  new Promise<never>(() => {
    /* Unrelated API calls stay pending. */
  })
const browser: Record<string, unknown> = {
  window: dom,
  navigator: dom.navigator,
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis)) browser[key] = Reflect.get(dom, key)
for (const [key, value] of Object.entries(browser))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })

const { queryClient } = await import('../../lib/query/client')
const { BillingSection } = await import('./BillingSection')
const { createRoot } = await import('react-dom/client')

const usage = (limitVcpus: number): BoxUsage => ({
  limitVcpus,
  subscribed: true,
  usedVcpus: 0,
  boxVcpus: 2,
  boxes: [],
  billingUrl: 'https://billing.example',
})
const plan = (vcpus: number, baseVcpus: number | null): BillingSummary['plan'] => ({
  vcpus,
  baseVcpus,
  hasBasePlan: baseVcpus !== null,
  status: 'active',
  currentPeriodEnd: null,
  cancelAt: null,
  card: null,
})

/** The section for an administrator, the backend answering usage and the billing summary. */
async function render(limitVcpus: number, summary: () => Promise<BillingSummary>) {
  const checkouts: string[] = []

  Object.assign(dom, {
    api: new Proxy(
      {},
      {
        get: (_, name) =>
          ({
            boxUsage: () => Promise.resolve(usage(limitVcpus)),
            boxBillingSummary: summary,
            boxBillingExtraBoxPage: (_teamId: string, target: string) => {
              checkouts.push(target)

              return neverResponds()
            },
          })[name as string] ?? neverResponds,
      },
    ),
  })
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  await act(() =>
    root.render(
      createElement(
        QueryClientProvider,
        { client: queryClient },
        createElement(BillingSection, { teamId: 'team', isAdmin: true }),
      ),
    ),
  )

  return {
    text: () => container.textContent ?? '',
    title: () => container.querySelector('h2')?.textContent,
    /** The plan card's first line: its name, allowance and price. */
    heading: () => container.querySelector('h2')?.parentElement?.textContent,
    current: () =>
      [...container.querySelectorAll('span')].find((span) => span.textContent === 'Current')
        ?.previousElementSibling?.textContent,
    click: async (label: string) => {
      const button = [...container.querySelectorAll('button')].find((b) =>
        b.textContent?.includes(label),
      )

      assert.ok(button, label)
      await act(() => (button as unknown as HTMLElement).click())
    },
    checkouts,
    unmount: async () => {
      await act(() => root.unmount())
      container.remove()
      queryClient.clear()
    },
  }
}

test('a standalone box alone is not Starter, and buys standalone boxes', async () => {
  const view = await render(2, () => Promise.resolve({ plan: plan(2, null), invoices: [] }))

  assert.equal(view.title(), 'Standalone Cerin Box')
  assert.ok(!view.heading()?.includes('$29'))
  assert.equal(view.current(), undefined)
  assert.ok(!view.text().includes('member rate'))
  await view.click('Buy standalone 2 vCPU box · $20/mo')
  assert.deepEqual(view.checkouts, ['cerin_box_standalone_2vcpu_monthly'])
  await view.unmount()
})

test('Starter plus an extra box is Starter, and buys extra boxes at the member rate', async () => {
  const view = await render(4, () => Promise.resolve({ plan: plan(4, 2), invoices: [] }))

  assert.equal(view.title(), 'Starter')
  assert.ok(view.heading()?.includes('$29'))
  assert.equal(view.current(), 'Starter')
  assert.ok(view.text().includes('can use 4 vCPU in total'))
  await view.click('Add +2 vCPU box · $15/mo (member rate)')
  assert.deepEqual(view.checkouts, ['cerin_box_addon_2vcpu_monthly'])
  await view.unmount()
})

test('until billing loads, or when it fails, no extra box is offered and no plan is guessed', async () => {
  for (const summary of [neverResponds, () => Promise.reject(new Error('offline'))]) {
    const view = await render(2, summary)

    assert.equal(view.title(), '2 vCPU')
    assert.equal(view.current(), undefined)
    assert.ok(!view.text().includes('$15/mo (member rate)'))
    assert.ok(!view.text().includes('$20/mo'))
    await view.unmount()
  }
})
