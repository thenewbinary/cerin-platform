import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { billingLocks } from '@/lib/billing/lock'
import {
  billingCheckouts,
  priceToVcpus,
  stripeRequest,
  stripeWebhookEvents,
} from '@/lib/billing/stripe-client'
import { AppError } from '@/lib/errors'
import { teams } from '@/lib/identity/shared'
import { reconcileTeamCredits } from '@/lib/model-router/team-credits-reconcile'

import type { StripeBillingConfig } from '@/config/billing'
import type { BillingLockStore } from '@/lib/billing/lock'
import type {
  BillingCheckoutRecord,
  StripeSubscription,
  StripeWebhookEventRecord,
} from '@/lib/billing/stripe-client'
import type { CerinTeamDoc } from '@/lib/identity/shared'
import type { Collection } from 'mongodb'

export type BillingDeps = {
  stripeConfig?: () => StripeBillingConfig | null
  returnUrl?: () => string
  fetchFn?: typeof fetch
  teamsCollection?: () => Pick<Collection<CerinTeamDoc>, 'findOne' | 'updateOne'>
  checkoutsCollection?: () => Pick<
    Collection<BillingCheckoutRecord>,
    'findOne' | 'insertOne' | 'updateOne' | 'deleteOne'
  >
  webhookEventsCollection?: () => Pick<
    Collection<StripeWebhookEventRecord>,
    'findOne' | 'updateOne'
  >
  locksCollection?: () => BillingLockStore
  reconcileCredits?: (teamId: string, addUsd: number, grantKey: string) => Promise<unknown>
  now?: () => number
}

function defaultReturnUrl(): string {
  return config.billing.returnUrl ?? `${config.auth.publicBaseUrl}/billing/return`
}

export function getBillingDeps(overrides: BillingDeps = {}) {
  return {
    stripeConfig: overrides.stripeConfig ?? (() => config.billing.stripe),
    returnUrl: overrides.returnUrl ?? defaultReturnUrl,
    fetchFn: overrides.fetchFn ?? fetch,
    teamsCollection: overrides.teamsCollection ?? teams,
    checkoutsCollection: overrides.checkoutsCollection ?? billingCheckouts,
    webhookEventsCollection: overrides.webhookEventsCollection ?? stripeWebhookEvents,
    locksCollection: overrides.locksCollection ?? billingLocks,
    reconcileCredits: overrides.reconcileCredits ?? reconcileTeamCredits,
    now: overrides.now ?? Date.now,
  }
}

export function requireStripeConfig(deps: ReturnType<typeof getBillingDeps>): StripeBillingConfig {
  const cfg = deps.stripeConfig()

  if (!cfg) {
    throw new AppError(503, 'billing_not_configured', 'Billing is not enabled on this deployment.')
  }

  return cfg
}

export function toIsoFromUnix(seconds: number | null | undefined): string | null {
  return typeof seconds === 'number' && Number.isFinite(seconds) && seconds > 0
    ? new Date(seconds * 1000).toISOString()
    : null
}

export function subscriptionPeriodEnd(sub: StripeSubscription): number | null {
  if (typeof sub.current_period_end === 'number') return sub.current_period_end
  const itemEnd = sub.items?.data?.[0]?.current_period_end

  return typeof itemEnd === 'number' ? itemEnd : null
}

export function subscriptionVcpus(
  cfg: StripeBillingConfig,
  sub: StripeSubscription,
): number | null {
  for (const item of sub.items?.data ?? []) {
    const vcpus = priceToVcpus(cfg, item.price?.id)

    if (vcpus !== null) return vcpus
  }

  return null
}

export async function findTeamById(
  teamId: string,
  deps: ReturnType<typeof getBillingDeps>,
): Promise<CerinTeamDoc> {
  if (!ObjectId.isValid(teamId)) throw new AppError(400, 'invalid_team', 'Invalid team ID.')
  const team = await deps.teamsCollection().findOne({ _id: new ObjectId(teamId) })

  if (!team) throw new AppError(404, 'team_not_found', 'Team not found.')

  return team
}

export async function createTeamPortal(
  teamId: string,
  overrides: BillingDeps = {},
): Promise<{ url: string }> {
  const deps = getBillingDeps(overrides)
  const cfg = requireStripeConfig(deps)
  const team = await findTeamById(teamId, deps)

  if (!team.stripeCustomerId) throw new AppError(400, 'no_customer', 'Choose a plan first.')

  const session = await stripeRequest<{ url?: string }>(
    cfg,
    'POST',
    '/v1/billing_portal/sessions',
    {
      params: { customer: team.stripeCustomerId, return_url: deps.returnUrl() },
      fetchFn: deps.fetchFn,
    },
  )

  if (!session.url) {
    throw new AppError(502, 'billing_provider_error', 'Stripe did not return a portal URL.')
  }

  return { url: session.url }
}
