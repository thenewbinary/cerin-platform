import { config } from '@/config'
import { readOpenRouterKey } from '@/lib/agent/devices/box-openrouter'
import { billingLocks, withBillingLock } from '@/lib/billing/lock'
import { createSealer } from '@/lib/byos/secrets/shared'
import { db } from '@/lib/db'
import { AppError } from '@/lib/errors'

import {
  assertTeamCreditsAvailableCore,
  debitTeamExternalCreditsCore,
} from './team-credits-admission'
import {
  createProvisionedKey,
  recordUpstreamLimitUsd,
  requireManagementKey,
  retailUsedFromUpstream,
  roundUsd,
  syncOpenRouterCeiling,
  upstreamLimitForCredits,
} from './team-credits-upstream'

import type { TeamCreditsStore, TeamModelCreditRecord } from './team-credits-upstream'
import type { OpenRouterKeyUsage } from '@/lib/agent/devices/box-openrouter'
import type { BillingLockStore } from '@/lib/billing/lock'
import type { Sealer } from '@/lib/byos/secrets/shared'
import type { Collection } from 'mongodb'

export type { TeamCreditsStore, TeamModelCreditRecord }

const BALANCE_CACHE_MS = 60_000
const MIN_GRANT_USD = 0.01
const MAX_GRANT_USD = 100_000

export type TeamCreditBalance = {
  enabled: boolean
  grantedUsd: number
  usedUsd: number
  remainingUsd: number
  llmUsedUsd?: number
  externalUsedUsd?: number
}

export type TeamCreditGrantRecord = {
  _id: string
  teamId: string
  addUsd: number
  status: 'pending' | 'applied'
  createdAt: Date
  updatedAt: Date
}

export const teamModelCredits = (): Collection<TeamModelCreditRecord> =>
  db().collection<TeamModelCreditRecord>('team_model_credits')

export const teamCreditGrants = (): Collection<TeamCreditGrantRecord> =>
  db().collection<TeamCreditGrantRecord>('team_credit_grants')

const defaultSealer: Sealer = createSealer({
  subject: 'Cerin model router credentials',
  keyEnvs: [
    'MODEL_ROUTER_ENCRYPTION_KEY',
    'LINODE_BYOK_ENCRYPTION_KEY',
    'CLOUDFLARE_BYOK_ENCRYPTION_KEY',
  ],
  keyId: () => config.modelRouter.encryptionKeyId,
  recovery: 'Re-provision Cerin model credits for this team.',
})

const balanceCache = new Map<string, { expires: number; balance: TeamCreditBalance }>()

export type TeamCreditGrantsStore = {
  findOne(filter: { _id: string }): Promise<TeamCreditGrantRecord | null>
  insertOne(doc: TeamCreditGrantRecord): Promise<unknown>
  updateOne(
    filter: { _id: string },
    update: { $set: Partial<TeamCreditGrantRecord> },
  ): Promise<unknown>
}

export type TeamCreditsDeps = {
  fetchFn?: typeof fetch
  sealer?: Sealer
  collection?: () => TeamCreditsStore
  grantsCollection?: () => TeamCreditGrantsStore
  locksCollection?: () => BillingLockStore
  readKeyUsage?: (hash: string) => Promise<OpenRouterKeyUsage | undefined>
  managementKey?: () => string | undefined
  upstreamRatio?: () => number
  now?: () => number
}

export const defaultTeamCreditsDeps = {
  fetchFn: fetch,
  sealer: defaultSealer,
  collection: teamModelCredits as () => TeamCreditsStore,
  grantsCollection: teamCreditGrants as () => TeamCreditGrantsStore,
  locksCollection: billingLocks as () => BillingLockStore,
  readKeyUsage: readOpenRouterKey,
  managementKey: () => config.box.openRouterManagementKey,
  upstreamRatio: () => config.billing.creditUpstreamRatio,
  now: Date.now,
}

export function modelRouterEnabled(deps: Pick<TeamCreditsDeps, 'managementKey'> = {}): boolean {
  return Boolean((deps.managementKey ?? defaultTeamCreditsDeps.managementKey)())
}

/**
 * Grants `addUsd` of Cerin Credits to `teamId`, provisioning a server-side encrypted key on
 * first grant or raising its upstream spend ceiling on top-ups.
 */
