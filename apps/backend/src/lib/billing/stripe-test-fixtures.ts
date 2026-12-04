import { createHmac } from 'node:crypto'

import { ObjectId } from 'mongodb'

import type { StripeBillingConfig } from '@/config/billing'
import type { BillingLockRecord, BillingLockStore } from '@/lib/billing/lock'
import type { BillingCheckoutRecord, StripeWebhookEventRecord } from '@/lib/billing/stripe-client'
import type { BillingDeps } from '@/lib/billing/stripe-deps'
import type { CerinTeamDoc } from '@/lib/identity/shared'

export type FetchInput = string | URL | Request

export function fetchUrl(input: FetchInput): string {
  if (typeof input === 'string') return input
  if (input instanceof URL) return input.href

  return input.url
}

export const TEST_STRIPE_CFG: StripeBillingConfig = {
  secretKey: 'sk_test_cerin_123',
  webhookSecret: 'whsec_test_cerin_456',
  boxPlans: {
    cerin_box_2vcpu_monthly: { priceId: 'price_box_2', vcpus: 2, monthlyCreditsUsd: 10 },
    cerin_box_4vcpu_monthly: { priceId: 'price_box_4', vcpus: 4, monthlyCreditsUsd: 30 },
    cerin_box_8vcpu_monthly: { priceId: 'price_box_8', vcpus: 8, monthlyCreditsUsd: 85 },
  },
  boxAddons: {
    cerin_box_addon_2vcpu_monthly: { priceId: 'price_box_addon_2', vcpus: 2 },
  },
  standaloneBoxPlans: {
    cerin_box_standalone_2vcpu_monthly: { priceId: 'price_box_standalone_2', vcpus: 2 },
  },
  legacyBoxPlans: {
    cerin_box_12vcpu_monthly: { priceId: 'price_box_12', vcpus: 12 },
    cerin_box_24vcpu_monthly: { priceId: 'price_box_24', vcpus: 24 },
  },
  creditPacks: {
    cerin_credits_25: { priceId: 'price_cred_25', usd: 25 },
    cerin_credits_100: { priceId: 'price_cred_100', usd: 100 },
  },
  apiUrl: 'https://stripe.test',
  livemode: false,
}

export function signStripeEvent(rawBody: string, secret: string, ts: number): string {
  const sig = createHmac('sha256', secret)
    .update(`${String(ts)}.${rawBody}`)
    .digest('hex')

  return `t=${String(ts)},v1=${sig}`
}

type CheckoutFilter = {
  _id?: string
  sessionId?: string
  teamId?: string
  mode?: string
  status?: { $in: string[] }
  expiresAt?: { $gt?: Date; $lte?: Date }
}

function matchesCheckout(doc: BillingCheckoutRecord, filter: CheckoutFilter): boolean {
  if (filter._id && doc._id !== filter._id) return false
  if (filter.sessionId && doc.sessionId !== filter.sessionId) return false
  if (filter.teamId && doc.teamId !== filter.teamId) return false
  if (filter.mode && doc.mode !== filter.mode) return false
  if (filter.status && !filter.status.$in.includes(doc.status)) return false
  if (filter.expiresAt?.$gt && doc.expiresAt <= filter.expiresAt.$gt) return false
  if (filter.expiresAt?.$lte && doc.expiresAt > filter.expiresAt.$lte) return false

  return true
}

export function makeMemoryLockStore(): () => BillingLockStore {
  const locks = new Map<string, BillingLockRecord>()

  return () =>
    ({
      findOne: (filter: { _id: string }) => Promise.resolve(locks.get(filter._id) ?? null),
      updateOne: (
        filter: { _id: string; until: { $lte: Date } },
        update: { $set: { owner: string; until: Date } },
      ) => {
        const existing = locks.get(filter._id)

        if (existing && existing.until <= filter.until.$lte) {
          locks.set(filter._id, { _id: filter._id, ...update.$set })

          return Promise.resolve({ matchedCount: 1 })
        }

        return Promise.resolve({ matchedCount: 0 })
      },
      insertOne: (doc: BillingLockRecord) => {
        if (locks.has(doc._id)) {
          return Promise.reject(Object.assign(new Error('dup'), { code: 11_000 }))
        }
        locks.set(doc._id, { ...doc })

        return Promise.resolve({ acknowledged: true })
      },
      deleteOne: (filter: { _id: string; owner: string }) => {
        const existing = locks.get(filter._id)

        if (existing?.owner === filter.owner) locks.delete(filter._id)

        return Promise.resolve({ deletedCount: 1 })
      },
    }) as unknown as BillingLockStore
}

