import { optional } from './env'

export type BoxPlanSpec = {
  priceId: string
  vcpus: number
  /** Included monthly Cerin AI credit allowance (retail USD) granted on each paid invoice. */
  monthlyCreditsUsd?: number
}

export type CreditPackSpec = {
  priceId: string
  usd: number
}

export type StripeBillingConfig = {
  secretKey: string
  webhookSecret?: string
  /** Base workspace + Box subscription plans keyed by plan ID (e.g. `cerin_box_2vcpu_monthly`). */
  boxPlans: Record<string, BoxPlanSpec>
  /** Discounted stackable add-on Box plans requiring an active base subscription. */
  boxAddons?: Record<string, BoxPlanSpec>
  /** Full-price standalone Box plans purchasable without a base subscription. */
  standaloneBoxPlans?: Record<string, BoxPlanSpec>
  /** Retired Box plans kept only for entitlement reconciliation, never offered at checkout. */
  legacyBoxPlans?: Record<string, BoxPlanSpec>
  /** One-time Cerin Model Router credit packs keyed by pack ID (e.g. `cerin_credits_25`). */
  creditPacks: Record<string, CreditPackSpec>
  apiUrl: string
  /** True for live Stripe keys (`sk_live_` / `rk_live_`), false for test keys. */
  livemode: boolean
}

export type BillingConfig = {
  stripe: StripeBillingConfig | null
  /** Optional explicit return URL after Stripe Checkout or Customer Portal. */
  returnUrl?: string
  /**
   * Fraction of retail Cerin Credits passed to upstream model-router ceiling (e.g. `0.74` = 1.35x
   * retail markup covering payment + router fees and gross margin).
   */
  creditUpstreamRatio: number
}

const DEFAULT_STRIPE_API_URL = 'https://api.stripe.com'
const DEFAULT_CREDIT_UPSTREAM_RATIO = 0.74

function parseCreditUpstreamRatio(): number {
  const raw = optional('CERIN_CREDIT_UPSTREAM_RATIO')

  if (!raw) return DEFAULT_CREDIT_UPSTREAM_RATIO
  const parsed = Number(raw)

  if (!Number.isFinite(parsed) || parsed < 0.1 || parsed > 1) return DEFAULT_CREDIT_UPSTREAM_RATIO

  return parsed
}

function buildBoxPlans(): Record<string, BoxPlanSpec> {
  const entries: [string, number, number, string | undefined][] = [
    ['cerin_box_2vcpu_monthly', 2, 10, optional('STRIPE_PRICE_BOX_2VCPU')],
    ['cerin_box_4vcpu_monthly', 4, 30, optional('STRIPE_PRICE_BOX_4VCPU')],
    ['cerin_box_8vcpu_monthly', 8, 85, optional('STRIPE_PRICE_BOX_8VCPU')],
  ]
  const plans: Record<string, BoxPlanSpec> = {}

  for (const [planId, vcpus, monthlyCreditsUsd, priceId] of entries) {
    if (priceId) plans[planId] = { priceId, vcpus, monthlyCreditsUsd }
  }

  return plans
}

function buildBoxAddons(): Record<string, BoxPlanSpec> {
  const entries: [string, number, string | undefined][] = [
    ['cerin_box_addon_2vcpu_monthly', 2, optional('STRIPE_PRICE_BOX_ADDON_2VCPU')],
  ]
  const addons: Record<string, BoxPlanSpec> = {}

  for (const [planId, vcpus, priceId] of entries) {
    if (priceId) addons[planId] = { priceId, vcpus }
  }

  return addons
}

function buildStandaloneBoxPlans(): Record<string, BoxPlanSpec> {
  const entries: [string, number, string | undefined][] = [
    ['cerin_box_standalone_2vcpu_monthly', 2, optional('STRIPE_PRICE_BOX_STANDALONE_2VCPU')],
  ]
  const standalone: Record<string, BoxPlanSpec> = {}

  for (const [planId, vcpus, priceId] of entries) {
    if (priceId) standalone[planId] = { priceId, vcpus }
  }

  return standalone
}

function buildLegacyBoxPlans(): Record<string, BoxPlanSpec> {
  const entries: [string, number, string | undefined][] = [
    ['cerin_box_12vcpu_monthly', 12, optional('STRIPE_PRICE_BOX_12VCPU')],
    ['cerin_box_24vcpu_monthly', 24, optional('STRIPE_PRICE_BOX_24VCPU')],
  ]
  const plans: Record<string, BoxPlanSpec> = {}

  for (const [planId, vcpus, priceId] of entries) {
    if (priceId) plans[planId] = { priceId, vcpus }
  }

  return plans
}

function buildCreditPacks(): Record<string, CreditPackSpec> {
  const entries: [string, number, string | undefined][] = [
    ['cerin_credits_25', 25, optional('STRIPE_PRICE_CREDITS_25')],
    ['cerin_credits_100', 100, optional('STRIPE_PRICE_CREDITS_100')],
    ['cerin_credits_500', 500, optional('STRIPE_PRICE_CREDITS_500')],
  ]
  const packs: Record<string, CreditPackSpec> = {}

  for (const [packId, usd, priceId] of entries) {
    if (priceId) packs[packId] = { priceId, usd }
  }

  return packs
}

export function billingConfig(): BillingConfig {
  const secretKey = optional('STRIPE_SECRET_KEY')
  const webhookSecret = optional('STRIPE_WEBHOOK_SECRET')
  const returnUrl = optional('CERIN_BILLING_RETURN_URL')?.replace(/\/$/, '')
  const boxPlans = buildBoxPlans()
  const boxAddons = buildBoxAddons()
  const standaloneBoxPlans = buildStandaloneBoxPlans()
  const legacyBoxPlans = buildLegacyBoxPlans()
  const creditPacks = buildCreditPacks()

  return {
    ...(returnUrl ? { returnUrl } : {}),
    creditUpstreamRatio: parseCreditUpstreamRatio(),
    stripe: secretKey
      ? {
          secretKey,
          ...(webhookSecret ? { webhookSecret } : {}),
          boxPlans,
          ...(Object.keys(boxAddons).length > 0 ? { boxAddons } : {}),
          ...(Object.keys(standaloneBoxPlans).length > 0 ? { standaloneBoxPlans } : {}),
          ...(Object.keys(legacyBoxPlans).length > 0 ? { legacyBoxPlans } : {}),
          creditPacks,
          apiUrl: DEFAULT_STRIPE_API_URL,
          livemode: !secretKey.startsWith('sk_test_') && !secretKey.startsWith('rk_test_'),
        }
      : null,
  }
}
