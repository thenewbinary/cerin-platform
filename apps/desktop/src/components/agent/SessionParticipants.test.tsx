import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

let shareable: boolean | undefined
const routingCalls: string[] = []
let routingFails = false

mock.module('../../api.ts', () => ({
  api: {
    atlasListTeamMembers: async () => [],
    agentSetChannelRoutingMode: async (_c: string, _t: string, routingMode: string) => {
      routingCalls.push(routingMode)
      if (routingFails) throw new Error('nope')

      return { routingMode }
    },
    agentGetConversationParticipants: async () => ({
      generalAccess: 'none',
      ...(shareable === undefined ? {} : { shareable }),
      participants: [
        { id: 'owner', name: 'Ada', email: '', avatarURL: '', isOwner: true, role: 'owner' },
      ],
    }),
  },
}))

const toasts: string[] = []

mock.module('../ui/toast', () => ({ toast: { apiError: (title: string) => toasts.push(title) } }))

const dom = new Window()
// The app's modules read browser globals as they load: every one the window has, once.
const browser: Record<string, unknown> = {
  window: dom,
  navigator: dom.navigator,
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis)) browser[key] = Reflect.get(dom, key)
for (const [key, value] of Object.entries(browser))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })

async function render() {
  const { SessionParticipants } = await import('./SessionParticipants')
  const { createRoot } = await import('react-dom/client')
  const document = dom.document as unknown as Document
  const container = document.createElement('div')

  document.body.append(container)
  const root = createRoot(container)

  await act(() =>
    root.render(
      createElement(SessionParticipants, {
        sessionId: 's',
        teamId: 'team',
        title: 'Task',
        currentUserId: 'owner',
        canManage: true,
      }),
    ),
  )
  await act(() => new Promise((resolve) => setTimeout(resolve, 50)))
  const shown = container.querySelector('[title="Share with a teammate"]') !== null

  await act(() => root.unmount())

  return shown
}

test('Share shows only on what may be shared, and on servers that do not say', async () => {
  shareable = true
  assert.equal(await render(), true)
  shareable = undefined
  assert.equal(await render(), true, 'an older server never says, and kept Share')
  shareable = false
  assert.equal(await render(), false, 'a Bot or what an agent opened offers no Share')
})

const agents = [
  { sessionId: 'bot-1', title: 'Scout', ownerId: 'owner' },
  { sessionId: 'bot-2', title: 'Scribe', ownerId: 'owner' },
]

async function openChannel(canManage: boolean, inChat = agents) {
  shareable = true
  const { SessionParticipants } = await import('./SessionParticipants')
  const { createRoot } = await import('react-dom/client')
  const document = dom.document as unknown as Document
  const container = document.createElement('div')
  let refreshed = 0

  document.body.append(container)
  const root = createRoot(container)
  const draw = (routingMode: 'smart' | 'all' | 'mentions') =>
    act(() =>
      root.render(
        createElement(SessionParticipants, {
          sessionId: 's',
          teamId: 'team',
          title: 'Group',
          currentUserId: 'owner',
          canManage,
          channel: {
            agents: inChat,
            ownerId: 'owner',
            routingMode,
            onAgentsChange: () => refreshed++,
          },
        }),
      ),
    )
  const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 50)))
  const row = () => document.querySelector<HTMLElement>('[data-routing-mode]')
  const click = async (element: Element | null | undefined) => {
    await act(async () => {
      ;(element as HTMLElement | null)?.click()
    })
    await settle()
  }

  await draw('smart')
  await settle()
  await click(document.querySelector('[title="Share with a teammate"]'))

  return {
    draw,
    row,
    click,
    settle,
    refreshed: () => refreshed,
    choose: (title: string) =>
      click(
        [...document.querySelectorAll('[role="menuitem"]')].find((item) =>
          item.textContent?.startsWith(title),
        ),
      ),
    close: async () => {
      await act(() => root.unmount())
      container.remove()
    },
  }
}

test('the owner picks which Bots a group chat post wakes, and the chat reloads with it', async () => {
  routingCalls.length = 0
  routingFails = false
  const chat = await openChannel(true)

  assert.equal(chat.row()?.dataset.routingMode, 'smart')
  assert.match(chat.row()?.textContent ?? '', /Smart routing/)
  await chat.click(chat.row())
  await chat.choose('Mentions only')
  assert.deepEqual(routingCalls, ['mentions'])
  assert.equal(chat.refreshed(), 1)
  assert.equal(chat.row()?.dataset.routingMode, 'mentions', 'shown before the chat reloads')
  await chat.draw('mentions')
  assert.equal(chat.row()?.dataset.routingMode, 'mentions')
  // Changed again elsewhere: the reloaded chat wins.
  await chat.draw('smart')
  assert.equal(chat.row()?.dataset.routingMode, 'smart')
  await chat.close()
})

test('a failed change goes back to the mode the chat has, and says so', async () => {
  routingCalls.length = 0
  toasts.length = 0
  routingFails = true
  const chat = await openChannel(true)

  await chat.click(chat.row())
  await chat.choose('All bots')
  assert.deepEqual(routingCalls, ['all'])
  assert.equal(chat.row()?.dataset.routingMode, 'smart')
  assert.deepEqual(toasts, ['Failed to change routing'])
  assert.equal(chat.refreshed(), 0)
  await chat.close()
})

test('a member sees the routing without changing it, and one Bot shows none', async () => {
  const member = await openChannel(false)

  assert.equal(member.row()?.tagName, 'DIV')
  assert.equal(member.row()?.getAttribute('aria-haspopup'), null)
  await member.close()
  const single = await openChannel(true, agents.slice(0, 1))

  assert.equal(single.row(), null)
  await single.close()
})
