import assert from 'node:assert/strict'
import { mock, test } from 'node:test'

import type { PersonalCredentialProvider } from '../../types.ts'

type Start = (
  provider: PersonalCredentialProvider,
  teamId: string | undefined,
) => Promise<{ authorizeUrl: string; state: string }>

let start: Start
let open: (url: string) => Promise<void>
let starts: [PersonalCredentialProvider, string | undefined][]
let opened: string[]
let errors: [unknown, unknown][]
let successes: [unknown, unknown][]
let apiErrors: [unknown, unknown][]
let changes: number
let refreshed: (string | null | undefined)[]
let stateCounter: number

Object.assign(globalThis, { window: new EventTarget() })
window.addEventListener('personal-credentials:changed', () => {
  changes += 1
})

mock.module('../../api.ts', {
  namedExports: {
    api: {
      atlasStartPersonalCredential: (provider: PersonalCredentialProvider, teamId?: string) => {
        starts.push([provider, teamId])

        return start(provider, teamId)
      },
      appOpenExternal: (url: string) => {
        opened.push(url)

        return open(url)
      },
    },
  },
})
mock.module('../../components/ui/toast.ts', {
  namedExports: {
    toast: {
      error: (title: unknown, description?: unknown) => {
        errors.push([title, description])
      },
      success: (title: unknown, description?: unknown) => {
        successes.push([title, description])
      },
      apiError: (title: unknown, error: unknown) => {
        apiErrors.push([title, error])
      },
    },
  },
})
mock.module('../../i18n/index.ts', {
  namedExports: {
    t: (text: string, values?: Record<string, string>) =>
      Object.entries(values ?? {}).reduce(
        (result, [key, value]) => result.replaceAll(`{${key}}`, value),
        text,
      ),
  },
})
mock.module('../../lib/query/personalAccessRefresh.ts', {
  namedExports: {
    refreshPersonalAccess: (teamId?: string | null) => {
      refreshed.push(teamId)
      changes += 1
    },
  },
})
mock.module('../../types.ts', {
  namedExports: {
    isGoogle: (provider: PersonalCredentialProvider) =>
      provider.startsWith('google-') || provider === 'gmail',
  },
})

const {
  announcePersonalCredential,
  cancelPersonalCredential,
  connectPersonalCredential,
  isConnecting,
  nameOf,
} = await import('./personalCredentials.ts')

function authorize(url: string): Start {
  // Each start gets its own server state, as the backend issues one per attempt.
  return () => {
    stateCounter += 1

    return Promise.resolve({ authorizeUrl: url, state: `state-${stateCounter}` })
  }
}

function reset() {
  starts = []
  opened = []
  errors = []
  successes = []
  apiErrors = []
  changes = 0
  refreshed = []
  stateCounter = 0
  start = authorize('https://oauth.test/authorize')
  open = () => Promise.resolve()
}

test('a second click waits on the attempt already running for that provider and team', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  reset()
  const first = connectPersonalCredential('google-calendar', 'team-one')
  const second = connectPersonalCredential('google-calendar', 'team-one')

  await Promise.resolve()
  await Promise.resolve()
  assert.deepEqual(starts, [['google-calendar', 'team-one']])
  assert.deepEqual(opened, ['https://oauth.test/authorize'])
  assert.equal(isConnecting('google-calendar', 'team-one'), true)

  announcePersonalCredential({
    provider: 'google-calendar',
    completed: true,
    login: 'isaac',
    teamId: 'team-one',
    state: 'state-1',
  })
  await Promise.all([first, second])
  t.mock.timers.tick(10 * 60_000)
  assert.equal(isConnecting('google-calendar', 'team-one'), false)
  assert.deepEqual(starts, [['google-calendar', 'team-one']])
  assert.deepEqual(successes, [['Connected Google Calendar as isaac', undefined]])
  assert.deepEqual(errors, [])
  assert.deepEqual(refreshed, ['team-one'])
})

test('the same provider in another team is its own attempt, settled by its own return', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  reset()
  let oneDone = false
  let twoDone = false
  const one = connectPersonalCredential('composio:quickbooks', 'team-one', {
    name: 'QuickBooks',
  }).then(() => {
    oneDone = true
  })
  const two = connectPersonalCredential('composio:quickbooks', 'team-two', {
    name: 'QuickBooks',
  }).then(() => {
    twoDone = true
  })

  for (let i = 0; i < 4; i += 1) await Promise.resolve()
  assert.deepEqual(starts, [
    ['composio:quickbooks', 'team-one'],
    ['composio:quickbooks', 'team-two'],
  ])

  // team-two's return names its own attempt; team-one keeps waiting.
  announcePersonalCredential({
    provider: 'composio:quickbooks',
    completed: true,
    login: null,
    teamId: 'team-two',
    state: 'state-2',
  })
  await two
  await Promise.resolve()
  assert.equal(twoDone, true)
  assert.equal(oneDone, false)
  assert.equal(isConnecting('composio:quickbooks', 'team-one'), true)
  // Success without an account label is still success, and names no identity.
  assert.deepEqual(successes, [['Connected QuickBooks', undefined]])
  assert.deepEqual(refreshed, ['team-two'])

  cancelPersonalCredential('composio:quickbooks', 'team-one')
  await one
  assert.equal(oneDone, true)
  assert.equal(isConnecting('composio:quickbooks', 'team-one'), false)
  assert.deepEqual(errors, [])
})

