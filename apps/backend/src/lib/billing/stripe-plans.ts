import type { StripeBillingConfig } from '@/config/billing'
import type { StripeInvoice, StripeInvoiceLineItem } from '@/lib/billing/stripe-client'

export const ELIGIBLE_CREDIT_BILLING_REASONS = new Set([
  'subscription_create',
  'subscription_cycle',
])

export function priceToVcpus(cfg: StripeBillingConfig, priceId: string | undefined): number | null {
  if (!priceId) return null
  for (const spec of Object.values(cfg.boxPlans)) {
    if (spec.priceId === priceId) return spec.vcpus
  }
  for (const spec of Object.values(cfg.legacyBoxPlans ?? {})) {
    if (spec.priceId === priceId) return spec.vcpus
  }

  return null
}

export function priceToAddonVcpus(
  cfg: StripeBillingConfig,
  priceId: string | undefined,
): number | null {
  if (!priceId) return null
  for (const spec of Object.values(cfg.boxAddons ?? {})) {
    if (spec.priceId === priceId) return spec.vcpus
  }
  for (const spec of Object.values(cfg.standaloneBoxPlans ?? {})) {
    if (spec.priceId === priceId) return spec.vcpus
  }

  return null
}

export function priceToMonthlyCreditsUsd(
  cfg: StripeBillingConfig,
  priceId: string | undefined,
): number | null {
  if (!priceId) return null
  for (const spec of Object.values(cfg.boxPlans)) {
    if (
      spec.priceId === priceId &&
      typeof spec.monthlyCreditsUsd === 'number' &&
      spec.monthlyCreditsUsd > 0
    ) {
      return spec.monthlyCreditsUsd
    }
  }

  return null
}

export function priceToCreditUsd(
  cfg: StripeBillingConfig,
  priceId: string | undefined,
): number | null {
  if (!priceId) return null
  for (const spec of Object.values(cfg.creditPacks)) {
    if (spec.priceId === priceId) return spec.usd
  }

  return null
}

export function resolveCheckoutPlan(
  cfg: StripeBillingConfig,
  planId: string,
):
  | {
      mode: 'subscription'
      priceId: string
      addon?: boolean
      requiresBasePlan?: boolean
    }
  | { mode: 'payment'; priceId: string }
  | null {
  const box = cfg.boxPlans[planId]

  if (box) return { mode: 'subscription', priceId: box.priceId }
  const addon = cfg.boxAddons?.[planId]

  if (addon) {
    return {
      mode: 'subscription',
      priceId: addon.priceId,
      addon: true,
      requiresBasePlan: true,
    }
  }
  const standalone = cfg.standaloneBoxPlans?.[planId]

  if (standalone) {
    return {
      mode: 'subscription',
      priceId: standalone.priceId,
      addon: true,
      requiresBasePlan: false,
    }
  }
  const pack = cfg.creditPacks[planId]

  if (pack) return { mode: 'payment', priceId: pack.priceId }

  return null
}

export function isProrationLine(line: StripeInvoiceLineItem): boolean {
  return Boolean(
    line.proration ??
    line.parent?.subscription_item_details?.proration ??
    line.parent?.invoice_item_details?.proration,
  )
}

export function computeMonthlyInvoiceCreditsUsd(
  cfg: StripeBillingConfig,
  lines: StripeInvoiceLineItem[],
): number {
  let monthlyCreditsUsd = 0

  for (const line of lines) {
    if (isProrationLine(line)) continue
    if (typeof line.amount === 'number' && line.amount < 0) continue
    const priceId = line.price?.id ?? line.pricing?.price_details?.price ?? undefined
    const included = priceToMonthlyCreditsUsd(cfg, priceId)

    if (included !== null && included > monthlyCreditsUsd) monthlyCreditsUsd = included
  }

  return monthlyCreditsUsd
}

export function isEligiblePaidSubscriptionInvoice(
  invoice: StripeInvoice,
  objectIdOf: (v: string | { id: string } | null | undefined) => string | null,
): boolean {
  return Boolean(
    invoice.status === 'paid' &&
    invoice.id &&
    invoice.billing_reason &&
    ELIGIBLE_CREDIT_BILLING_REASONS.has(invoice.billing_reason) &&
    (objectIdOf(invoice.subscription) ??
      objectIdOf(invoice.parent?.subscription_details?.subscription)),
  )
}
