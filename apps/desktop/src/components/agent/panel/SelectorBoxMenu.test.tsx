import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { RuntimeInstance } from '../../../types/runtime'
import type { MouseEvent, ReactNode } from 'react'

// The runtime list shows each computer inline: its runtimes are picked straight from the list,
// with no submenu to fly off a narrow window's edge. Base UI's menu does not render in
// happy-dom, so an open menu renders its items; no submenu is mocked, so using one fails.
const passthrough = ({ children }: { children?: ReactNode }) => createElement('div', null, children)

mock.module('../../ui/menu', () => ({
  Menu: ({
    children,
    onOpenChange,
  }: {
    children?: ReactNode
    onOpenChange?: (open: boolean) => void
  }) =>
    createElement(
      'div',
      null,
      createElement('button', { 'data-open': '', onClick: () => onOpenChange?.(true) }),
      children,
    ),
  MenuTrigger: ({ children, title }: { children?: ReactNode; title?: string }) =>
    createElement('button', { title }, children),
  MenuContent: passthrough,
  MenuGroup: passthrough,
  MenuItem: ({
    children,
    onClick,
  }: {
    children?: ReactNode
    onClick?: (event: MouseEvent) => void
  }) => createElement('div', { role: 'menuitem', onClick }, children),
  MenuSeparator: () => createElement('hr'),
}))
mock.module('../../../hooks/useThisComputer', () => ({ useThisComputer: () => null }))
mock.module('../../../hooks/useAgentUpdates', () => ({ useAgentUpdates: () => new Map() }))
mock.module('../../../views/settings/useAgentDevices', () => ({
  useAgentDevices: () => ({ list: null, error: false }),
}))
mock.module('./usePickerFixes', () => ({
  usePickerFixes: () => ({
    fixes: {
      viewer: { viewerId: 'u1', isTeamAdmin: false, onThisComputer: () => false, members: null },
      run: () => undefined,
      busy: () => false,
      canAsk: () => false,
    },
    dialogs: null,
  }),
}))

const dom = new Window()
const browser: Record<string, unknown> = {
  window: dom,
  navigator: dom.navigator,
  // The page's own events, which its window dispatches (Node has an Event of its own).
  Event: dom.Event,
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis)) browser[key] = Reflect.get(dom, key)
for (const [key, value] of Object.entries(browser))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })

const { RuntimeSelector } = await import('./RuntimeSelector')
const { RUNTIME_INSTANCES_CHANGED } = await import('../../../hooks/useRuntimeInstances')
const { createRoot } = await import('react-dom/client')

const agent = (
  provider: RuntimeInstance['provider'],
  signedIn: boolean,
  agentLabel: string,
): RuntimeInstance =>
  ({
    id: `local_u1_box_${provider}`,
    provider,
    label: `${agentLabel} in New CPU`,
    status: 'active',
    kind: 'local',
    createdAt: '2026-12-01T00:00:00.000Z',
    local: {
      ownerUserId: 'u1',
      deviceId: 'box',
      deviceLabel: 'New CPU',
      signedIn,
      everSignedIn: true,
      online: true,
      agentLabel,
      box: { provider: 'fly' },
    },
  }) as unknown as RuntimeInstance

const codex = agent('codex', true, 'Codex')
const cerin = agent('opencode', true, 'OpenCode')
const claude = agent('claude-code', false, 'Claude Code')

async function render() {
  const host = document.createElement('div')

  document.body.append(host)
  const root = createRoot(host)

  await act(async () =>
    root.render(
      createElement(RuntimeSelector, {
        teamId: 't1',
        value: { id: cerin.id, provider: cerin.provider, label: cerin.label },
        options: [codex, cerin, claude],
        onSelect: () => undefined,
      }),
    ),
  )

  return { host, unmount: () => act(async () => root.unmount()) }
}

const rows = (host: HTMLElement) =>
  [...host.querySelectorAll('[role="menuitem"]')].map((row) => row.textContent ?? '')

test("a computer's signed-in runtimes are rows of the list, its signed-out ones fold", async () => {
  const { host, unmount } = await render()

  assert.ok(host.textContent?.includes('New CPU'), 'the computer heads its runtimes')
  assert.ok(rows(host).some((row) => row.startsWith('Codex')))
  assert.ok(rows(host).some((row) => row.startsWith('Cerin AI')))
  assert.ok(!rows(host).some((row) => row.includes('OpenCode')), 'Cerin AI, not OpenCode')
  assert.ok(!rows(host).some((row) => row.startsWith('Claude Code')))

  const more = [...host.querySelectorAll('[role="menuitem"]')].find((row) =>
    row.textContent?.includes('Sign in to another runtime…'),
  ) as HTMLElement

  await act(async () => more.click())
  assert.ok(rows(host).some((row) => row.startsWith('Claude Code')))
  await unmount()
})

test('the chosen Cerin Box OpenCode is named Cerin AI', async () => {
  const { host, unmount } = await render()

  assert.equal(host.querySelector('button[title]')?.getAttribute('title'), 'Cerin AI · Cerin AI')
  await unmount()
})

test('opening the list reads the runtimes again', async () => {
  const { host, unmount } = await render()
  let refreshed = 0
  const count = () => {
    refreshed += 1
  }

  window.addEventListener(RUNTIME_INSTANCES_CHANGED, count)
  await act(async () => (host.querySelector('[data-open]') as HTMLElement).click())
  window.removeEventListener(RUNTIME_INSTANCES_CHANGED, count)
  assert.equal(refreshed, 1)
  await unmount()
})
