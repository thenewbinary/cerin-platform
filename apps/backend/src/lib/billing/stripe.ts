import { randomUUID } from 'node:crypto'

import {
  listAllCustomerSubscriptions,
  resolveCheckoutPlan,
  stripeRequest,
} from '@/lib/billing/stripe-client'
import {
  findTeamById,
  getBillingDeps,
  requireStripeConfig,
  subscriptionBaseVcpus,
  summarizePlanSubscriptions,
  toIsoFromUnix,
} from '@/lib/billing/stripe-deps'
import { AppError } from '@/lib/errors'

import type {
  BillingSummary,
  StripeCheckoutSession,
  StripeInvoice,
} from '@/lib/billing/stripe-client'
import type { BillingDeps } from '@/lib/billing/stripe-deps'

const CHECKOUT_TTL_MS = 30 * 60_000
// Stripe retains Idempotency-Keys for 24 hours; keep uncertain rows recoverable for that full window.
const UNCERTAIN_RECOVERY_TTL_MS = 24 * 60 * 60_000
// Stripe client timeout is 15s; a `creating` row untouched past 20s indicates a crashed/aborted writer.
const STALE_CREATING_MS = 20_000
const BLOCKING_SUB_STATUSES = new Set(['active', 'trialing', 'past_due', 'incomplete'])
const SUB_PRIORITY = ['active', 'trialing', 'past_due', 'unpaid', 'incomplete']

/** Durably binds a Stripe customer ID to `teamId` via CAS so concurrent checkouts never collide. */
export async function ensureTeamStripeCustomer(
  teamId: string,
  email: string | undefined,
  overrides: BillingDeps = {},
): Promise<string> {
  const deps = getBillingDeps(overrides)
  const cfg = requireStripeConfig(deps)
  const team = await findTeamById(teamId, deps)

  if (team.stripeCustomerId) return team.stripeCustomerId

  const created = await stripeRequest<{ id: string }>(cfg, 'POST', '/v1/customers', {
    params: {
      name: team.name,
      'metadata[cerin_team_id]': teamId,
      ...(email ? { email } : {}),
    },
    idempotencyKey: `cerin-customer-${teamId}`,
    fetchFn: deps.fetchFn,
  })

  const res = await deps
    .teamsCollection()
    .updateOne(
      { _id: team._id, stripeCustomerId: { $exists: false } },
      { $set: { stripeCustomerId: created.id, updatedAt: new Date(deps.now()) } },
    )

  return res.matchedCount === 1
    ? created.id
    : ((await findTeamById(teamId, deps)).stripeCustomerId ?? created.id)
}

export async function getTeamBillingSummary(
  teamId: string,
  overrides: BillingDeps = {},
): Promise<BillingSummary> {
  const deps = getBillingDeps(overrides)
  const cfg = requireStripeConfig(deps)
  const team = await findTeamById(teamId, deps)

  if (!team.stripeCustomerId) return { plan: null, invoices: [] }

  const cid = encodeURIComponent(team.stripeCustomerId)
  const [subs, invRes] = await Promise.all([
    listAllCustomerSubscriptions(cfg, team.stripeCustomerId, {
      expandDefaultPaymentMethod: true,
      fetchFn: deps.fetchFn,
    }),
    stripeRequest<{ data: StripeInvoice[] }>(cfg, 'GET', `/v1/invoices?customer=${cid}&limit=12`, {
      fetchFn: deps.fetchFn,
    }),
  ])

  return {
    plan: summarizePlanSubscriptions(cfg, subs, SUB_PRIORITY),
    invoices: (invRes.data ?? []).map((inv) => ({
      number: inv.number ?? null,
      total: typeof inv.total === 'number' ? inv.total : 0,
      currency: inv.currency ?? 'usd',
      status: inv.status ?? null,
      created: toIsoFromUnix(inv.created),
      url: inv.hosted_invoice_url ?? inv.invoice_pdf ?? null,
    })),
  }
}

