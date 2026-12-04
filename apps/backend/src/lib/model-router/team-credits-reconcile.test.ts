import { describe, expect, test } from 'bun:test'

import { makeMemoryLockStore } from '@/lib/billing/stripe-test-fixtures'
import { clearTeamCreditBalanceCache } from '@/lib/model-router/team-credits'
import { reconcileTeamCredits } from '@/lib/model-router/team-credits-reconcile'

import type { FetchInput } from '@/lib/billing/stripe-test-fixtures'
import type { TeamCreditGrantRecord, TeamModelCreditRecord } from '@/lib/model-router/team-credits'

function makeCreditFixture(initialUsd: number, teamId: string) {
  const creditDoc: TeamModelCreditRecord = {
    teamId,
    openRouterKeyHash: `hash_${teamId}`,
    encryptedKey: { v: 1, alg: 'A256GCM', keyId: 'v1', iv: 'a', authTag: 'b', ciphertext: 'c' },
    grantedUsd: initialUsd,
    appliedGrantKeys: [],
    createdAt: new Date(0),
    updatedAt: new Date(0),
  }
  const grantsMap = new Map<string, TeamCreditGrantRecord>()

  const store = {
    findOne: () => Promise.resolve({ ...creditDoc }),
    insertOne: (doc: TeamModelCreditRecord) => {
      Object.assign(creditDoc, doc)

      return Promise.resolve()
    },
    updateOne: (
      filter: { teamId: string; appliedGrantKeys?: { $ne: string } },
      update: {
        $set?: Partial<TeamModelCreditRecord>
        $inc?: { grantedUsd?: number }
        $addToSet?: { appliedGrantKeys?: string }
      },
    ) => {
      if (
        filter.appliedGrantKeys?.$ne &&
        (creditDoc.appliedGrantKeys ?? []).includes(filter.appliedGrantKeys.$ne)
      ) {
        return Promise.resolve()
      }
      if (update.$inc?.grantedUsd) creditDoc.grantedUsd += update.$inc.grantedUsd
      if (update.$addToSet?.appliedGrantKeys) {
        creditDoc.appliedGrantKeys = [
          ...(creditDoc.appliedGrantKeys ?? []),
          update.$addToSet.appliedGrantKeys,
        ]
      }
      if (update.$set) Object.assign(creditDoc, update.$set)

      return Promise.resolve()
    },
  }

  const grantsCollection = {
    findOne: ({ _id }: { _id: string }) => Promise.resolve(grantsMap.get(_id) ?? null),
    insertOne: (doc: TeamCreditGrantRecord) => {
      if (grantsMap.has(doc._id)) {
        return Promise.reject(Object.assign(new Error('dup'), { code: 11_000 }))
      }
      grantsMap.set(doc._id, { ...doc })

      return Promise.resolve()
    },
    updateOne: ({ _id }: { _id: string }, update: { $set: Partial<TeamCreditGrantRecord> }) => {
      const cur = grantsMap.get(_id)

      if (cur) Object.assign(cur, update.$set)

      return Promise.resolve()
    },
  }

  return { creditDoc, grantsMap, store, grantsCollection }
}

describe('Atomic idempotent reconcileTeamCredits', () => {
  test('retries after OpenRouter PATCH failure without double-incrementing grantedUsd', async () => {
    clearTeamCreditBalanceCache()
    const { creditDoc, grantsMap, store, grantsCollection } = makeCreditFixture(25, 'team-atomic')
    let patchAttempts = 0
    const seenLimits: number[] = []

    const fetchFn = ((_input: FetchInput, init?: RequestInit) => {
      patchAttempts += 1
      const body = JSON.parse(typeof init?.body === 'string' ? init.body : '{}') as {
        limit: number
      }

      seenLimits.push(body.limit)
      if (patchAttempts === 1)
        return Promise.resolve(new Response('transient 502', { status: 502 }))

      return Promise.resolve(new Response('{}', { status: 200 }))
    }) as typeof fetch

    const deps = {
      fetchFn,
      collection: () => store,
      grantsCollection: () => grantsCollection,
      locksCollection: makeMemoryLockStore(),
      managementKey: () => 'sk-or-mgmt-test',
      readKeyUsage: () => Promise.resolve(undefined),
    }

    await expect(
      reconcileTeamCredits('team-atomic', 100, 'stripe:cs_retry', deps),
    ).rejects.toThrow()
    expect(creditDoc.grantedUsd).toBe(125)
    expect(grantsMap.get('stripe:cs_retry')?.status).toBe('pending')

    const bal = await reconcileTeamCredits('team-atomic', 100, 'stripe:cs_retry', deps)

    expect(creditDoc.grantedUsd).toBe(125)
    // Legacy $25 kept 1:1 ($25) + new $100 at 0.74 ($74) = $99 upstream ceiling (never retroactively cuts legacy balance)
    expect(seenLimits).toEqual([99, 99])
    expect(grantsMap.get('stripe:cs_retry')?.status).toBe('applied')
    expect(bal.grantedUsd).toBe(125)

    await reconcileTeamCredits('team-atomic', 100, 'stripe:cs_retry', deps)
    expect(patchAttempts).toBe(2)
  })

  test('overlapping writer after lease loss repairs OpenRouter ceiling upward to durable total', async () => {
    clearTeamCreditBalanceCache()
    const { creditDoc, store, grantsCollection } = makeCreditFixture(100, 'team-overlap')
    const pushedLimits: number[] = []
    let clockMs = 1_700_000_000_000

    const fetchFn = ((_input: FetchInput, init?: RequestInit) => {
      const { limit } = JSON.parse(typeof init?.body === 'string' ? init.body : '{}') as {
        limit: number
      }

      pushedLimits.push(limit)
      if (pushedLimits.length === 1) {
        // Simulate lease expiring mid-PATCH while a concurrent grant raises durable total by $20 ($14.80 upstream).
        clockMs += 31_000
        creditDoc.grantedUsd = 130
        creditDoc.upstreamLimitUsd = 122.2
      }

      return Promise.resolve(new Response('{}', { status: 200 }))
    }) as typeof fetch

    await expect(
      reconcileTeamCredits('team-overlap', 10, 'stripe:cs_overlap', {
        fetchFn,
        collection: () => store,
        grantsCollection: () => grantsCollection,
        locksCollection: makeMemoryLockStore(),
        managementKey: () => 'sk-or-mgmt-test',
        readKeyUsage: () => Promise.resolve(undefined),
        now: () => clockMs,
      }),
    ).rejects.toMatchObject({ code: 'billing_lock_lost' })

    // Legacy $100 kept 1:1 + $10*0.74 = $107.40; expired writer repairs upward to $122.20 after concurrent grant.
    expect(pushedLimits).toEqual([107.4, 122.2])
  })
})
