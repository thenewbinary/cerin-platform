import { ObjectId } from 'mongodb'

import { withBillingLock } from '@/lib/billing/lock'
import {
  listAllCustomerSubscriptions,
  priceToCreditUsd,
  stripeObjectId,
  stripeRequest,
  verifyStripeSignature,
} from '@/lib/billing/stripe-client'
import {
  findTeamById,
  getBillingDeps,
  requireStripeConfig,
  subscriptionAddonVcpus,
  subscriptionBaseVcpus,
} from '@/lib/billing/stripe-deps'
import {
  computeMonthlyInvoiceCreditsUsd,
  isEligiblePaidSubscriptionInvoice,
} from '@/lib/billing/stripe-plans'
import { AppError } from '@/lib/errors'

import type { StripeBillingConfig } from '@/config/billing'
import type {
  StripeCheckoutSession,
  StripeInvoice,
  StripeInvoiceLineItem,
  StripeLineItem,
  StripeSubscription,
} from '@/lib/billing/stripe-client'
import type { BillingDeps } from '@/lib/billing/stripe-deps'
import type { CerinTeamDoc } from '@/lib/identity/shared'

const ENTITLED_SUB_STATUSES = new Set(['active', 'trialing', 'past_due'])
const SUB_LOCK_TTL_MS = 30_000

/**
 * Re-fetches live Stripe subscriptions for `customerId` under a per-team lease + monotonic
 * `billingSyncSeq` CAS so concurrent webhooks cannot let a stale fetch overwrite a newer
 * cancellation. When no entitled subscription remains, writes explicit `boxVcpuLimit: 0`.
 */
export async function reconcileTeamSubscription(
  teamId: string,
  customerId: string,
  overrides: BillingDeps = {},
): Promise<{ vcpus: number }> {
  const deps = getBillingDeps(overrides)
  const cfg = requireStripeConfig(deps)

  return withBillingLock(
    `sub:${teamId}`,
    SUB_LOCK_TTL_MS,
    async () => {
      const team = await findTeamById(teamId, deps)

      if (team.stripeCustomerId !== customerId) {
        throw new AppError(409, 'customer_mismatch', 'Stripe customer does not match team.')
      }

      const expectedSeq = team.billingSyncSeq ?? 0
      const subs = await listAllCustomerSubscriptions(cfg, customerId, { fetchFn: deps.fetchFn })

      let baseVcpus = 0
      let addonVcpus = 0

      for (const sub of subs) {
        if (stripeObjectId(sub.customer) !== customerId) continue
        if (!ENTITLED_SUB_STATUSES.has(sub.status)) continue
        const mappedBase = subscriptionBaseVcpus(cfg, sub)

        if (mappedBase !== null && mappedBase > baseVcpus) baseVcpus = mappedBase
        addonVcpus += subscriptionAddonVcpus(cfg, sub)
      }

      const vcpus = baseVcpus + addonVcpus

      const seqFilter =
        expectedSeq === 0
          ? { $or: [{ billingSyncSeq: 0 }, { billingSyncSeq: { $exists: false } }] }
          : { billingSyncSeq: expectedSeq }
      const updated = await deps.teamsCollection().updateOne(
        { _id: team._id, ...seqFilter },
        {
          $set: { boxVcpuLimit: vcpus, updatedAt: new Date(deps.now()) },
          $inc: { billingSyncSeq: 1 },
        },
      )

      if (updated.matchedCount === 0) {
        throw new AppError(
          503,
          'billing_stale_sync',
          'Concurrent subscription update detected; retry reconciliation.',
        )
      }

      return { vcpus }
    },
    { locks: deps.locksCollection, now: deps.now },
  )
}

async function resolveDurableTeamForCustomer(
  customerId: string,
  sessionId: string | undefined,
  deps: ReturnType<typeof getBillingDeps>,
): Promise<CerinTeamDoc | null> {
  const byCustomer = await deps.teamsCollection().findOne({ stripeCustomerId: customerId })

  if (byCustomer) return byCustomer
  if (!sessionId) return null

  const checkout = await deps.checkoutsCollection().findOne({ sessionId })

  if (!checkout || checkout.customerId !== customerId || !ObjectId.isValid(checkout.teamId)) {
    return null
  }
  const team = await deps.teamsCollection().findOne({ _id: new ObjectId(checkout.teamId) })

  return team?.stripeCustomerId === customerId ? team : null
}