export async function grantTeamCredits(
  teamId: string,
  addUsd: number,
  overrides: TeamCreditsDeps = {},
): Promise<TeamCreditBalance> {
  if (!Number.isFinite(addUsd) || addUsd < MIN_GRANT_USD || addUsd > MAX_GRANT_USD) {
    throw new AppError(400, 'invalid_credit_amount', 'Credit grant must be a positive USD amount.')
  }
  const deps = { ...defaultTeamCreditsDeps, ...overrides }
  const managementKey = requireManagementKey(deps.managementKey)
  const store = deps.collection()

  const runGrant = async (assertHeld?: () => Promise<void>): Promise<TeamCreditBalance> => {
    const existing = await store.findOne({ teamId })
    const now = new Date(deps.now())

    if (!existing) {
      await assertHeld?.()
      const grantedUsd = roundUsd(addUsd)
      const upstreamLimitUsd = upstreamLimitForCredits(grantedUsd, deps.upstreamRatio())
      const provisioned = await createProvisionedKey(
        managementKey,
        teamId,
        upstreamLimitUsd,
        deps.fetchFn,
      )
      const encryptedKey = deps.sealer.seal(provisioned.key)

      await store.insertOne({
        teamId,
        openRouterKeyHash: provisioned.hash,
        encryptedKey,
        grantedUsd,
        upstreamLimitUsd,
        legacyUsd: 0,
        createdAt: now,
        updatedAt: now,
      })
      balanceCache.delete(teamId)

      return { enabled: true, grantedUsd, usedUsd: 0, remainingUsd: grantedUsd }
    }

    const roundedAdd = roundUsd(addUsd)
    const addUpstreamUsd = upstreamLimitForCredits(roundedAdd, deps.upstreamRatio())

    await assertHeld?.()
    if (existing.upstreamLimitUsd === undefined) {
      // Legacy pre-ratio record: preserve its existing 1:1 bucket FIFO and apply ratio prospectively to the new grant.
      await store.updateOne(
        { teamId },
        {
          $inc: { grantedUsd: roundedAdd },
          $set: {
            legacyUsd: roundUsd(existing.grantedUsd),
            upstreamLimitUsd: roundUsd(recordUpstreamLimitUsd(existing) + addUpstreamUsd),
            updatedAt: now,
          },
        },
      )
    } else {
      await store.updateOne(
        { teamId },
        {
          $inc: { grantedUsd: roundedAdd, upstreamLimitUsd: addUpstreamUsd },
          $set: { updatedAt: now },
        },
      )
    }
    await syncOpenRouterCeiling(
      store,
      teamId,
      managementKey,
      deps.fetchFn,
      assertHeld,
      deps.upstreamRatio(),
    )
    balanceCache.delete(teamId)

    return readTeamCreditBalance(teamId, overrides)
  }

  return overrides.collection && !overrides.locksCollection
    ? runGrant()
    : withBillingLock(`credits:${teamId}`, 30_000, (lock) => runGrant(lock.assertHeld), {
        locks: deps.locksCollection,
        now: deps.now,
      })
}

export async function readTeamCreditBalance(
  teamId: string,
  overrides: TeamCreditsDeps = {},
): Promise<TeamCreditBalance> {
  const deps = { ...defaultTeamCreditsDeps, ...overrides }

  if (!modelRouterEnabled(deps)) {
    return { enabled: false, grantedUsd: 0, usedUsd: 0, remainingUsd: 0 }
  }
  const cached = balanceCache.get(teamId)

  if (cached && cached.expires > deps.now()) return cached.balance
  const record = await deps.collection().findOne({ teamId })

  if (!record) {
    return { enabled: true, grantedUsd: 0, usedUsd: 0, remainingUsd: 0 }
  }
  const grantedUsd = roundUsd(record.grantedUsd)
  const live = await deps.readKeyUsage(record.openRouterKeyHash).catch(() => null)
  const llmUsedUsd = live ? retailUsedFromUpstream(live.usage, record, deps.upstreamRatio()) : 0
  const externalUsedUsd = roundUsd(Math.max(0, record.externalUsedUsd ?? 0))
  const usedUsd = Math.min(grantedUsd, roundUsd(llmUsedUsd + externalUsedUsd))
  const balance: TeamCreditBalance = {
    enabled: true,
    grantedUsd,
    usedUsd,
    remainingUsd: roundUsd(Math.max(0, grantedUsd - usedUsd)),
    ...(externalUsedUsd > 0 ? { llmUsedUsd, externalUsedUsd } : {}),
  }

  balanceCache.set(teamId, { expires: deps.now() + BALANCE_CACHE_MS, balance })

  return balance
}

export async function assertTeamCreditsAvailable(
  teamId: string,
  opts: { requireCreditRecord: boolean },
  overrides: TeamCreditsDeps = {},
): Promise<{ hasRecord: boolean; record: TeamModelCreditRecord | null }> {
  const deps = {
    ...defaultTeamCreditsDeps,
    ...overrides,
    invalidateBalanceCache: (id: string) => balanceCache.delete(id),
  }

  return assertTeamCreditsAvailableCore(teamId, opts, deps)
}

export async function debitTeamExternalCredits(
  teamId: string,
  retailCostUsd: number,
  overrides: TeamCreditsDeps = {},
): Promise<boolean> {
  const deps = {
    ...defaultTeamCreditsDeps,
    ...overrides,
    invalidateBalanceCache: (id: string) => balanceCache.delete(id),
  }

  return debitTeamExternalCreditsCore(
    teamId,
    retailCostUsd,
    deps,
    Boolean(overrides.collection && !overrides.locksCollection),
  )
}

/** Resolves the decrypted upstream key server-side after enforcing combined credit availability; never returned to clients. */
export async function resolveTeamUpstreamKey(
  teamId: string,
  overrides: TeamCreditsDeps = {},
): Promise<string> {
  const deps = { ...defaultTeamCreditsDeps, ...overrides }

  requireManagementKey(deps.managementKey)
  const { record } = await assertTeamCreditsAvailable(teamId, { requireCreditRecord: true }, deps)

  if (!record) {
    throw new AppError(
      402,
      'cerin_credits_exhausted',
      'No Cerin Credits are available for this team. Add credits in Billing to use Cerin Models.',
    )
  }

  return deps.sealer.open(record.encryptedKey)
}

export function clearTeamCreditBalanceCache(): void {
  balanceCache.clear()
}
