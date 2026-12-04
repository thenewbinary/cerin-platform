import { withBillingLock } from '@/lib/billing/lock'
import { AppError } from '@/lib/errors'

import {
  clearTeamCreditBalanceCache,
  defaultTeamCreditsDeps,
  readTeamCreditBalance,
} from './team-credits'
import {
  createProvisionedKey,
  recordUpstreamLimitUsd,
  requireManagementKey,
  roundUsd,
  syncOpenRouterCeiling,
  upstreamLimitForCredits,
} from './team-credits-upstream'

import type { TeamCreditBalance, TeamCreditGrantRecord, TeamCreditsDeps } from './team-credits'

const MIN_GRANT_USD = 0.01
const MAX_GRANT_USD = 100_000

function isDuplicateKeyError(err: unknown): boolean {
  return typeof err === 'object' && err !== null && (err as { code?: unknown }).code === 11_000
}

async function claimOrCheckGrant(
  grants: ReturnType<typeof defaultTeamCreditsDeps.grantsCollection>,
  teamId: string,
  roundedAdd: number,
  grantKey: string,
  now: Date,
): Promise<'proceed' | 'already_applied'> {
  try {
    await grants.insertOne({
      _id: grantKey,
      teamId,
      addUsd: roundedAdd,
      status: 'pending',
      createdAt: now,
      updatedAt: now,
    } satisfies TeamCreditGrantRecord)

    return 'proceed'
  } catch (err) {
    if (!isDuplicateKeyError(err)) throw err
    const existing = await grants.findOne({ _id: grantKey })

    if (!existing) throw err
    if (existing.teamId !== teamId) {
      throw new AppError(409, 'grant_team_mismatch', 'Credit grant key belongs to another team.')
    }

    return existing.status === 'applied' ? 'already_applied' : 'proceed'
  }
}

/**
 * Idempotently and atomically applies a billing credit grant keyed by `grantKey` (e.g.
 * `stripe:cs_...`). Records the grant in `team_credit_grants`, increments `grantedUsd` at most
 * once via conditional `$inc` + `$addToSet`, reconciles OpenRouter's key ceiling to the durable
 * total, and marks the grant `applied`. Safe to retry after partial upstream failures.
 */
export async function reconcileTeamCredits(
  teamId: string,
  addUsd: number,
  grantKey: string,
  overrides: TeamCreditsDeps = {},
): Promise<TeamCreditBalance> {
  if (!Number.isFinite(addUsd) || addUsd < MIN_GRANT_USD || addUsd > MAX_GRANT_USD) {
    throw new AppError(400, 'invalid_credit_amount', 'Credit grant must be a positive USD amount.')
  }
  if (!grantKey.trim()) {
    throw new AppError(400, 'invalid_grant_key', 'Grant idempotency key is required.')
  }
  const deps = { ...defaultTeamCreditsDeps, ...overrides }
  const managementKey = requireManagementKey(deps.managementKey)
  const store = deps.collection()
  const grants = deps.grantsCollection()
  const roundedAdd = roundUsd(addUsd)

  return withBillingLock(
    `credits:${teamId}`,
    30_000,
    async (lock) => {
      const now = new Date(deps.now())
      const claimed = await claimOrCheckGrant(grants, teamId, roundedAdd, grantKey, now)

      if (claimed === 'already_applied') return readTeamCreditBalance(teamId, overrides)

      let record = await store.findOne({ teamId })
      let freshlyProvisioned = false
      const addUpstreamUsd = upstreamLimitForCredits(roundedAdd, deps.upstreamRatio())
      const foldGrant = async (existingRec: typeof record) => {
        if (existingRec && existingRec.upstreamLimitUsd === undefined) {
          await store.updateOne(
            { teamId, appliedGrantKeys: { $ne: grantKey } },
            {
              $inc: { grantedUsd: roundedAdd },
              $addToSet: { appliedGrantKeys: grantKey },
              $set: {
                legacyUsd: roundUsd(existingRec.grantedUsd),
                upstreamLimitUsd: roundUsd(recordUpstreamLimitUsd(existingRec) + addUpstreamUsd),
                updatedAt: now,
              },
            },
          )
        } else {
          await store.updateOne(
            { teamId, appliedGrantKeys: { $ne: grantKey } },
            {
              $inc: { grantedUsd: roundedAdd, upstreamLimitUsd: addUpstreamUsd },
              $addToSet: { appliedGrantKeys: grantKey },
              $set: { updatedAt: now },
            },
          )
        }
      }

      if (!record) {
        await lock.assertHeld()
        const provisioned = await createProvisionedKey(
          managementKey,
          teamId,
          addUpstreamUsd,
          deps.fetchFn,
        )
        const encryptedKey = deps.sealer.seal(provisioned.key)

        try {
          await store.insertOne({
            teamId,
            openRouterKeyHash: provisioned.hash,
            encryptedKey,
            grantedUsd: roundedAdd,
            upstreamLimitUsd: addUpstreamUsd,
            legacyUsd: 0,
            appliedGrantKeys: [grantKey],
            createdAt: now,
            updatedAt: now,
          })
          freshlyProvisioned = true
        } catch (err) {
          if (!isDuplicateKeyError(err)) throw err
          await foldGrant(await store.findOne({ teamId }))
        }
      } else {
        await foldGrant(record)
      }
      record = await store.findOne({ teamId })

      if (!record) {
        throw new AppError(
          502,
          'model_router_unavailable',
          'Could not reconcile Cerin Credits ledger.',
        )
      }

      if (!freshlyProvisioned) {
        await syncOpenRouterCeiling(store, teamId, managementKey, deps.fetchFn, lock.assertHeld)
      }

      await grants.updateOne(
        { _id: grantKey },
        { $set: { status: 'applied', updatedAt: new Date(deps.now()) } },
      )
      clearTeamCreditBalanceCache()

      return readTeamCreditBalance(teamId, overrides)
    },
    { locks: deps.locksCollection, now: deps.now },
  )
}
