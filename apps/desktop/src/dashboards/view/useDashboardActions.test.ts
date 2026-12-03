import assert from 'node:assert/strict'
import { before, beforeEach, mock, test } from 'node:test'

type Toast = { kind: 'error' | 'apiError'; args: unknown[] }

let createError: unknown

const atlasError = (code: string, message: string) =>
  new Error(`__ATLAS_API_ERROR__${JSON.stringify({ code, message })}`)
const toasts: Toast[] = []
let createSocialCommandCenter: () => Promise<void>

before(async () => {
  mock.module('react', {
    namedExports: {
      useCallback: (fn: unknown) => fn,
      useRef: (current: unknown) => ({ current }),
      useState: (value: unknown) => [value, () => null],
    },
  })
  mock.module('../../api.ts', {
    namedExports: {
      api: {
        dashboardsCreateSocialCommandCenter: () => Promise.reject(createError),
      },
    },
  })
  mock.module('../../i18n/index.ts', { namedExports: { t: (text: string) => text } })
  mock.module('../../components/ui/toast.ts', {
    namedExports: {
      toast: {
        error: (...args: unknown[]) => toasts.push({ kind: 'error', args }),
        apiError: (...args: unknown[]) => toasts.push({ kind: 'apiError', args }),
      },
    },
  })
  mock.module('./helpers.ts', { namedExports: { createCerinDashboard: () => null } })
  mock.module('./visibility.ts', { namedExports: { writesTeam: () => true } })
  const { useDashboardActions } = await import('./useDashboardActions.ts')

  ;({ createSocialCommandCenter } = useDashboardActions({
    teamId: 'team-1',
    role: 'admin',
    dashboards: [],
    setDashboards: () => null,
  } as unknown as Parameters<typeof useDashboardActions>[0]))
})

beforeEach(() => {
  toasts.length = 0
})

const updateHint = [
  {
    kind: 'error',
    args: [
      'Social Command Center is not available yet',
      'Update your Cerin server to enable Social Command Center.',
    ],
  },
]

test('a server without the template route gets an update hint, not the raw 404', async () => {
  createError = atlasError(
    'route_not_found',
    'Route POST /teams/team-1/dashboards/templates/social-command-center not found',
  )
  await createSocialCommandCenter()

  assert.deepEqual(toasts, updateHint)
})

test('an older server reporting the missing route as not_found gets the update hint too', async () => {
  createError = atlasError(
    'not_found',
    'Route POST /teams/team-1/dashboards/templates/social-command-center not found',
  )
  await createSocialCommandCenter()

  assert.deepEqual(toasts, updateHint)
})

test('any other failure goes through the apiError whitelist', async () => {
  createError = atlasError('not_found', 'Team not found')
  await createSocialCommandCenter()

  assert.deepEqual(toasts, [
    { kind: 'apiError', args: ['Could not create the Social Command Center', createError] },
  ])
})
