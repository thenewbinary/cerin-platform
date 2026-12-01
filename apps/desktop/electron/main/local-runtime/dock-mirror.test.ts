import assert from 'node:assert/strict'
import { before, mock, test } from 'node:test'

import type * as DockMirror from './dock-mirror.ts'

const scripts: string[] = []
const workProfileId = '11111111-1111-4111-8111-111111111111'
let openedTab = false
const window = {
  isDestroyed: () => false,
  webContents: {
    session: { id: 'app' },
    executeJavaScript: async (script: string) => {
      scripts.push(script)

      if (script.includes('cerinOpenDockTab')) {
        openedTab = true

        return 'new-tab'
      }
      if (script.includes('cerinDockMirror'))
        return {
          contract: 'profile-v1',
          tabs: openedTab
            ? [
                {
                  id: 'new-tab',
                  kind: 'team.browser',
                  title: '',
                  href: '/teams/t/browser',
                  profileId: workProfileId,
                },
              ]
            : [],
          activeTabId: openedTab ? 'new-tab' : null,
          recent: [],
        }

      return true
    },
    send: () => {},
  },
}
let mirror: typeof DockMirror

before(async () => {
  mock.module('electron', {
    namedExports: {
      BrowserWindow: {
        getAllWindows: () => [window],
        fromWebContents: () => window,
      },
    },
  })
  mock.module('../../window-raise.ts', { namedExports: { raiseWindow: () => true } })
  mock.module('../browser-profiles/runtime.ts', {
    namedExports: {
      browserRuntime: (id: string) => {
        if (id !== 'default' && id !== workProfileId) throw new Error('profile-not-found')

        return { profile: { id, name: id, state: 'active' }, session: {} }
      },
      browserRuntimeForSession: () => null,
      defaultBrowserProfileId: () => 'default',
    },
  })
  mirror = await import('./dock-mirror.ts')
})

test('profile-v1 mirrors require valid explicit browser ownership; legacy omission is Default only', () => {
  const modern = mirror.normalizeDockMirror({
    contract: 'profile-v1',
    tabs: [
      {
        id: 'work',
        kind: 'team.browser',
        title: 'Work',
        href: '',
        profileId: workProfileId,
      },
      { id: 'term', kind: 'team.terminal', title: 'Terminal', href: '' },
    ],
    activeTabId: 'work',
    recent: [],
  })

  assert.equal(modern?.tabs[0]?.profileId, workProfileId)
  assert.equal(modern?.tabs[1]?.profileId, undefined)
  assert.equal(
    mirror.normalizeDockMirror({
      tabs: [{ id: 'old', kind: 'team.browser', title: 'Old', href: '', url: 'http://old/' }],
      activeTabId: 'old',
      recent: [],
    })?.tabs[0]?.profileId,
    'default',
  )
  for (const invalid of [
    {
      contract: 'profile-v1',
      tabs: [{ id: 'missing', kind: 'team.browser', title: '', href: '' }],
      activeTabId: 'missing',
      recent: [],
    },
    {
      contract: 'profile-v1',
      tabs: [{ id: 'bad', kind: 'team.browser', title: '', href: '', profileId: 'unknown' }],
      activeTabId: 'bad',
      recent: [],
    },
    { contract: 'future', tabs: [], activeTabId: null, recent: [] },
  ])
    assert.equal(mirror.normalizeDockMirror(invalid), null)
})

test('dock open validates the profile before passing it to the renderer', async () => {
  scripts.length = 0
  openedTab = false
  const opened = await mirror.openDockTab({
    action: 'dock_open',
    team: 't',
    session: 's',
    profileId: workProfileId,
    href: '/teams/t/browser?url=https%3A%2F%2Fexample.com',
  })

  assert.deepEqual(JSON.parse((opened.content[0] as { text?: string }).text ?? 'null'), {
    id: 'new-tab',
    profileId: workProfileId,
  })
  const openCall = scripts.find((script) => script.includes('cerinOpenDockTab')) ?? ''

  assert.match(openCall, new RegExp(`"profileId":"${workProfileId}"`, 'u'))

  scripts.length = 0
  const refused = await mirror.openDockTab({
    action: 'dock_open',
    team: 't',
    session: 's',
    profileId: 'unknown',
    page: 'team.browser',
  })

  assert.equal(refused.isError, true)
  assert.deepEqual(scripts, [])
})