export async function createTeamCheckout(
  teamId: string,
  plan: string,
  email: string | undefined,
  overrides: BillingDeps = {},
): Promise<{ url: string }> {
  const deps = getBillingDeps(overrides)
  const cfg = requireStripeConfig(deps)
  const resolved = resolveCheckoutPlan(cfg, plan)

  if (!resolved) throw new AppError(400, 'invalid_plan', `Unknown billing plan: ${plan}`)

  const customerId = await ensureTeamStripeCustomer(teamId, email, overrides)

  if (resolved.mode === 'subscription') {
    const subs = await listAllCustomerSubscriptions(cfg, customerId, { fetchFn: deps.fetchFn })
    const hasBasePlan = subs.some(
      (sub) => BLOCKING_SUB_STATUSES.has(sub.status) && subscriptionBaseVcpus(cfg, sub) !== null,
    )

    if (!resolved.addon && hasBasePlan) {
      throw new AppError(409, 'already_subscribed', 'Team already has an active subscription.')
    }
    if (resolved.requiresBasePlan && !hasBasePlan) {
      throw new AppError(
        400,
        'plan_required',
        'Discounted add-on boxes require an active Starter, Pro, or Scale plan.',
      )
    }
  }

  const nowMs = deps.now()
  const nowDate = new Date(nowMs)
  const checkouts = deps.checkoutsCollection()
  const activeFilter = {
    teamId,
    mode: resolved.mode,
    status: { $in: ['creating' as const, 'open' as const, 'uncertain' as const] },
  }
  const active = await checkouts.findOne({ ...activeFilter, expiresAt: { $gt: nowDate } })
  let checkoutId: string
  let fallbackExpires = new Date(nowMs + CHECKOUT_TTL_MS)

  if (active) {
    if (active.status === 'open' && active.plan === plan && active.url) return { url: active.url }
    const staleCreating =
      active.status === 'creating' && nowMs - active.updatedAt.getTime() >= STALE_CREATING_MS

    if ((active.status === 'uncertain' || staleCreating) && active.plan === plan) {
      // Reuse the original checkoutId and Idempotency-Key so Stripe returns the already-created session.
      checkoutId = active._id
      fallbackExpires = new Date(Math.max(active.expiresAt.getTime(), nowMs + CHECKOUT_TTL_MS))
      await checkouts.updateOne(
        { _id: checkoutId },
        { $set: { status: 'creating', updatedAt: nowDate } },
      )
    } else {
      throw new AppError(
        409,
        'checkout_in_progress',
        'A checkout for this team is already in progress.',
      )
    }
  } else {
    checkoutId = randomUUID()
    await checkouts.updateOne(
      { ...activeFilter, expiresAt: { $lte: nowDate } },
      { $set: { status: 'expired', updatedAt: nowDate } },
    )
    try {
      await checkouts.insertOne({
        _id: checkoutId,
        teamId,
        customerId,
        mode: resolved.mode,
        plan,
        priceId: resolved.priceId,
        status: 'creating',
        createdAt: nowDate,
        updatedAt: nowDate,
        expiresAt: fallbackExpires,
      })
    } catch (err) {
      if (typeof err === 'object' && err !== null && (err as { code?: unknown }).code === 11_000) {
        const winner = await checkouts.findOne({ ...activeFilter, expiresAt: { $gt: nowDate } })

        if (winner?.status === 'open' && winner.plan === plan && winner.url) {
          return { url: winner.url }
        }
        throw new AppError(
          409,
          'checkout_in_progress',
          'A checkout for this team is already in progress.',
        )
      }
      throw err
    }
  }

  const returnUrl = deps.returnUrl()

  try {
    const session = await stripeRequest<StripeCheckoutSession>(
      cfg,
      'POST',
      '/v1/checkout/sessions',
      {
        params: {
          customer: customerId,
          mode: resolved.mode,
          'line_items[0][price]': resolved.priceId,
          'line_items[0][quantity]': '1',
          success_url: `${returnUrl}?status=success&session_id={CHECKOUT_SESSION_ID}`,
          cancel_url: `${returnUrl}?status=cancel`,
          client_reference_id: teamId,
          'metadata[cerin_team_id]': teamId,
          'metadata[cerin_plan]': plan,
          'metadata[cerin_checkout_id]': checkoutId,
          ...(resolved.mode === 'subscription'
            ? {
                'subscription_data[metadata][cerin_team_id]': teamId,
                ...(resolved.addon
                  ? {
                      'line_items[0][adjustable_quantity][enabled]': 'true',
                      'line_items[0][adjustable_quantity][minimum]': '1',
                      'line_items[0][adjustable_quantity][maximum]': '20',
                    }
                  : {}),
              }
            : {}),
        },
        idempotencyKey: `cerin-checkout-${checkoutId}`,
        fetchFn: deps.fetchFn,
      },
    )

    if (!session.url) {
      throw new AppError(502, 'billing_provider_error', 'Stripe did not return a checkout URL.')
    }

    const expiresAt =
      typeof session.expires_at === 'number' && session.expires_at > 0
        ? new Date(session.expires_at * 1000)
        : fallbackExpires

    await checkouts.updateOne(
      { _id: checkoutId },
      {
        $set: {
          status: 'open',
          sessionId: session.id,
          url: session.url,
          expiresAt,
          updatedAt: new Date(deps.now()),
        },
      },
    )

    return { url: session.url }
  } catch (err) {
    // Only release the slot on deterministic 4xx rejections where Stripe created no session.
    // Keep uncertain network/5xx/DB failures so retries reuse the same Idempotency-Key.
    if (err instanceof AppError && err.status === 400) {
      await checkouts.deleteOne({ _id: checkoutId }).catch(() => {})
    } else {
      const recoveryExpires = new Date(deps.now() + UNCERTAIN_RECOVERY_TTL_MS)

      await checkouts
        .updateOne(
          { _id: checkoutId },
          {
            $set: {
              status: 'uncertain',
              expiresAt: recoveryExpires,
              updatedAt: new Date(deps.now()),
            },
          },
        )
        .catch(() => {})
    }
    throw err
  }
}

export { createTeamPortal } from '@/lib/billing/stripe-deps'
