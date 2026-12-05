import { randomUUID } from 'node:crypto'

import { config } from '@/config'
import { db } from '@/lib/db'
import {
  assertTeamCreditsAvailable,
  debitTeamExternalCredits,
} from '@/lib/model-router/team-credits'
import { roundUsd } from '@/lib/model-router/team-credits-upstream'
import { logEvent } from '@/lib/observability'

import type { TeamCreditsDeps } from '@/lib/model-router/team-credits'
import type { Collection } from 'mongodb'

export type ExternalUsageProvider =
  | 'treg'
  | 'phonic'
  | 'scrape_creators'
  | 'open_commerce'
  | 'composio'
  | 'voice_stt'

export type ExternalUsageStatus = 'pending' | 'settled' | 'failed'

export type ExternalUsageRecord = {
  _id: string
  teamId: string
  userId?: string
  sessionId?: string
  provider: ExternalUsageProvider
  operation: string
  status: ExternalUsageStatus
  upstreamCostUsd: number
  retailCostUsd: number
  externalCallId?: string
  httpStatus?: number
  durationMs?: number
  createdAt: Date
  settledAt?: Date
}

export type ExternalUsageSummaryRow = {
  provider: ExternalUsageProvider
  calls: number
  failedCalls: number
  upstreamCostUsd: number
  retailCostUsd: number
}

export type ExternalUsageSummary = {
  windowDays: number
  totals: { calls: number; failedCalls: number; upstreamCostUsd: number; retailCostUsd: number }
  byProvider: ExternalUsageSummaryRow[]
}

/** Baseline upstream unit costs (USD) for metered external APIs when upstream does not return exact cost headers. */
export const EXTERNAL_UNIT_UPSTREAM_USD = {
  tregDefaultCall: 0.005,
  phonicCall: 0.08,
  scrapeCreators: 0.002,
  openCommerce: 0.002,
  composio: 0.001,
  voiceStt: 0.006,
} as const

export const externalApiUsage = (): Collection<ExternalUsageRecord> =>
  db().collection<ExternalUsageRecord>('external_api_usage')

export type ExternalUsageStore = {
  insertOne(doc: ExternalUsageRecord): Promise<unknown>
  findOneAndUpdate(
    filter: { _id: string; status: 'pending' },
    update: { $set: Partial<ExternalUsageRecord> },
  ): Promise<ExternalUsageRecord | null>
  aggregate(pipeline: Record<string, unknown>[]): { toArray(): Promise<Record<string, unknown>[]> }
}

export type ExternalUsageDeps = {
  collection?: () => ExternalUsageStore
  assertCredits?: (teamId: string) => Promise<unknown>
  debitCredits?: (teamId: string, retailCostUsd: number) => Promise<boolean>
  upstreamRatio?: () => number
  now?: () => number
  creditsDeps?: TeamCreditsDeps
}

const defaultDeps = {
  collection: externalApiUsage as unknown as () => ExternalUsageStore,
  assertCredits: (teamId: string, creditsDeps?: TeamCreditsDeps) =>
    assertTeamCreditsAvailable(teamId, { requireCreditRecord: false }, creditsDeps),
  debitCredits: (teamId: string, retailCostUsd: number, creditsDeps?: TeamCreditsDeps) =>
    debitTeamExternalCredits(teamId, retailCostUsd, creditsDeps),
  upstreamRatio: () => config.billing.creditUpstreamRatio,
  now: Date.now,
}

export function retailFromUpstreamCost(upstreamCostUsd: number, ratio: number): number {
  if (!Number.isFinite(upstreamCostUsd) || upstreamCostUsd <= 0) return 0
  const safeRatio = Number.isFinite(ratio) && ratio > 0 && ratio <= 1 ? ratio : 0.74

  return roundUsd(upstreamCostUsd / safeRatio)
}

/** Parses exact Treg cost header (`x-treg-cost-usd`) when present, else falls back by endpoint path. */
export function resolveTregUpstreamCostUsd(
  subpath: string,
  method: string,
  responseHeaders?: Headers,
): number {
  const rawHeader = responseHeaders?.get('x-treg-cost-usd')

  if (rawHeader !== null && rawHeader !== undefined && rawHeader.trim() !== '') {
    const parsed = Number(rawHeader)

    if (Number.isFinite(parsed) && parsed >= 0) return roundUsd(parsed)
  }
  const clean = subpath.replace(/^\/+/u, '').toLowerCase()

  if (clean.startsWith('catalog') || clean === 'tools' || clean.startsWith('calls/')) return 0
  if (clean.startsWith('call/') || method.toUpperCase() !== 'GET') {
    return EXTERNAL_UNIT_UPSTREAM_USD.tregDefaultCall
  }

  return 0
}

/**
 * Authorizes a billable external API call and records a durable `pending` attempt BEFORE upstream
 * dispatch so crashes never lose auditability and settlement is strictly idempotent.
 */
