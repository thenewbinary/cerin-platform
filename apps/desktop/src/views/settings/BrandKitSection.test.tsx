import assert from 'node:assert/strict'

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { AtlasTeam } from '../../types'
import type { BusinessContextInput, BusinessContextRecord } from '../../types/business-context'

// Run with: cd apps/desktop && bun test src/views/settings/BrandKitSection.test.tsx

// Loaded before the DOM globals exist, so analytics stays off as it does in the other tests.
const { BrandKitSection } = await import('./BrandKitSection')

const team: AtlasTeam = { id: 'team-1', name: 'Workspace', role: 'EDITOR' }

const saved: BusinessContextRecord = {
  teamId: 'team-1',
  createdAt: '2026-11-01T00:00:00.000Z',
  updatedAt: '2026-11-02T00:00:00.000Z',
  companyName: 'Acme',
  websiteUrl: 'https://acme.test',
  tagline: 'Rockets, delivered',
  icp: { audience: 'Coyotes', painPoints: ['Roadrunners'] },
  brandKit: { colors: { primary: '#ff5500' }, toneOfVoice: ['Bold'], neverSay: ['synergy'] },
  products: [{ id: 'p1', name: 'Rocket skates', price: '$99' }],
  socialHandles: [{ platform: 'X', handle: '@acme' }],
}

const dom = new Window()
const calls: { method: string; args: unknown[] }[] = []

Object.assign(dom, {
  api: {
    atlasGetBusinessContext: async () => ({ configured: true, context: saved }),
    atlasSaveBusinessContext: async (teamId: string, input: BusinessContextInput) => {
      calls.push({ method: 'save', args: [teamId, input] })

      return { configured: true, context: { ...saved, ...input } }
    },
    atlasExtractBusinessContext: async (...args: unknown[]) => {
      calls.push({ method: 'extract', args })

      return {
        applied: true,
        draft: { companyName: 'Acme Rockets' },
        context: { ...saved, overview: 'We make rockets for coyotes.' },
      }
    },
  },
})
for (const [key, value] of Object.entries({
  window: dom,
  document: dom.document,
  navigator: dom.navigator,
  HTMLElement: dom.HTMLElement,
  HTMLInputElement: dom.HTMLInputElement,
  Element: dom.Element,
  Node: dom.Node,
  IS_REACT_ACT_ENVIRONMENT: true,
}))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })

const { createRoot } = await import('react-dom/client')

async function render() {
  calls.length = 0
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  await act(async () => {
    root.render(
      createElement(
        QueryClientProvider,
        { client: new QueryClient() },
        createElement(BrandKitSection, { team }),
      ),
    )
  })
  await act(async () => new Promise((resolve) => setTimeout(resolve, 0)))

  const input = (placeholder: string) =>
    container.querySelector(`[placeholder="${placeholder}"]`) as unknown as HTMLInputElement
  const button = (text: string) =>
    [...container.querySelectorAll('button')].find((b) => b.textContent?.trim() === text) as
      HTMLButtonElement | undefined

  return { container, input, button, unmount: () => act(() => root.unmount()) }
}

function type(field: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(
    Object.getPrototypeOf(field) as object,
    'value',
  )?.set

  setter?.call(field, value)
  field.dispatchEvent(new dom.Event('input', { bubbles: true }) as unknown as Event)
}

const settle = () => act(async () => new Promise((resolve) => setTimeout(resolve, 0)))

test('the saved brand kit fills the form, and Save waits for a change', async () => {
  const { container, input, button, unmount } = await render()

  assert.equal(input('Acme Inc.').value, 'Acme')
  assert.equal(input('The one line you lead with').value, 'Rockets, delivered')
  assert.equal(input('Heads of growth at Series A SaaS companies').value, 'Coyotes')
  assert.equal(input('#1a1a1a').value, '#ff5500')
  assert.equal(input('https://yourcompany.com').value, 'https://acme.test')
  assert.match(container.textContent ?? '', /Bold/)
  assert.match(container.textContent ?? '', /synergy/)
  assert.match(container.textContent ?? '', /Rocket skates/)
  assert.match(container.textContent ?? '', /@acme/)
  assert.equal(button('Save changes')?.disabled, true)
  await unmount()
})

test('Save sends the cleaned brand kit and keeps what the form does not edit', async () => {
  const { input, button, unmount } = await render()

  await act(() => type(input('The one line you lead with'), '  Faster rockets  '))
  await act(() => type(input('Confident, warm, plain-spoken…'), 'Plain, bold, '))
  assert.equal(button('Save changes')?.disabled, false)
  await act(() => button('Save changes')?.click())
  await settle()

  assert.equal(calls.length, 1)
  const [teamId, body] = calls[0].args as [string, BusinessContextInput]

  assert.equal(teamId, 'team-1')
  assert.equal(body.tagline, 'Faster rockets')
  assert.deepEqual(body.brandKit?.toneOfVoice, ['Bold', 'Plain'])
  assert.deepEqual(body.icp, { audience: 'Coyotes', painPoints: ['Roadrunners'] })
  assert.deepEqual(body.products, [{ id: 'p1', name: 'Rocket skates', price: '$99' }])
  assert.equal(button('Save changes')?.disabled, true)
  await unmount()
})

test('Extract from URL reads the site and fills the form from what it saved', async () => {
  const { container, input, button, unmount } = await render()

  await act(() => type(input('https://yourcompany.com'), 'https://acme.test/about'))
  await act(() => button('Extract from URL')?.click())
  await settle()

  assert.deepEqual(calls, [
    { method: 'extract', args: ['team-1', 'https://acme.test/about', true] },
  ])
  const overview = container.querySelector('textarea') as unknown as HTMLTextAreaElement

  assert.equal(overview.value, 'We make rockets for coyotes.')
  await unmount()
})