test('a late return for an attempt that already expired settles nothing else', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  reset()
  const expired = connectPersonalCredential('composio:xero', 'team-x', { name: 'Xero' })

  for (let i = 0; i < 4; i += 1) await Promise.resolve()
  t.mock.timers.tick(10 * 60_000)
  await expired
  const fresh = connectPersonalCredential('composio:xero', 'team-x', { name: 'Xero' })

  for (let i = 0; i < 4; i += 1) await Promise.resolve()
  // The first attempt's return arrives late: it names state-1, the new attempt is state-2.
  announcePersonalCredential({
    provider: 'composio:xero',
    error: 'access_denied',
    state: 'state-1',
  })
  assert.equal(isConnecting('composio:xero', 'team-x'), true)
  announcePersonalCredential({
    provider: 'composio:xero',
    completed: true,
    login: 'books@example.com',
    teamId: 'team-x',
    state: 'state-2',
  })
  await fresh
  assert.deepEqual(successes, [['Connected Xero as books@example.com', undefined]])
})

test('a failed return refreshes nothing; only a confirmed claim does', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  reset()
  const connecting = connectPersonalCredential('composio:hubspot', 'team-h', { name: 'HubSpot' })

  for (let i = 0; i < 4; i += 1) await Promise.resolve()
  announcePersonalCredential({
    provider: 'composio:hubspot',
    error: 'complete_failed',
    state: 'state-1',
  })
  await connecting
  assert.deepEqual(refreshed, [])
  assert.deepEqual(successes, [])
  assert.deepEqual(errors, [['Couldn’t connect HubSpot', 'Please try again.']])
})

test('a catalog provider is never named by its id', () => {
  assert.equal(nameOf('composio:quickbooks', 'QuickBooks'), 'QuickBooks')
  assert.equal(nameOf('composio:quickbooks', '  '), 'Your personal account')
  assert.equal(nameOf('composio:quickbooks'), 'Your personal account')
  assert.equal(nameOf('github', 'ignored'), 'GitHub')
})

test('a lost personal-credential deep link times out once without restarting OAuth', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  reset()
  const connecting = connectPersonalCredential('gmail', 'team-gmail')

  await Promise.resolve()
  await Promise.resolve()
  t.mock.timers.tick(10 * 60_000 - 1)
  assert.deepEqual(errors, [])
  t.mock.timers.tick(1)
  await connecting
  assert.deepEqual(errors, [
    [
      'Could not connect Gmail',
      'This connection attempt expired or was cancelled. Click Connect again.',
    ],
  ])
  assert.deepEqual(starts, [['gmail', 'team-gmail']])
  assert.deepEqual(opened, ['https://oauth.test/authorize'])

  t.mock.timers.tick(20 * 60_000)
  assert.equal(errors.length, 1)
  assert.equal(starts.length, 1)
  assert.equal(opened.length, 1)
})

test('an unconfigured personal credential fails cleanly and is not retried', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  reset()
  start = () =>
    Promise.reject(
      new Error(
        `__ATLAS_API_ERROR__${JSON.stringify({
          message: 'Personal credential is not configured',
          code: 'personal_credential_not_configured',
        })}`,
      ),
    )

  await connectPersonalCredential('google-drive', 'team-drive')
  t.mock.timers.tick(10 * 60_000)
  assert.deepEqual(errors, [
    ['Could not connect Google Drive', 'Not configured on this server yet'],
  ])
  assert.deepEqual(apiErrors, [])
  assert.deepEqual(opened, [])
  assert.equal(starts.length, 1)
})

test('another provider’s deep link does not settle the pending attempt', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  reset()
  let settled = false
  const connecting = connectPersonalCredential('linear', undefined).then(() => {
    settled = true
  })

  await Promise.resolve()
  await Promise.resolve()
  announcePersonalCredential({ provider: 'github', login: 'other' })
  await Promise.resolve()
  assert.equal(settled, false)

  announcePersonalCredential({ provider: 'linear', error: 'access_denied' })
  await connecting
  assert.equal(settled, true)
  assert.deepEqual(errors, [['Couldn’t connect Linear', 'Please try again.']])
})

test('failure to open the browser clears pending state without waiting for expiry', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  reset()
  const failure = new Error('browser unavailable')

  open = () => Promise.reject(failure)

  await connectPersonalCredential('github', undefined)
  assert.deepEqual(apiErrors, [['Could not connect GitHub', failure]])
  assert.equal(isConnecting('github', undefined), false)

  t.mock.timers.tick(10 * 60_000)
  assert.deepEqual(errors, [])
  assert.equal(starts.length, 1)
})
