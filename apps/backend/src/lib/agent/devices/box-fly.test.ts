import { afterEach, beforeEach, describe, expect, test } from 'bun:test'

import { config } from '@/config'

import {
  clearFlyBoxStateCache,
  createFlyBox,
  destroyFlyBox,
  flyBoxesAvailable,
  flyBoxState,
  pauseFlyBox,
  resumeFlyBox,
} from './box-fly'
import { flyBoxSize, mapFlyState } from './box-fly-client'
import { defaultBoxProvider } from './box-dispatch'
import { boxUsageView } from './box-instabox-limit'

import type { FlyFetch } from './box-fly-client'
import type { AgentDevice } from './store'

const originalFly = config.box.fly
const originalInstabox = config.box.instabox
const originalDefault = config.box.defaultProvider
const originalPublicUrl = config.agent.publicBackendUrl

type RecordedCall = { url: string; method: string; body?: unknown; auth?: string | null }

function mockFetch(handler: (call: RecordedCall) => Response | Promise<Response>): {
  fetchFn: FlyFetch
  calls: RecordedCall[]
} {
  const calls: RecordedCall[] = []
  const fetchFn = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    const headers = new Headers(init?.headers)
    const body =
      typeof init?.body === 'string' && init.body ? (JSON.parse(init.body) as unknown) : undefined
    const call: RecordedCall = {
      url,
      method: init?.method ?? 'GET',
      body,
      auth: headers.get('authorization'),
    }

    calls.push(call)

    return handler(call)
  }) as FlyFetch

  return { fetchFn, calls }
}

const jsonResponse = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  })

beforeEach(() => {
  clearFlyBoxStateCache()
  config.box.fly = {
    apiToken: 'fly-secret-token',
    appName: 'cerin-boxes',
    image: 'ghcr.io/thenewbinary/cerin-runtime:latest',
    region: 'iad',
    apiUrl: 'https://api.machines.dev',
    idlePauseMinutes: 20,
  }
  config.box.instabox = null
  config.box.defaultProvider = undefined
  config.agent.publicBackendUrl = 'https://api.cerin.ai'
})

afterEach(() => {
  config.box.fly = originalFly
  config.box.instabox = originalInstabox
  config.box.defaultProvider = originalDefault
  config.agent.publicBackendUrl = originalPublicUrl
  clearFlyBoxStateCache()
})

