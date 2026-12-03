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
const { unsavedDrafts } = await import('./brandKit')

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
// When set, a save waits for it, so a test can type while the save is in flight.
let saveGate: Promise<undefined> | null = null
// What the server holds: a save replaces it, and the next load reads it back.
let serverContext = saved

Object.assign(dom, {
  api: {
    atlasGetBusinessContext: async () => ({ configured: true, context: serverContext }),
    atlasSaveBusinessContext: async (teamId: string, input: BusinessContextInput) => {
      calls.push({ method: 'save', args: [teamId, input] })
      await saveGate
      serverContext = { ...serverContext, ...input }

      return { configured: true, context: serverContext }
    },
    atlasExtractBusinessContext: async (...args: unknown[]) => {
      calls.push({ method: 'extract', args })

      return {
        applied: false,
        draft: {
          companyName: 'Acme Rockets',
          tagline: 'Rockets for everyone',
          overview: 'We make rockets for coyotes.',
        },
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
  getComputedStyle: dom.getComputedStyle.bind(dom),
  requestAnimationFrame: dom.requestAnimationFrame.bind(dom),
  cancelAnimationFrame: dom.cancelAnimationFrame.bind(dom),
  IS_REACT_ACT_ENVIRONMENT: true,
}))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })

const { createRoot } = await import('react-dom/client')

/**
 * Mounts the section; `keepDrafts` keeps the unsaved drafts an earlier mount left behind,
 * and `client` shares one query cache between mounts as the app does.
 */
async function render({ keepDrafts = false, client = new QueryClient() } = {}) {
  calls.length = 0
  if (!keepDrafts) {
    unsavedDrafts.clear()
    serverContext = saved
  }
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  await act(async () => {
    root.render(
      createElement(QueryClientProvider, { client }, createElement(BrandKitSection, { team })),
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
  assert.equal(button('Save changes'), undefined, 'no save bar until something changes')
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
  assert.equal(button('Save changes'), undefined)
  await unmount()
})

test('Extract fills only the blanks and saves nothing until the user does', async () => {
  const { container, input, button, unmount } = await render()

  await act(() => type(input('The one line you lead with'), 'Unsaved tagline'))
  await act(() => type(input('https://yourcompany.com'), 'https://acme.test/about'))
  await act(() => button('Extract from URL')?.click())
  await settle()

  assert.deepEqual(calls, [
    { method: 'extract', args: ['team-1', 'https://acme.test/about', false] },
  ])
  const overview = container.querySelector('textarea') as unknown as HTMLTextAreaElement

  assert.equal(overview.value, 'We make rockets for coyotes.')
  assert.equal(input('The one line you lead with').value, 'Unsaved tagline')
  assert.equal(input('Acme Inc.').value, 'Acme')
  assert.equal(button('Save changes')?.disabled, false)
  await act(() => button('Save changes')?.click())
  await settle()

  const [, body] = calls[1].args as [string, BusinessContextInput]

  assert.equal(body.tagline, 'Unsaved tagline')
  assert.equal(body.overview, 'We make rockets for coyotes.')
  assert.equal(body.websiteUrl, 'https://acme.test/about')
  await unmount()
})

test('an edit typed while Save is in flight survives the save', async () => {
  const { input, button, unmount } = await render()
  const gate = Promise.withResolvers<undefined>()

  saveGate = gate.promise
  await act(() => type(input('The one line you lead with'), 'First edit'))
  await act(() => button('Save changes')?.click())
  await act(() => type(input('The one line you lead with'), 'Later edit'))
  await act(async () => {
    gate.resolve(undefined)
    await gate.promise
  })
  saveGate = null
  await settle()

  assert.equal((calls[0].args[1] as BusinessContextInput).tagline, 'First edit')
  assert.equal(input('The one line you lead with').value, 'Later edit')
  assert.equal(button('Save changes')?.disabled, false)
  await unmount()
})

test('leaving and coming back keeps an unsaved draft until Save or Discard', async () => {
  const first = await render()

  await act(() => type(first.input('The one line you lead with'), 'Not saved yet'))
  await first.unmount()

  const second = await render({ keepDrafts: true })

  assert.equal(second.input('The one line you lead with').value, 'Not saved yet')
  assert.equal(second.button('Save changes')?.disabled, false)
  await act(() => second.button('Discard')?.click())
  assert.equal(second.input('The one line you lead with').value, 'Rockets, delivered')
  await second.unmount()

  const third = await render({ keepDrafts: true })

  assert.equal(third.input('The one line you lead with').value, 'Rockets, delivered')
  await act(() => type(third.input('The one line you lead with'), 'Saved this time'))
  await act(() => third.button('Save changes')?.click())
  await settle()
  await third.unmount()
  assert.equal(unsavedDrafts.has('team-1'), false)
})

test('an edit reverted while Save is in flight survives leaving before the save lands', async () => {
  const first = await render()
  const tagline = () => first.input('The one line you lead with')
  const gate = Promise.withResolvers<undefined>()

  await act(() => type(tagline(), 'Original'))
  await act(() => first.button('Save changes')?.click())
  await settle()
  assert.equal(serverContext.tagline, 'Original')

  saveGate = gate.promise
  await act(() => type(tagline(), 'Submitted'))
  await act(() => first.button('Save changes')?.click())
  await act(() => type(tagline(), 'Original'))
  await first.unmount()
  await act(async () => {
    gate.resolve(undefined)
    await gate.promise
  })
  saveGate = null
  await settle()
  assert.equal(serverContext.tagline, 'Submitted')

  const second = await render({ keepDrafts: true })

  assert.equal(second.input('The one line you lead with').value, 'Original')
  assert.equal(second.button('Save changes')?.disabled, false)
  await second.unmount()
})

test('an edit reverted while Save is in flight survives coming back before the save lands', async () => {
  const client = new QueryClient()
  const first = await render({ client })
  const gate = Promise.withResolvers<undefined>()

  await act(() => type(first.input('The one line you lead with'), 'Original'))
  await act(() => first.button('Save changes')?.click())
  await settle()

  saveGate = gate.promise
  await act(() => type(first.input('The one line you lead with'), 'Submitted'))
  await act(() => first.button('Save changes')?.click())
  await act(() => type(first.input('The one line you lead with'), 'Original'))
  await first.unmount()

  const second = await render({ keepDrafts: true, client })

  await act(async () => {
    gate.resolve(undefined)
    await gate.promise
  })
  saveGate = null
  await settle()

  assert.equal(serverContext.tagline, 'Submitted')
  assert.equal(second.input('The one line you lead with').value, 'Original')
  assert.equal(second.button('Save changes')?.disabled, false)
  await second.unmount()
})
