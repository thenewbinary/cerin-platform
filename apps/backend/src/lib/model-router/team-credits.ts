import { config } from '@/config'
import { readOpenRouterKey } from '@/lib/agent/devices/box-openrouter'
import { createSealer } from '@/lib/byos/secrets/shared'
import { db } from '@/lib/db'
import { AppError } from '@/lib/errors'

import type { OpenRouterKeyUsage } from '@/lib/agent/devices/box-openrouter'
import type { EncryptedSecret, Sealer } from '@/lib/byos/secrets/shared'
import type { Collection } from 'mongodb'

const KEYS_URL = 'https://openrouter.ai/api/v1/keys'
const REQUEST_TIMEOUT_MS = 10_000
const BALANCE_CACHE_MS = 60_000
const MIN_GRANT_USD = 0.01
const MAX_GRANT_USD = 100_000

export type TeamModelCreditRecord = {
  teamId: string
  openRouterKeyHash: string
  encryptedKey: EncryptedSecret
  grantedUsd: number
  createdAt: Date
  updatedAt: Date
}

export type TeamCreditBalance = {
  enabled: boolean
  grantedUsd: number
  usedUsd: number
  remainingUsd: number
}

export const teamModelCredits = (): Collection<TeamModelCreditRecord> =>
  db().collection<TeamModelCreditRecord>('team_model_credits')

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

export type TeamCreditsStore = {
  findOne(filter: { teamId: string }): Promise<TeamModelCreditRecord | null>
  insertOne(doc: TeamModelCreditRecord): Promise<unknown>
  updateOne(
    filter: { teamId: string },
    update: { $set: Partial<TeamModelCreditRecord> },
  ): Promise<unknown>
}

export type TeamCreditsDeps = {
  fetchFn?: typeof fetch
  sealer?: Sealer
  collection?: () => TeamCreditsStore
  readKeyUsage?: (hash: string) => Promise<OpenRouterKeyUsage | undefined>
  managementKey?: () => string | undefined
  now?: () => number
}

const defaultDeps = {
  fetchFn: fetch,
  sealer: defaultSealer,
  collection: teamModelCredits as () => TeamCreditsStore,
  readKeyUsage: readOpenRouterKey,
  managementKey: () => config.box.openRouterManagementKey,
  now: Date.now,
}

export function modelRouterEnabled(deps: Pick<TeamCreditsDeps, 'managementKey'> = {}): boolean {
  return Boolean((deps.managementKey ?? defaultDeps.managementKey)())
}

function roundUsd(amount: number): number {
  return Math.round(amount * 10_000) / 10_000
}

function requireManagementKey(managementKeyFn: () => string | undefined): string {
  const key = managementKeyFn()

  if (!key) {
    throw new AppError(503, 'model_router_unavailable', 'Cerin Models is not enabled here.')
  }

  return key
}

async function createProvisionedKey(
  managementKey: string,
  teamId: string,
  limitUsd: number,
  fetchFn: typeof fetch,
): Promise<{ key: string; hash: string }> {
  const response = await fetchFn(KEYS_URL, {
    method: 'POST',
    headers: { authorization: `Bearer ${managementKey}`, 'content-type': 'application/json' },
    body: JSON.stringify({ name: `Cerin team ${teamId}`, limit: limitUsd }),
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  })

  if (!response.ok) {
    throw new AppError(502, 'model_router_unavailable', 'Could not provision Cerin Credits.')
  }
  const { key, data } = (await response.json()) as { key?: unknown; data?: { hash?: unknown } }

  if (typeof key !== 'string' || !key || typeof data?.hash !== 'string' || !data.hash) {
    throw new AppError(502, 'model_router_unavailable', 'Could not provision Cerin Credits.')
  }

  return { key, hash: data.hash }
}

async function updateProvisionedKeyLimit(
  managementKey: string,
  hash: string,
  limitUsd: number,
  fetchFn: typeof fetch,
): Promise<void> {
  const response = await fetchFn(`${KEYS_URL}/${encodeURIComponent(hash)}`, {
    method: 'PATCH',
    headers: { authorization: `Bearer ${managementKey}`, 'content-type': 'application/json' },
    body: JSON.stringify({ limit: limitUsd }),
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  })

  if (!response.ok) {
    throw new AppError(502, 'model_router_unavailable', 'Could not update Cerin Credits balance.')
  }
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
  const deps = { ...defaultDeps, ...overrides }
  const managementKey = requireManagementKey(deps.managementKey)
  const store = deps.collection()
  const existing = await store.findOne({ teamId })
  const now = new Date(deps.now())

  if (!existing) {
    const grantedUsd = roundUsd(addUsd)
    const provisioned = await createProvisionedKey(managementKey, teamId, grantedUsd, deps.fetchFn)
    const encryptedKey = deps.sealer.seal(provisioned.key)

    await store.insertOne({
      teamId,
      openRouterKeyHash: provisioned.hash,
      encryptedKey,
      grantedUsd,
      createdAt: now,
      updatedAt: now,
    })
    balanceCache.delete(teamId)

    return { enabled: true, grantedUsd, usedUsd: 0, remainingUsd: grantedUsd }
  }

  const nextGrantedUsd = roundUsd(existing.grantedUsd + addUsd)

  await updateProvisionedKeyLimit(
    managementKey,
    existing.openRouterKeyHash,
    nextGrantedUsd,
    deps.fetchFn,
  )
  await store.updateOne({ teamId }, { $set: { grantedUsd: nextGrantedUsd, updatedAt: now } })
  balanceCache.delete(teamId)

  return readTeamCreditBalance(teamId, overrides)
}

export async function readTeamCreditBalance(
  teamId: string,
  overrides: TeamCreditsDeps = {},
): Promise<TeamCreditBalance> {
  const deps = { ...defaultDeps, ...overrides }

  if (!modelRouterEnabled(deps)) {
    return { enabled: false, grantedUsd: 0, usedUsd: 0, remainingUsd: 0 }
  }
  const cached = balanceCache.get(teamId)

  if (cached && cached.expires > deps.now()) return cached.balance
  const record = await deps.collection().findOne({ teamId })

  if (!record) {
    return { enabled: true, grantedUsd: 0, usedUsd: 0, remainingUsd: 0 }
  }
  const live = await deps.readKeyUsage(record.openRouterKeyHash).catch(() => null)
  const balance: TeamCreditBalance = live
    ? {
        enabled: true,
        grantedUsd: roundUsd(live.limit),
        usedUsd: roundUsd(live.usage),
        remainingUsd: roundUsd(live.remaining),
      }
    : {
        enabled: true,
        grantedUsd: roundUsd(record.grantedUsd),
        usedUsd: 0,
        remainingUsd: roundUsd(record.grantedUsd),
      }

  balanceCache.set(teamId, { expires: deps.now() + BALANCE_CACHE_MS, balance })

  return balance
}

/** Resolves the decrypted upstream key server-side; never returned to clients. */
export async function resolveTeamUpstreamKey(
  teamId: string,
  overrides: TeamCreditsDeps = {},
): Promise<string> {
  const deps = { ...defaultDeps, ...overrides }

  requireManagementKey(deps.managementKey)
  const record = await deps.collection().findOne({ teamId })

  if (!record || record.grantedUsd <= 0) {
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