export function makeMemoryBillingEnv() {
  const teamOid = new ObjectId()
  const teamId = teamOid.toHexString()
  const teamsMap = new Map<string, CerinTeamDoc>([
    [
      teamId,
      {
        _id: teamOid,
        name: 'Acme Client',
        avatarUrl: '',
        ownerID: new ObjectId(),
        contactEmails: [],
        members: [],
        createdAt: new Date(0),
        updatedAt: new Date(0),
      },
    ],
  ])
  const checkouts = new Map<string, BillingCheckoutRecord>()
  const events = new Map<string, StripeWebhookEventRecord>()

  const teamsCollection = () => ({
    findOne: (filter: { _id?: ObjectId; stripeCustomerId?: string }) => {
      for (const doc of teamsMap.values()) {
        if (filter._id && doc._id.equals(filter._id)) return Promise.resolve(doc)
        if (filter.stripeCustomerId && doc.stripeCustomerId === filter.stripeCustomerId) {
          return Promise.resolve(doc)
        }
      }

      return Promise.resolve(null)
    },
    updateOne: (
      filter: {
        _id?: ObjectId
        stripeCustomerId?: { $exists: boolean }
        billingSyncSeq?: number
        $or?: ({ billingSyncSeq?: number } | { billingSyncSeq?: { $exists: boolean } })[]
      },
      update: { $set?: Partial<CerinTeamDoc>; $inc?: { billingSyncSeq?: number } },
    ) => {
      for (const doc of teamsMap.values()) {
        if (filter._id && !doc._id.equals(filter._id)) continue
        if (filter.stripeCustomerId && !filter.stripeCustomerId.$exists && doc.stripeCustomerId) {
          return Promise.resolve({ matchedCount: 0 })
        }
        if (filter.billingSyncSeq !== undefined && doc.billingSyncSeq !== filter.billingSyncSeq) {
          return Promise.resolve({ matchedCount: 0 })
        }
        if (filter.$or) {
          const ok = filter.$or.some(
            (branch) =>
              ('billingSyncSeq' in branch &&
                typeof branch.billingSyncSeq === 'number' &&
                doc.billingSyncSeq === branch.billingSyncSeq) ||
              ('billingSyncSeq' in branch &&
                typeof branch.billingSyncSeq === 'object' &&
                !branch.billingSyncSeq.$exists &&
                doc.billingSyncSeq === undefined),
          )

          if (!ok) return Promise.resolve({ matchedCount: 0 })
        }
        Object.assign(doc, update.$set ?? {})
        if (update.$inc?.billingSyncSeq) {
          doc.billingSyncSeq = (doc.billingSyncSeq ?? 0) + update.$inc.billingSyncSeq
        }

        return Promise.resolve({ matchedCount: 1 })
      }

      return Promise.resolve({ matchedCount: 0 })
    },
  })

  const checkoutsCollection = () => ({
    findOne: (filter: CheckoutFilter) => {
      for (const doc of checkouts.values()) {
        if (matchesCheckout(doc, filter)) return Promise.resolve(doc)
      }

      return Promise.resolve(null)
    },
    insertOne: (doc: BillingCheckoutRecord) => {
      checkouts.set(doc._id, { ...doc })

      return Promise.resolve({ acknowledged: true })
    },
    updateOne: (filter: CheckoutFilter, update: { $set?: Partial<BillingCheckoutRecord> }) => {
      for (const doc of checkouts.values()) {
        if (!matchesCheckout(doc, filter)) continue
        Object.assign(doc, update.$set ?? {})

        return Promise.resolve({ matchedCount: 1 })
      }

      return Promise.resolve({ matchedCount: 0 })
    },
    deleteOne: (filter: { _id?: string }) => {
      if (filter._id) checkouts.delete(filter._id)

      return Promise.resolve({ deletedCount: 1 })
    },
  })

  const webhookEventsCollection = () => ({
    findOne: (filter: { _id: string }) => Promise.resolve(events.get(filter._id) ?? null),
    updateOne: (
      filter: { _id: string },
      update: { $set: Omit<StripeWebhookEventRecord, '_id'> },
    ) => {
      events.set(filter._id, { _id: filter._id, ...update.$set })

      return Promise.resolve({ matchedCount: 1 })
    },
  })

  const locksCollection = makeMemoryLockStore()

  return {
    teamId,
    team: () => teamsMap.get(teamId)!,
    baseDeps: (): BillingDeps => ({
      stripeConfig: () => TEST_STRIPE_CFG,
      returnUrl: () => 'https://platform.cerin.ai/billing/return',
      teamsCollection: teamsCollection as unknown as BillingDeps['teamsCollection'],
      checkoutsCollection: checkoutsCollection as unknown as BillingDeps['checkoutsCollection'],
      webhookEventsCollection:
        webhookEventsCollection as unknown as BillingDeps['webhookEventsCollection'],
      locksCollection,
      now: () => 1_700_000_000_000,
    }),
  }
}