describe('Fly Machines BoxProvider', () => {
  test('selects fly as default provider when configured and validates sizes/states', () => {
    expect(flyBoxesAvailable()).toBe(true)
    expect(defaultBoxProvider()).toBe('fly')
    expect(flyBoxSize()).toEqual({ vcpus: 2, memMiB: 2048 })
    expect(flyBoxSize(4)).toEqual({ vcpus: 4, memMiB: 4096 })
    expect(() => flyBoxSize(3)).toThrow('Unsupported computer size')

    expect(mapFlyState('started')).toBe('running')
    expect(mapFlyState('starting')).toBe('running')
    expect(mapFlyState('suspended')).toBe('paused')
    expect(mapFlyState('stopped')).toBe('paused')
    expect(mapFlyState('destroyed')).toBe('gone')
  })

  test('creates a Fly Machine with join token env, persists machine id, and notes usage', async () => {
    const savedSandboxes: { deviceId: string; sandboxId: string }[] = []
    const notedTeams: string[] = []
    const { fetchFn, calls } = mockFetch((call) => {
      if (call.method === 'GET' && call.url.endsWith('/machines')) return jsonResponse([])
      if (call.method === 'POST' && call.url.endsWith('/machines')) {
        return jsonResponse({ id: 'fly-mach-123', state: 'created', region: 'iad' })
      }

      return jsonResponse({ error: 'unexpected' }, 500)
    })

    const device = await createFlyBox(
      'user-1',
      'team-1',
      'Computer 1',
      { vcpus: 4 },
      {
        fetchFn,
        requireUrl: () => 'https://api.cerin.ai',
        teamLimit: async () => ({ limit: 8, own: true }),
        withStartLease: <T>(_teamId: string, run: () => Promise<T>) => run(),
        orderingVcpus: async () => 0,
        assertFree: async () => {},
        insertDevice: async (userId, reg) =>
          ({
            userId,
            ...reg,
            createdAt: new Date(),
            updatedAt: new Date(),
          }) as AgentDevice,
        issueJoinToken: async () => ({
          token: 'join-tok-abc',
          expiresAt: new Date(Date.now() + 3600_000),
        }),
        setSandbox: async (_userId, deviceId, sandboxId) => {
          savedSandboxes.push({ deviceId, sandboxId })

          return true
        },
        noteUsage: (teamId) => {
          notedTeams.push(teamId)
        },
      },
    )

    expect(device.box).toMatchObject({
      provider: 'fly',
      teamId: 'team-1',
      vcpus: 4,
      sandboxId: 'fly-mach-123',
    })
    expect(savedSandboxes).toEqual([{ deviceId: device.deviceId, sandboxId: 'fly-mach-123' }])
    expect(notedTeams).toEqual(['team-1'])

    const createCall = calls.find((c) => c.method === 'POST')

    expect(createCall?.auth).toBe('Bearer fly-secret-token')
    expect(createCall?.body).toMatchObject({
      region: 'iad',
      config: {
        image: 'ghcr.io/thenewbinary/cerin-runtime:latest',
        auto_destroy: false,
        guest: { cpu_kind: 'shared', cpus: 4, memory_mb: 4096 },
        env: {
          CERIN_API_URL: 'https://api.cerin.ai',
          CERIN_JOIN_TOKEN: 'join-tok-abc',
          CERIN_USER_ID: 'user-1',
          CERIN_TEAM_ID: 'team-1',
        },
      },
    })
  })

  test('suspends (pauses), starts (resumes), reads state, and destroys Fly Machines cleanly', async () => {
    const device = {
      userId: 'user-1',
      deviceId: 'dev-1',
      label: 'Computer 1',
      platform: 'linux',
      allowLocalExec: true,
      lastSeenAt: new Date(),
      box: { provider: 'fly' as const, teamId: 'team-1', sandboxId: 'fly-mach-123', vcpus: 2 },
      createdAt: new Date(),
      updatedAt: new Date(),
    } as AgentDevice

    let currentState = 'started'
    const { fetchFn, calls } = mockFetch((call) => {
      if (call.method === 'POST' && call.url.endsWith('/fly-mach-123/suspend')) {
        currentState = 'suspended'

        return jsonResponse({ ok: true })
      }
      if (call.method === 'POST' && call.url.endsWith('/fly-mach-123/start')) {
        currentState = 'started'

        return jsonResponse({ ok: true })
      }
      if (call.method === 'GET' && call.url.endsWith('/fly-mach-123')) {
        return jsonResponse({ id: 'fly-mach-123', state: currentState })
      }
      if (call.method === 'GET' && call.url.endsWith('/machines')) {
        return jsonResponse([
          {
            id: 'fly-mach-123',
            state: currentState,
            config: { guest: { cpus: 2 }, metadata: { teamId: 'team-1', deviceId: 'dev-1' } },
          },
        ])
      }
      if (call.method === 'DELETE' && call.url.includes('/fly-mach-123?force=true')) {
        currentState = 'destroyed'

        return jsonResponse({ ok: true })
      }

      return jsonResponse({ error: 'not found' }, 404)
    })

    const deps = {
      fetchFn,
      getDevice: async () => device,
      clearUpdating: async () => {},
      teamLimit: async () => ({ limit: 4, own: true }),
      withStartLease: <T>(_teamId: string, run: () => Promise<T>) => run(),
      orderingVcpus: async () => 0,
      assertFree: async () => {},
      deleteJoinTokens: async () => {},
      noteUsage: () => {},
    }

    await pauseFlyBox('user-1', 'dev-1', deps)
    expect(await flyBoxState(device, false, { fetchFn })).toBe('paused')

    await resumeFlyBox('user-1', 'dev-1', deps)
    expect(await flyBoxState(device, false, { fetchFn })).toBe('running')

    expect(await destroyFlyBox('user-1', 'dev-1', deps)).toBe(true)
    expect(calls.some((c) => c.method === 'POST' && c.url.endsWith('/suspend'))).toBe(true)
    expect(calls.some((c) => c.method === 'POST' && c.url.endsWith('/start'))).toBe(true)
    expect(calls.some((c) => c.method === 'DELETE' && c.url.includes('force=true'))).toBe(true)
  })

  test('boxUsageView returns Fly box sizes and running vCPUs when Fly is active', async () => {
    const view = await boxUsageView('team-1', {
      teamLimit: async () => ({ limit: 12, own: true }),
      flyUsage: async () => ({
        usedVcpus: 4,
        machines: [
          { sandboxId: 'fly-1', state: 'running', vcpus: 4 },
          { sandboxId: 'fly-2', state: 'paused', vcpus: 2 },
          { sandboxId: 'fly-3', state: 'gone', vcpus: 2 },
        ],
      }),
    })

    expect(view.limitVcpus).toBe(12)
    expect(view.subscribed).toBe(true)
    expect(view.usedVcpus).toBe(4)
    expect(view.boxVcpus).toBe(2)
    expect(view.sizes.map((s) => s.vcpus)).toEqual([1, 2, 4, 8])
    expect(view.boxes).toEqual([
      { sandboxId: 'fly-1', vcpus: 4, running: true },
      { sandboxId: 'fly-2', vcpus: 2, running: false },
    ])
  })
})
