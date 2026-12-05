import { withBillingLock } from '@/lib/billing/lock'
import { AppError } from '@/lib/errors'
import { logEvent } from '@/lib/observability'

import {
  retailUsedFromUpstream,
  roundUsd,
  syncOpenRouterCeiling,
} from './team-credits-upstream'

import type { TeamCreditsDeps, TeamModelCreditRecord } from './team-credits'
import type { OpenRouterKeyUsage } from '@/lib/agent/devices/box-openrouter'

export type CreditAdmissionRuntimeDeps = Required<
  Pick<
    TeamCreditsDeps,
    | 'fetchFn'
    | 'collection'
    | 'locksCollection'
    | 'readKeyUsage'
    | 'managementKey'
    | 'upstreamRatio'
    | 'now'
  >
> & { invalidateBalanceCache: (teamId: string) => void }

/**
 * Authoritative credit admission check (bypasses display cache and fails closed if upstream usage
 * cannot be verified). When `requireCreditRecord` is false, teams with no credit ledger record yet
 * remain exempt so legacy/internal workspaces without credit packs are logged without blocking.
 */
export async function assertTeamCreditsAvailableCore(
  teamId: string,
  opts: { requireCreditRecord: boolean },
  deps: CreditAdmissionRuntimeDeps,
): Promise<{ hasRecord: boolean; record: TeamModelCreditRecord | null }> {
  const record = await deps.collection().findOne({ teamId })

  if (!record) {
    if (opts.requireCreditRecord) {
      throw new AppError(
        402,
        'cerin_credits_exhausted',
        'No Cerin Credits are available for this team. Add credits in Billing to use Cerin Models.',
      )
    }

    return { hasRecord: false, record: null }
  }

  const grantedUsd = roundUsd(record.grantedUsd)
  const externalUsedUsd = roundUsd(Math.max(0, record.externalUsedUsd ?? 0))

  if (grantedUsd <= 0 || roundUsd(grantedUsd - externalUsedUsd) <= 0) {
    throw new AppError(
      402,
      'cerin_credits_exhausted',
      'Cerin Credits are exhausted for this team. Add credits in Billing to continue.',
    )
  }

  if (deps.managementKey()) {
    let live: OpenRouterKeyUsage | undefined

    try {
      live = await deps.readKeyUsage(record.openRouterKeyHash)
    } catch {
      throw new AppError(
        503,
        'model_router_unavailable',
        'Unable to verify Cerin Credits balance right now. Please retry.',
      )
    }
    if (!live) {
      throw new AppError(
        503,
        'model_router_unavailable',
        'Unable to verify Cerin Credits balance right now. Please retry.',
      )
    }
    const llmUsedUsd = retailUsedFromUpstream(live.usage, record, deps.upstreamRatio())

    if (roundUsd(grantedUsd - roundUsd(llmUsedUsd + externalUsedUsd)) <= 0) {
      throw new AppError(
        402,
        'cerin_credits_exhausted',
        'Cerin Credits are exhausted for this team. Add credits in Billing to continue.',
      )
    }
  }

  return { hasRecord: true, record }
}

/**
 * Atomically debits settled external API retail spend against `team_model_credits.externalUsedUsd`
 * under the per-team billing lock and reconciles the derived OpenRouter ceiling.
 */
export async function debitTeamExternalCreditsCore(
  teamId: string,
  retailCostUsd: number,
  deps: CreditAdmissionRuntimeDeps,
  skipLock: boolean,
): Promise<boolean> {
  const delta = roundUsd(retailCostUsd)

  if (!Number.isFinite(delta) || delta <= 0) return false
  const store = deps.collection()

  const runDebit = async (assertHeld?: () => Promise<void>): Promise<boolean> => {
    const existing = await store.findOne({ teamId })

    if (!existing) return false
    await assertHeld?.()
    await store.updateOne(
      { teamId },
      { $inc: { externalUsedUsd: delta }, $set: { updatedAt: new Date(deps.now()) } },
    )
    deps.invalidateBalanceCache(teamId)

    const managementKey = deps.managementKey()

    if (managementKey && existing.openRouterKeyHash) {
      await syncOpenRouterCeiling(
        store,
        teamId,
        managementKey,
        deps.fetchFn,
        assertHeld,
        deps.upstreamRatio(),
      ).catch((error: unknown) => {
        logEvent('warn', 'billing.credits.ceiling_sync_failed', {
          team_id: teamId,
          error: error instanceof Error ? error.message : String(error),
        })
      })
    }

    return true
  }

  return skipLock
    ? runDebit()
    : withBillingLock(`credits:${teamId}`, 30_000, (lock) => runDebit(lock.assertHeld), {
        locks: deps.locksCollection,
        now: deps.now,
      })
}
