import { describe, expect, test } from 'bun:test'

import {
  beginExternalUsageAttempt,
  readTeamExternalUsageSummary,
  resolveTregUpstreamCostUsd,
  settleExternalUsageAttempt,
} from './external-usage'

import {
  assertTeamCreditsAvailable,
  clearTeamCreditBalanceCache,
  debitTeamExternalCredits,
  readTeamCreditBalance,
} from '@/lib/model-router/team-credits'
import {
  effectiveOpenRouterCeilingUsd,
  retailUsedFromUpstream,
} from '@/lib/model-router/team-credits-upstream'

import type { ExternalUsageRecord, ExternalUsageStore } from './external-usage'
import type { TeamCreditsStore, TeamModelCreditRecord } from '@/lib/model-router/team-credits'

function makeMemoryUsageStore() {
  const rows = new Map<string, ExternalUsageRecord>()
  const store: ExternalUsageStore = {
    insertOne: async (doc) => {
      rows.set(doc._id, { ...doc })
    },
    findOneAndUpdate: async (filter, update) => {
      const existing = rows.get(filter._id)

      if (!existing || existing.status !== filter.status) return null
      const next = { ...existing, ...update.$set }

      rows.set(filter._id, next)

      return next
    },
    aggregate: () => ({
      toArray: async () => {
        const grouped = new Map<
          string,
          { calls: number; failedCalls: number; upstreamCostUsd: number; retailCostUsd: number }
        >()

        for (const row of rows.values()) {
          if (row.status !== 'settled' && row.status !== 'failed') continue
          const cur = grouped.get(row.provider) ?? {
            calls: 0,
            failedCalls: 0,
            upstreamCostUsd: 0,
            retailCostUsd: 0,
          }

          if (row.status === 'settled') cur.calls += 1
          else cur.failedCalls += 1
          cur.upstreamCostUsd += row.upstreamCostUsd
          cur.retailCostUsd += row.retailCostUsd
          grouped.set(row.provider, cur)
        }

        return [...grouped.entries()].map(([provider, stats]) => ({ _id: provider, ...stats }))
      },
    }),
  }

  return { rows, store }
}

function makeMemoryCreditsStore(initial?: TeamModelCreditRecord) {
  let rec: TeamModelCreditRecord | null = initial ? { ...initial } : null
  const store: TeamCreditsStore = {
    findOne: async ({ teamId }) => (rec && rec.teamId === teamId ? { ...rec } : null),
    insertOne: async (doc) => {
      rec = { ...doc }
    },
    updateOne: async (_filter, update) => {
      if (!rec) return
      if (update.$inc?.grantedUsd) rec.grantedUsd += update.$inc.grantedUsd
      if (update.$inc?.upstreamLimitUsd) {
        rec.upstreamLimitUsd = (rec.upstreamLimitUsd ?? rec.grantedUsd) + update.$inc.upstreamLimitUsd
      }
      if (update.$inc?.externalUsedUsd) {
        rec.externalUsedUsd = (rec.externalUsedUsd ?? 0) + update.$inc.externalUsedUsd
      }
      if (update.$set) rec = { ...rec, ...update.$set }
    },
  }

  return { get: () => rec, store }
}

