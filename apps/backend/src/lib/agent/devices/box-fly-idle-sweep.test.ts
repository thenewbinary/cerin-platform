import { afterEach, beforeEach, describe, expect, test } from 'bun:test'

import { config } from '@/config'

import { sweepIdleFlyBoxes } from './box-fly-idle-sweep'

const originalFly = config.box.fly

beforeEach(() => {
  config.box.fly = {
    apiToken: 'token',
    appName: 'cerin-boxes',
    image: 'registry.fly.io/cerin-boxes:latest',
    region: 'iad',
    apiUrl: 'https://api.machines.dev',
    idlePauseMinutes: 20,
  }
})

afterEach(() => {
  config.box.fly = originalFly
})

describe('sweepIdleFlyBoxes', () => {
  test('pauses boxes idle for >= 20 minutes while skipping active, freshly resumed, and busy boxes', async () => {
    const now = 1_700_000_000_000
    const paused: string[] = []
    const noted: string[] = []

    await sweepIdleFlyBoxes(now, {
      claim: () => Promise.resolve(true),
      running: () =>
        Promise.resolve([
          // Idle for 25 minutes -> should pause
          { teamId: 't1', userId: 'u1', deviceId: 'd-idle', updatedAtMs: now - 40 * 60_000 },
          // Active 5 minutes ago -> should stay running
          { teamId: 't1', userId: 'u1', deviceId: 'd-active', updatedAtMs: now - 40 * 60_000 },
          // Stale usedAt, but resumed 3 minutes ago -> must NOT re-pause immediately
          { teamId: 't1', userId: 'u1', deviceId: 'd-resumed', updatedAtMs: now - 3 * 60_000 },
          // Idle > 20m, but agent is mid-turn -> must stay running
          { teamId: 't2', userId: 'u2', deviceId: 'd-busy', updatedAtMs: now - 45 * 60_000 },
        ]),
      usedAt: (_u, deviceId) => {
        if (deviceId === 'd-idle') return Promise.resolve(now - 25 * 60_000)
        if (deviceId === 'd-active') return Promise.resolve(now - 5 * 60_000)
        if (deviceId === 'd-resumed') return Promise.resolve(now - 120 * 60_000)
        if (deviceId === 'd-busy') return Promise.resolve(now - 30 * 60_000)

        return Promise.resolve(undefined)
      },
      busy: (_t, _u, deviceId) => Promise.resolve(deviceId === 'd-busy'),
      pause: (_u, deviceId) => {
        paused.push(deviceId)

        return Promise.resolve()
      },
      noteUsage: (teamId) => {
        noted.push(teamId)
      },
    })

    expect(paused).toEqual(['d-idle'])
    expect(noted).toEqual(['t1', 't2'])
  })

  test('skips pause when activity refreshes during async busy probe', async () => {
    const now = 1_700_000_000_000
    const paused: string[] = []
    let usedAtReads = 0

    await sweepIdleFlyBoxes(now, {
      claim: () => Promise.resolve(true),
      running: () =>
        Promise.resolve([
          { teamId: 't1', userId: 'u1', deviceId: 'd-refresh', updatedAtMs: now - 40 * 60_000 },
        ]),
      usedAt: () => {
        usedAtReads += 1

        return Promise.resolve(usedAtReads === 1 ? now - 25 * 60_000 : now - 10_000)
      },
      busy: () => Promise.resolve(false),
      pause: (_u, deviceId) => {
        paused.push(deviceId)

        return Promise.resolve()
      },
      noteUsage: () => {},
    })

    expect(paused).toEqual([])
    expect(usedAtReads).toBe(2)
  })
})
