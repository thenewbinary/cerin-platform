import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'

import { createSealer } from '@/lib/byos/secrets/shared'

import {
  clearTeamCreditBalanceCache,
  grantTeamCredits,
  modelRouterEnabled,
  readTeamCreditBalance,
  resolveTeamUpstreamKey,
} from './team-credits'

import type { TeamCreditsDeps, TeamCreditsStore, TeamModelCreditRecord } from './team-credits'

let prevTestKey: string | undefined

function makeTestSealer() {
  return createSealer({
    subject: 'test model router',
    keyEnvs: ['TEST_MODEL_ROUTER_KEY'],
    keyId: () => 'v1',
    recovery: 'test',
  })
}

function urlOf(input: string | URL | Request): string {
  if (typeof input === 'string') return input
  if (input instanceof URL) return input.href

  return input.url
}

function makeFakeStore() {
  const records = new Map<string, TeamModelCreditRecord>()
  const store: TeamCreditsStore = {
    findOne: (filter) => Promise.resolve(records.get(filter.teamId) ?? null),
    insertOne: (doc) => {
      records.set(doc.teamId, doc)

      return Promise.resolve({ acknowledged: true })
    },
    updateOne: (filter, update) => {
      const current = records.get(filter.teamId)

      if (current) {
        records.set(current.teamId, {
          ...current,
          ...update.$set,
          ...(update.$inc?.grantedUsd
            ? { grantedUsd: current.grantedUsd + update.$inc.grantedUsd }
            : {}),
        })
      }

      return Promise.resolve({ acknowledged: true })
    },
  }

  return { records, collection: () => store }
}

describe('team-credits ledger', () => {
  beforeAll(() => {
    prevTestKey = process.env.TEST_MODEL_ROUTER_KEY
    process.env.TEST_MODEL_ROUTER_KEY = Buffer.alloc(32, 7).toString('base64')
  })

  afterAll(() => {
    if (prevTestKey === undefined) delete process.env.TEST_MODEL_ROUTER_KEY
    else process.env.TEST_MODEL_ROUTER_KEY = prevTestKey
  })

  beforeEach(() => {
    clearTeamCreditBalanceCache()
  })

  test('modelRouterEnabled reflects presence of management key', () => {
    expect(modelRouterEnabled({ managementKey: () => '' })).toBe(false)
    expect(modelRouterEnabled({ managementKey: () => 'sk-mgmt-123' })).toBe(true)
  })

  test('grantTeamCredits provisions encrypted key on first grant and PATCHes limit on top-up', async () => {
    const store = makeFakeStore()
    const sealer = makeTestSealer()
    const calls: { url: string; method: string; body: unknown }[] = []

    const fetchFn = ((input: string | URL | Request, init?: RequestInit) => {
      calls.push({
        url: urlOf(input),
        method: init?.method ?? 'GET',
        body: typeof init?.body === 'string' ? (JSON.parse(init.body) as unknown) : null,
      })

      if (init?.method === 'POST') {
        return Promise.resolve(
          new Response(
            JSON.stringify({ key: 'sk-or-v1-team-secret', data: { hash: 'hash_abc' } }),
            {
              status: 200,
              headers: { 'content-type': 'application/json' },
            },
          ),
        )
      }

      return Promise.resolve(
        new Response(JSON.stringify({ data: { hash: 'hash_abc', limit: 35 } }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        }),
      )
    }) as typeof fetch

    const deps: TeamCreditsDeps = {
      fetchFn,
      sealer,
      collection: store.collection,
      managementKey: () => 'sk-mgmt-test',
      readKeyUsage: () => Promise.resolve({ limit: 35, usage: 4.25, remaining: 30.75 }),
      now: () => 1_700_000_000_000,
    }

    const first = await grantTeamCredits('team-1', 10, deps)

    expect(first).toEqual({ enabled: true, grantedUsd: 10, usedUsd: 0, remainingUsd: 10 })
    expect(calls[0]).toEqual({
      url: 'https://openrouter.ai/api/v1/keys',
      method: 'POST',
      body: { name: 'Cerin team team-1', limit: 10 },
    })

    const stored = store.records.get('team-1')

    expect(stored).toBeDefined()
    expect(JSON.stringify(stored?.encryptedKey)).not.toContain('sk-or-v1-team-secret')
    expect(await resolveTeamUpstreamKey('team-1', deps)).toBe('sk-or-v1-team-secret')

    const second = await grantTeamCredits('team-1', 25, deps)

    expect(calls[1]).toEqual({
      url: 'https://openrouter.ai/api/v1/keys/hash_abc',
      method: 'PATCH',
      body: { limit: 35 },
    })
    expect(second).toEqual({ enabled: true, grantedUsd: 35, usedUsd: 4.25, remainingUsd: 30.75 })
  })

  test('readTeamCreditBalance caches live balance and falls back when upstream read fails', async () => {
    const store = makeFakeStore()
    const sealer = makeTestSealer()
    let now = 1_700_000_000_000
    let usageReads = 0
    let usageValue: { limit: number; usage: number; remaining: number } | undefined = {
      limit: 20,
      usage: 2.5,
      remaining: 17.5,
    }

    store.records.set('team-2', {
      teamId: 'team-2',
      openRouterKeyHash: 'hash_2',
      encryptedKey: sealer.seal('sk-or-v1-team-2'),
      grantedUsd: 20,
      createdAt: new Date(now),
      updatedAt: new Date(now),
    })

    const deps: TeamCreditsDeps = {
      sealer,
      collection: store.collection,
      managementKey: () => 'sk-mgmt-test',
      now: () => now,
      readKeyUsage: () => {
        usageReads += 1

        return Promise.resolve(usageValue)
      },
    }

    expect(await readTeamCreditBalance('team-2', deps)).toEqual({
      enabled: true,
      grantedUsd: 20,
      usedUsd: 2.5,
      remainingUsd: 17.5,
    })
    now += 30_000
    expect(await readTeamCreditBalance('team-2', deps)).toEqual({
      enabled: true,
      grantedUsd: 20,
      usedUsd: 2.5,
      remainingUsd: 17.5,
    })
    expect(usageReads).toBe(1)

    now += 61_000
    usageValue = undefined
    expect(await readTeamCreditBalance('team-2', deps)).toEqual({
      enabled: true,
      grantedUsd: 20,
      usedUsd: 0,
      remainingUsd: 20,
    })
    expect(usageReads).toBe(2)
  })

  test('resolveTeamUpstreamKey throws 402 when team has no credits', async () => {
    const store = makeFakeStore()
    const deps: TeamCreditsDeps = {
      sealer: makeTestSealer(),
      collection: store.collection,
      managementKey: () => 'sk-mgmt-test',
    }

    await expect(resolveTeamUpstreamKey('unfunded-team', deps)).rejects.toMatchObject({
      status: 402,
      code: 'cerin_credits_exhausted',
    })
  })
})
