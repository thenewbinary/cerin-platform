import { AppError } from '@/lib/errors'

import type { EncryptedSecret } from '@/lib/byos/secrets/shared'

const KEYS_URL = 'https://openrouter.ai/api/v1/keys'
const REQUEST_TIMEOUT_MS = 10_000

export type TeamModelCreditRecord = {
  teamId: string
  openRouterKeyHash: string
  encryptedKey: EncryptedSecret
  grantedUsd: number
  /**
   * Durable upstream provider spend ceiling (USD). Stored prospectively per grant so legacy
   * pre-ratio balances (where `upstreamLimitUsd` was unset and equaled `grantedUsd`) are never
   * retroactively reduced when `creditUpstreamRatio` changes.
   */
  upstreamLimitUsd?: number
  /** Pre-ratio 1:1 retail USD bucket consumed FIFO before prospective-ratio grants. */
  legacyUsd?: number
  /** Cumulative retail USD debited for non-LLM external API usage (Treg, Phonic, ScrapeCreators, OpenCommerce, Composio, STT). */
  externalUsedUsd?: number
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
      $inc?: { grantedUsd?: number; upstreamLimitUsd?: number; externalUsedUsd?: number }
      $addToSet?: { appliedGrantKeys?: string }
    },
  ): Promise<unknown>
}

export function roundUsd(amount: number): number {
  return Math.round(amount * 10_000) / 10_000
}

/** Converts retail Cerin Credits USD to the upstream provider spend ceiling. */
export function upstreamLimitForCredits(grantedUsd: number, upstreamRatio: number): number {
  const ratio =
    Number.isFinite(upstreamRatio) && upstreamRatio > 0 && upstreamRatio <= 1 ? upstreamRatio : 0.74

  return roundUsd(grantedUsd * ratio)
}

/**
 * Converts raw upstream USD usage back into retail Cerin Credits USD using exact FIFO buckets:
 * pre-ratio 1:1 `legacyUsd` is consumed first at 1:1, and any usage beyond `legacyUsd` is valued
 * at the prospective bucket's exact `newUpstream / newRetail` ratio.
 */
export function retailUsedFromUpstream(
  upstreamUsedUsd: number,
  record: Pick<TeamModelCreditRecord, 'grantedUsd' | 'upstreamLimitUsd' | 'legacyUsd'>,
  fallbackRatio: number,
): number {
  const grantedUsd = roundUsd(record.grantedUsd)
  const used = Math.max(0, upstreamUsedUsd)

  if (grantedUsd <= 0 || used <= 0) return 0
  // Pure legacy record (never topped up under a ratio): 1:1
  if (record.upstreamLimitUsd === undefined) return Math.min(grantedUsd, roundUsd(used))

  const legacyUsd = Math.max(0, roundUsd(record.legacyUsd ?? 0))
  const legacyUsed = Math.min(used, legacyUsd)
  const postLegacyUpstreamUsed = Math.max(0, used - legacyUsd)

  if (postLegacyUpstreamUsed <= 0) return Math.min(grantedUsd, roundUsd(legacyUsed))

  const postLegacyRetail = Math.max(0, roundUsd(grantedUsd - legacyUsd))
  const postLegacyUpstream = Math.max(0, roundUsd(record.upstreamLimitUsd - legacyUsd))
  const ratio =
    postLegacyRetail > 0 && postLegacyUpstream > 0
      ? Math.min(1, postLegacyUpstream / postLegacyRetail)
      : Number.isFinite(fallbackRatio) && fallbackRatio > 0 && fallbackRatio <= 1
        ? fallbackRatio
        : 0.74

  return Math.min(grantedUsd, roundUsd(legacyUsed + postLegacyUpstreamUsed / ratio))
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

/** Resolves the effective durable upstream limit for a ledger record (legacy records fall back to 1:1 `grantedUsd`). */
export function recordUpstreamLimitUsd(
  record: Pick<TeamModelCreditRecord, 'grantedUsd' | 'upstreamLimitUsd'>,
): number {
  return roundUsd(record.upstreamLimitUsd ?? record.grantedUsd)
}

/**
 * Derives the effective OpenRouter spend ceiling after subtracting external API retail debits,
 * without mutating `upstreamLimitUsd` (which preserves exact historical conversion ratios).
 */
export function effectiveOpenRouterCeilingUsd(
  record: Pick<
    TeamModelCreditRecord,
    'grantedUsd' | 'upstreamLimitUsd' | 'legacyUsd' | 'externalUsedUsd'
  >,
  fallbackRatio = 0.74,
): number {
  const baseLimit = recordUpstreamLimitUsd(record)
  const externalRetail = Math.max(0, roundUsd(record.externalUsedUsd ?? 0))

  if (externalRetail <= 0) return baseLimit
  const grantedUsd = Math.max(0, roundUsd(record.grantedUsd))
  const ratio =
    record.upstreamLimitUsd === undefined
      ? 1
      : grantedUsd > 0 && baseLimit > 0
        ? Math.min(1, baseLimit / grantedUsd)
        : Number.isFinite(fallbackRatio) && fallbackRatio > 0 && fallbackRatio <= 1
          ? fallbackRatio
          : 0.74

  return Math.max(0, roundUsd(baseLimit - roundUsd(externalRetail * ratio)))
}

/**
 * Synchronizes OpenRouter's spend ceiling to the team's derived effective ceiling (`upstreamLimitUsd`
 * minus external API usage equivalent), preserving stored `upstreamLimitUsd` for conversion math.
 * Reconciles both upward and downward if a concurrent writer changed the ledger while in flight.
 */
export async function syncOpenRouterCeiling(
  store: TeamCreditsStore,
  teamId: string,
  managementKey: string,
  fetchFn: typeof fetch,
  assertHeld?: () => Promise<void>,
  fallbackRatio = 0.74,
): Promise<void> {
  await assertHeld?.()
  const current = await store.findOne({ teamId })

  if (!current) {
    throw new AppError(502, 'model_router_unavailable', 'Could not reconcile Cerin Credits ledger.')
  }
  const targetUsd = effectiveOpenRouterCeilingUsd(current, fallbackRatio)

  await updateProvisionedKeyLimit(managementKey, current.openRouterKeyHash, targetUsd, fetchFn)
  const latest = await store.findOne({ teamId })
  const latestTarget = latest ? effectiveOpenRouterCeilingUsd(latest, fallbackRatio) : targetUsd

  if (latest && latestTarget !== targetUsd) {
    await updateProvisionedKeyLimit(managementKey, latest.openRouterKeyHash, latestTarget, fetchFn)
  }
  await assertHeld?.()
}
