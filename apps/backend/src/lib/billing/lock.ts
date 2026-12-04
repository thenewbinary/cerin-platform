import { randomUUID } from 'node:crypto'

import { db } from '@/lib/db'
import { AppError } from '@/lib/errors'

import type { Collection } from 'mongodb'

const DEFAULT_WAIT_MS = 10_000
const POLL_MS = 50

export type BillingLockRecord = {
  _id: string
  owner: string
  until: Date
}

export type BillingLockStore = Pick<
  Collection<BillingLockRecord>,
  'findOne' | 'insertOne' | 'updateOne' | 'deleteOne'
>

export type BillingLockHandle = {
  /** Verifies this caller still owns the lease before issuing non-idempotent external writes. */
  assertHeld: () => Promise<void>
}

export const billingLocks = (): Collection<BillingLockRecord> =>
  db().collection<BillingLockRecord>('billing_locks')

function isDupKey(err: unknown): boolean {
  return typeof err === 'object' && err !== null && (err as { code?: unknown }).code === 11_000
}

/**
 * Acquires a short-lived MongoDB lease under `key` to serialize cross-replica billing writes
 * (credit ceiling updates and subscription reconciliations), releasing it in `finally`.
 */
export async function withBillingLock<T>(
  key: string,
  ttlMs: number,
  fn: (lock: BillingLockHandle) => Promise<T>,
  deps: {
    locks?: () => BillingLockStore
    now?: () => number
    waitMs?: number
  } = {},
): Promise<T> {
  const store = (deps.locks ?? billingLocks)()
  const nowFn = deps.now ?? Date.now
  const deadline = nowFn() + (deps.waitMs ?? DEFAULT_WAIT_MS)
  const owner = randomUUID()

  for (;;) {
    const now = new Date(nowFn())
    const until = new Date(nowFn() + ttlMs)

    const reclaimed = await store.updateOne(
      { _id: key, until: { $lte: now } },
      { $set: { owner, until } },
    )

    if (reclaimed.matchedCount === 1) break

    try {
      await store.insertOne({ _id: key, owner, until })
      break
    } catch (err) {
      if (!isDupKey(err)) throw err
    }

    if (nowFn() >= deadline) {
      throw new AppError(503, 'billing_busy', 'Billing update already in progress; retry shortly.')
    }
    await new Promise((resolve) => setTimeout(resolve, POLL_MS))
  }

  const handle: BillingLockHandle = {
    assertHeld: async () => {
      const current = await store.findOne({ _id: key })
      const now = new Date(nowFn())

      if (!current || current.owner !== owner || current.until <= now) {
        throw new AppError(503, 'billing_lock_lost', 'Billing lock expired before external sync.')
      }
    },
  }

  try {
    return await fn(handle)
  } finally {
    await store.deleteOne({ _id: key, owner }).catch(() => {})
  }
}