export async function beginExternalUsageAttempt(
  input: {
    teamId: string
    userId?: string
    sessionId?: string
    provider: ExternalUsageProvider
    operation: string
    estimatedUpstreamCostUsd: number
  },
  overrides: ExternalUsageDeps = {},
): Promise<{ attemptId: string; startedAtMs: number }> {
  const nowFn = overrides.now ?? defaultDeps.now
  const startedAtMs = nowFn()

  if (input.estimatedUpstreamCostUsd > 0) {
    if (overrides.assertCredits) await overrides.assertCredits(input.teamId)
    else await defaultDeps.assertCredits(input.teamId, overrides.creditsDeps)
  }

  const attemptId = randomUUID()
  const store = (overrides.collection ?? defaultDeps.collection)()

  await store
    .insertOne({
      _id: attemptId,
      teamId: input.teamId,
      ...(input.userId ? { userId: input.userId } : {}),
      ...(input.sessionId ? { sessionId: input.sessionId } : {}),
      provider: input.provider,
      operation: input.operation.slice(0, 160),
      status: 'pending',
      upstreamCostUsd: 0,
      retailCostUsd: 0,
      createdAt: new Date(startedAtMs),
    })
    .catch((error: unknown) => {
      logEvent('warn', 'billing.external_usage.insert_failed', {
        team_id: input.teamId,
        provider: input.provider,
        error: error instanceof Error ? error.message : String(error),
      })
    })

  return { attemptId, startedAtMs }
}

/**
 * Atomically transitions a `pending` attempt to `settled` or `failed`. Credits are debited at most
 * once per attempt (only when this call wins the `pending -> settled` transition).
 */
export async function settleExternalUsageAttempt(
  input: {
    attemptId: string
    teamId: string
    succeeded: boolean
    upstreamCostUsd: number
    externalCallId?: string | null
    httpStatus?: number
    startedAtMs?: number
  },
  overrides: ExternalUsageDeps = {},
): Promise<{ debited: boolean; retailCostUsd: number }> {
  const nowFn = overrides.now ?? defaultDeps.now
  const ratio = (overrides.upstreamRatio ?? defaultDeps.upstreamRatio)()
  const upstreamCostUsd =
    input.succeeded && Number.isFinite(input.upstreamCostUsd) && input.upstreamCostUsd > 0
      ? roundUsd(input.upstreamCostUsd)
      : 0
  const retailCostUsd = input.succeeded ? retailFromUpstreamCost(upstreamCostUsd, ratio) : 0
  const settledAt = new Date(nowFn())
  const durationMs =
    input.startedAtMs !== undefined ? Math.max(0, nowFn() - input.startedAtMs) : undefined
  const store = (overrides.collection ?? defaultDeps.collection)()

  const matched = await store
    .findOneAndUpdate(
      { _id: input.attemptId, status: 'pending' },
      {
        $set: {
          status: input.succeeded ? 'settled' : 'failed',
          upstreamCostUsd,
          retailCostUsd,
          ...(input.externalCallId ? { externalCallId: input.externalCallId.slice(0, 160) } : {}),
          ...(input.httpStatus !== undefined ? { httpStatus: input.httpStatus } : {}),
          ...(durationMs !== undefined ? { durationMs } : {}),
          settledAt,
        },
      },
    )
    .catch((error: unknown) => {
      logEvent('warn', 'billing.external_usage.settle_failed', {
        attempt_id: input.attemptId,
        team_id: input.teamId,
        error: error instanceof Error ? error.message : String(error),
      })

      return null
    })

  if (!matched || !input.succeeded || retailCostUsd <= 0) {
    return { debited: false, retailCostUsd }
  }

  const debited = await (overrides.debitCredits
    ? overrides.debitCredits(input.teamId, retailCostUsd)
    : defaultDeps.debitCredits(input.teamId, retailCostUsd, overrides.creditsDeps)
  ).catch((error: unknown) => {
    logEvent('warn', 'billing.external_usage.debit_failed', {
      attempt_id: input.attemptId,
      team_id: input.teamId,
      retail_cost_usd: retailCostUsd,
      error: error instanceof Error ? error.message : String(error),
    })

    return false
  })

  return { debited, retailCostUsd }
}

/** Aggregates metered external API usage per provider for a team over `windowDays`. */
export async function readTeamExternalUsageSummary(
  teamId: string,
  windowDays = 30,
  overrides: ExternalUsageDeps = {},
): Promise<ExternalUsageSummary> {
  const days = Math.max(1, Math.min(365, Math.floor(windowDays)))
  const nowFn = overrides.now ?? defaultDeps.now
  const since = new Date(nowFn() - days * 86_400_000)
  const store = (overrides.collection ?? defaultDeps.collection)()

  const rows = await store
    .aggregate([
      { $match: { teamId, createdAt: { $gte: since }, status: { $in: ['settled', 'failed'] } } },
      {
        $group: {
          _id: '$provider',
          calls: { $sum: { $cond: [{ $eq: ['$status', 'settled'] }, 1, 0] } },
          failedCalls: { $sum: { $cond: [{ $eq: ['$status', 'failed'] }, 1, 0] } },
          upstreamCostUsd: { $sum: '$upstreamCostUsd' },
          retailCostUsd: { $sum: '$retailCostUsd' },
        },
      },
      { $sort: { retailCostUsd: -1, calls: -1 } },
    ])
    .toArray()

  const byProvider: ExternalUsageSummaryRow[] = rows.map((row) => ({
    provider: row._id as ExternalUsageProvider,
    calls: Number(row.calls ?? 0),
    failedCalls: Number(row.failedCalls ?? 0),
    upstreamCostUsd: roundUsd(Number(row.upstreamCostUsd ?? 0)),
    retailCostUsd: roundUsd(Number(row.retailCostUsd ?? 0)),
  }))

  return {
    windowDays: days,
    totals: {
      calls: byProvider.reduce((sum, r) => sum + r.calls, 0),
      failedCalls: byProvider.reduce((sum, r) => sum + r.failedCalls, 0),
      upstreamCostUsd: roundUsd(byProvider.reduce((sum, r) => sum + r.upstreamCostUsd, 0)),
      retailCostUsd: roundUsd(byProvider.reduce((sum, r) => sum + r.retailCostUsd, 0)),
    },
    byProvider,
  }
}