async function fulfillCheckoutSession(
  cfg: StripeBillingConfig,
  session: StripeCheckoutSession,
  deps: ReturnType<typeof getBillingDeps>,
  overrides: BillingDeps,
): Promise<void> {
  const customerId = stripeObjectId(session.customer)

  if (!customerId) return

  await deps
    .checkoutsCollection()
    .updateOne(
      { sessionId: session.id },
      { $set: { status: 'completed', updatedAt: new Date(deps.now()) } },
    )

  const team = await resolveDurableTeamForCustomer(customerId, session.id, deps)

  if (!team) return
  const teamId = team._id.toHexString()

  if (session.mode === 'subscription') {
    await reconcileTeamSubscription(teamId, customerId, overrides)

    return
  }

  if (session.mode === 'payment') {
    if (session.payment_status !== 'paid') return
    const itemsRes = await stripeRequest<{ data: StripeLineItem[] }>(
      cfg,
      'GET',
      `/v1/checkout/sessions/${encodeURIComponent(session.id)}/line_items?limit=10`,
      { fetchFn: deps.fetchFn },
    )
    const items = itemsRes.data ?? []

    if (items.length !== 1) {
      throw new AppError(400, 'invalid_line_items', 'Expected a single credit pack line item.')
    }
    const item = items[0]!
    const qty = item.quantity ?? 0
    const usd = priceToCreditUsd(cfg, item.price?.id)

    if (qty !== 1 || usd === null) {
      throw new AppError(400, 'invalid_credit_pack', 'Unrecognized credit pack line item.')
    }
    await deps.reconcileCredits(teamId, usd, `stripe:${session.id}`)
  }
}

async function fulfillPaidInvoice(
  cfg: StripeBillingConfig,
  invoice: StripeInvoice,
  deps: ReturnType<typeof getBillingDeps>,
): Promise<void> {
  if (!isEligiblePaidSubscriptionInvoice(invoice, stripeObjectId)) return
  const customerId = stripeObjectId(invoice.customer)
  const team = customerId ? await resolveDurableTeamForCustomer(customerId, undefined, deps) : null

  if (!team) return
  const lines = await stripeRequest<{ data?: StripeInvoiceLineItem[] }>(
    cfg,
    'GET',
    `/v1/invoices/${encodeURIComponent(invoice.id)}/lines?limit=100`,
    { fetchFn: deps.fetchFn },
  )
  const usd = computeMonthlyInvoiceCreditsUsd(cfg, lines.data ?? [])

  if (usd > 0)
    await deps.reconcileCredits(team._id.toHexString(), usd, `stripe:invoice:${invoice.id}`)
}

export async function processStripeWebhookEvent(
  rawBody: string,
  signatureHeader: string | undefined,
  overrides: BillingDeps = {},
): Promise<{ received: true; duplicate?: boolean }> {
  const deps = getBillingDeps(overrides)
  const cfg = requireStripeConfig(deps)

  if (!cfg.webhookSecret) {
    throw new AppError(503, 'webhook_not_configured', 'Stripe webhook secret is not configured.')
  }

  if (
    !verifyStripeSignature(
      rawBody,
      signatureHeader,
      cfg.webhookSecret,
      Math.floor(deps.now() / 1000),
    )
  ) {
    throw new AppError(400, 'invalid_signature', 'Invalid Stripe webhook signature.')
  }

  let event: {
    id?: unknown
    type?: unknown
    livemode?: unknown
    data?: { object?: Record<string, unknown> }
  }

  try {
    event = JSON.parse(rawBody) as typeof event
  } catch {
    throw new AppError(400, 'invalid_payload', 'Invalid Stripe webhook JSON payload.')
  }

  if (typeof event.id !== 'string' || !event.id || typeof event.type !== 'string') {
    throw new AppError(400, 'invalid_payload', 'Malformed Stripe webhook event.')
  }
  if (typeof event.livemode !== 'boolean' || event.livemode !== cfg.livemode) {
    throw new AppError(400, 'livemode_mismatch', 'Stripe event livemode does not match key mode.')
  }

  const events = deps.webhookEventsCollection()
  const alreadyDone = await events.findOne({ _id: event.id })

  if (alreadyDone?.status === 'completed') return { received: true, duplicate: true }

  const obj = event.data?.object ?? {}

  switch (event.type) {
    case 'checkout.session.completed':
    case 'checkout.session.async_payment_succeeded':
      await fulfillCheckoutSession(cfg, obj as unknown as StripeCheckoutSession, deps, overrides)
      break
    case 'checkout.session.expired':
    case 'checkout.session.async_payment_failed': {
      const sessionId = typeof obj.id === 'string' ? obj.id : undefined

      if (sessionId) {
        await deps
          .checkoutsCollection()
          .updateOne(
            { sessionId },
            { $set: { status: 'expired', updatedAt: new Date(deps.now()) } },
          )
      }
      break
    }
    case 'invoice.paid': {
      await fulfillPaidInvoice(cfg, obj as unknown as StripeInvoice, deps)
      break
    }
    case 'customer.subscription.created':
    case 'customer.subscription.updated':
    case 'customer.subscription.deleted': {
      const sub = obj as unknown as StripeSubscription
      const customerId = stripeObjectId(sub.customer)

      if (customerId) {
        const team = await resolveDurableTeamForCustomer(customerId, undefined, deps)

        if (team) await reconcileTeamSubscription(team._id.toHexString(), customerId, overrides)
      }
      break
    }
    default:
      break
  }

  // Record completion ONLY after durable fulfillment succeeds so transient failures trigger retry.
  await events.updateOne(
    { _id: event.id },
    { $set: { type: event.type, status: 'completed', processedAt: new Date(deps.now()) } },
    { upsert: true },
  )

  return { received: true }
}
