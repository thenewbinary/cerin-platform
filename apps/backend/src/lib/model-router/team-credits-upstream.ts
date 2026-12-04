import { AppError } from '@/lib/errors'

import type { EncryptedSecret } from '@/lib/byos/secrets/shared'

const KEYS_URL = 'https://openrouter.ai/api/v1/keys'
const REQUEST_TIMEOUT_MS = 10_000

export type TeamModelCreditRecord = {
  teamId: string
  openRouterKeyHash: string
  encryptedKey: EncryptedSecret
  grantedUsd: number
  /** Grant idempotency keys already folded into `grantedUsd` (prevents double-credit on retry). */
  appliedGrantKeys?: string[]
  createdAt: Date
  updatedAt: Date
}

export type TeamCreditsStore = {
  findOne(filter: { teamId: string }): Promise<TeamModelCreditRecord | null>
  insertOne(doc: TeamModelCreditRecord): Promise<unknown>
  updateOne(
    filter: { teamId: string; appliedGrantKeys?: { $ne: string } },
    update: {
      $set?: Partial<TeamModelCreditRecord>
      $inc?: { grantedUsd?: number }
      $addToSet?: { appliedGrantKeys?: string }
    },
  ): Promise<unknown>
}

export function roundUsd(amount: number): number {
  return Math.round(amount * 10_000) / 10_000
}

export function requireManagementKey(managementKeyFn: () => string | undefined): string {
  const key = managementKeyFn()

  if (!key) {
    throw new AppError(503, 'model_router_unavailable', 'Cerin Models is not enabled here.')
  }

  return key
}

export async function createProvisionedKey(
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

export async function updateProvisionedKeyLimit(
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
 * Synchronizes OpenRouter's spend ceiling to the team's durable `grantedUsd`. Verifies the
 * caller holds the lock before pushing, then unconditionally re-reads durable `grantedUsd` after
 * the PATCH and repairs upward if a concurrent writer raised the ledger while the request was in
 * flight (preventing a stalled holder from ever leaving OpenRouter below the durable total).
 */
export async function syncOpenRouterCeiling(
  store: TeamCreditsStore,
  teamId: string,
  managementKey: string,
  fetchFn: typeof fetch,
  assertHeld?: () => Promise<void>,
): Promise<void> {
  await assertHeld?.()
  const current = await store.findOne({ teamId })

  if (!current) {
    throw new AppError(502, 'model_router_unavailable', 'Could not reconcile Cerin Credits ledger.')
  }
  const targetUsd = roundUsd(current.grantedUsd)

  await updateProvisionedKeyLimit(managementKey, current.openRouterKeyHash, targetUsd, fetchFn)
  const latest = await store.findOne({ teamId })

  if (latest && roundUsd(latest.grantedUsd) > targetUsd) {
    await updateProvisionedKeyLimit(
      managementKey,
      latest.openRouterKeyHash,
      roundUsd(latest.grantedUsd),
      fetchFn,
    )
  }
  await assertHeld?.()
}