describe('external API usage metering and credit ledger', () => {
  test('parses exact x-treg-cost-usd header, charges $0 for catalog reads, and falls back on /call/*', () => {
    expect(
      resolveTregUpstreamCostUsd(
        '/call/branddev.brand.fonts',
        'POST',
        new Headers({ 'x-treg-cost-usd': '0.0125' }),
      ),
    ).toBeCloseTo(0.0125, 4)
    expect(resolveTregUpstreamCostUsd('/catalog/search', 'GET')).toBe(0)
    expect(resolveTregUpstreamCostUsd('/tools', 'GET')).toBe(0)
    expect(resolveTregUpstreamCostUsd('/call/apollo.people.search', 'POST')).toBeCloseTo(0.005, 4)
  })

  test('settles attempts idempotently (no double debit) and never debits failed attempts', async () => {
    const { rows, store } = makeMemoryUsageStore()
    const debits: number[] = []
    const deps = {
      collection: () => store,
      assertCredits: async () => undefined,
      debitCredits: async (_teamId: string, usd: number) => {
        debits.push(usd)

        return true
      },
      upstreamRatio: () => 0.5,
    }

    const okAttempt = await beginExternalUsageAttempt(
      {
        teamId: 'team-1',
        provider: 'treg',
        operation: 'POST /call/x',
        estimatedUpstreamCostUsd: 0.01,
      },
      deps,
    )

    expect(rows.get(okAttempt.attemptId)?.status).toBe('pending')

    const first = await settleExternalUsageAttempt(
      { attemptId: okAttempt.attemptId, teamId: 'team-1', succeeded: true, upstreamCostUsd: 0.01 },
      deps,
    )
    const duplicate = await settleExternalUsageAttempt(
      { attemptId: okAttempt.attemptId, teamId: 'team-1', succeeded: true, upstreamCostUsd: 0.01 },
      deps,
    )

    expect(first).toEqual({ debited: true, retailCostUsd: 0.02 })
    expect(duplicate).toEqual({ debited: false, retailCostUsd: 0.02 })
    expect(debits).toEqual([0.02])

    const failAttempt = await beginExternalUsageAttempt(
      {
        teamId: 'team-1',
        provider: 'composio',
        operation: 'GMAIL_FETCH_EMAILS',
        estimatedUpstreamCostUsd: 0.001,
      },
      deps,
    )

    await settleExternalUsageAttempt(
      { attemptId: failAttempt.attemptId, teamId: 'team-1', succeeded: false, upstreamCostUsd: 0.001 },
      deps,
    )
    expect(debits).toEqual([0.02])

    const summary = await readTeamExternalUsageSummary('team-1', 30, deps)

    expect(summary.totals).toEqual({
      calls: 1,
      failedCalls: 1,
      upstreamCostUsd: 0.01,
      retailCostUsd: 0.02,
    })
  })

  test('fails closed on OpenRouter outage, enforces combined exhaustion, and preserves upstreamLimitUsd ratio', async () => {
    clearTeamCreditBalanceCache()
    const mem = makeMemoryCreditsStore({
      teamId: 'team-1',
      openRouterKeyHash: 'hash-1',
      encryptedKey: { v: 1, alg: 'A256GCM', keyId: 'k1', iv: 'a', authTag: 'b', ciphertext: 'c' },
      grantedUsd: 10,
      upstreamLimitUsd: 7.4,
      legacyUsd: 0,
      externalUsedUsd: 4,
      createdAt: new Date(),
      updatedAt: new Date(),
    })

    // Outage fails closed with 503 rather than treating usage as $0
    await expect(
      assertTeamCreditsAvailable(
        'team-1',
        { requireCreditRecord: false },
        {
          collection: () => mem.store,
          managementKey: () => 'mgmt',
          readKeyUsage: async () => {
            throw new Error('openrouter down')
          },
        },
      ),
    ).rejects.toThrow('Unable to verify Cerin Credits balance')

    // Combined exhaustion: $6 LLM retail (4.44 upstream / 0.74) + $4 external = $10 granted -> 402
    await expect(
      assertTeamCreditsAvailable(
        'team-1',
        { requireCreditRecord: false },
        {
          collection: () => mem.store,
          managementKey: () => 'mgmt',
          upstreamRatio: () => 0.74,
          readKeyUsage: async () => ({ usage: 4.44, limit: 7.4, remaining: 2.96 }),
        },
      ),
    ).rejects.toThrow('exhausted')

    // Derived ceiling shrinks OpenRouter limit without mutating stored upstreamLimitUsd
    const patchedLimits: number[] = []
    const debited = await debitTeamExternalCredits('team-1', 1, {
      collection: () => mem.store,
      managementKey: () => 'mgmt',
      upstreamRatio: () => 0.74,
      fetchFn: (async (_url: unknown, init?: RequestInit) => {
        const raw = typeof init?.body === 'string' ? init.body : '{}'

        patchedLimits.push(JSON.parse(raw).limit as number)

        return new Response(JSON.stringify({ ok: true }), { status: 200 })
      }) as typeof fetch,
    })

    expect(debited).toBe(true)
    const updated = mem.get()

    expect(updated?.upstreamLimitUsd).toBeCloseTo(7.4, 4)
    expect(updated?.externalUsedUsd).toBe(5)
    expect(updated).not.toBeNull()
    expect(patchedLimits[0]).toBeCloseTo(effectiveOpenRouterCeilingUsd(updated!, 0.74), 4)
    expect(patchedLimits[0]).toBeCloseTo(3.7, 4)
    // Historical LLM conversion math remains intact
    expect(retailUsedFromUpstream(3.7, updated!, 0.74)).toBe(5)

    // Balance exposes combined usedUsd + breakdown
    const bal = await readTeamCreditBalance('team-1', {
      collection: () => mem.store,
      managementKey: () => 'mgmt',
      upstreamRatio: () => 0.74,
      readKeyUsage: async () => ({ usage: 1.48, limit: 3.7, remaining: 2.22 }),
    })

    expect(bal).toEqual({
      enabled: true,
      grantedUsd: 10,
      usedUsd: 7,
      remainingUsd: 3,
      llmUsedUsd: 2,
      externalUsedUsd: 5,
    })
  })

  test('exempts teams with no credit record from external admission blocking', async () => {
    const mem = makeMemoryCreditsStore()
    const res = await assertTeamCreditsAvailable(
      'legacy-team',
      { requireCreditRecord: false },
      { collection: () => mem.store },
    )

    expect(res).toEqual({ hasRecord: false, record: null })
  })
})
