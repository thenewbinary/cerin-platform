import { createHmac, timingSafeEqual } from 'node:crypto'

import { db } from '@/lib/db'
import { AppError } from '@/lib/errors'

import type { StripeBillingConfig } from '@/config/billing'
import type { Collection } from 'mongodb'

const STRIPE_TIMEOUT_MS = 15_000
const WEBHOOK_TOLERANCE_SECONDS = 300

export type BillingCheckoutRecord = {
  _id: string
  teamId: string
  customerId: string
  mode: 'subscription' | 'payment'
  plan: string
  priceId: string
  status: 'creating' | 'open' | 'uncertain' | 'completed' | 'expired' | 'failed'
  sessionId?: string
  url?: string
  createdAt: Date
  updatedAt: Date
  expiresAt: Date
}

export type StripeWebhookEventRecord = {
  _id: string
  type: string
  status: 'completed'
  processedAt: Date
}

export type BillingSummary = {
  plan: {
    vcpus: number
    status: string
    currentPeriodEnd: string | null
    cancelAt: string | null
    card: { brand: string; last4: string } | null
  } | null
  invoices: {
    number: string | null
    total: number
    currency: string
    status: string | null
    created: string | null
    url: string | null
  }[]
}

export type StripeSubscription = {
  id: string
  customer: string | { id: string }
  status: string
  current_period_end?: number | null
  cancel_at?: number | null
  items?: {
    data?: {
      price?: { id?: string }
      quantity?: number
      current_period_end?: number | null
    }[]
  }
  default_payment_method?:
    string | { card?: { brand?: string | null; last4?: string | null } | null } | null
}

export type StripeInvoice = {
  id: string
  number?: string | null
  total?: number | null
  currency?: string | null
  status?: string | null
  created?: number | null
  hosted_invoice_url?: string | null
  invoice_pdf?: string | null
}

export type StripeCheckoutSession = {
  id: string
  url?: string | null
  mode?: 'subscription' | 'payment' | 'setup'
  payment_status?: string
  customer?: string | { id: string } | null
  subscription?: string | { id: string } | null
  expires_at?: number | null
  metadata?: Record<string, string>
}

export type StripeLineItem = {
  quantity?: number | null
  price?: { id?: string } | null
}

export const billingCheckouts = (): Collection<BillingCheckoutRecord> =>
  db().collection<BillingCheckoutRecord>('billing_checkouts')

export const stripeWebhookEvents = (): Collection<StripeWebhookEventRecord> =>
  db().collection<StripeWebhookEventRecord>('stripe_webhook_events')

export function stripeObjectId(value: string | { id: string } | null | undefined): string | null {
  if (!value) return null
  if (typeof value === 'string') return value || null

  return typeof value.id === 'string' && value.id ? value.id : null
}

/**
 * Verifies a Stripe `Stripe-Signature` header (`t=<ts>,v1=<hex>[,v1=<hex>]`) against the raw
 * request body using HMAC-SHA256 and `timingSafeEqual` within a 300-second replay window.
 * Fails closed when `secret` or `signatureHeader` is missing or malformed.
 */
export function verifyStripeSignature(
  rawBody: string,
  signatureHeader: string | undefined,
  secret: string | undefined,
  nowSeconds: number = Math.floor(Date.now() / 1000),
): boolean {
  if (!secret || !signatureHeader) return false
  let timestamp: number | null = null
  const signatures: string[] = []

  for (const part of signatureHeader.split(',')) {
    const eq = part.indexOf('=')

    if (eq <= 0) continue
    const key = part.slice(0, eq).trim()
    const val = part.slice(eq + 1).trim()

    if (key === 't') {
      if (!/^\d+$/.test(val)) return false
      timestamp = Number(val)
    } else if (key === 'v1' && /^[0-9a-fA-F]+$/.test(val) && val.length % 2 === 0) {
      signatures.push(val)
    }
  }

  if (timestamp === null || !Number.isFinite(timestamp) || signatures.length === 0) return false
  if (Math.abs(nowSeconds - timestamp) > WEBHOOK_TOLERANCE_SECONDS) return false

  const expected = createHmac('sha256', secret)
    .update(`${String(timestamp)}.${rawBody}`)
    .digest()

  for (const hex of signatures) {
    const candidate = Buffer.from(hex, 'hex')

    if (candidate.length === expected.length && timingSafeEqual(candidate, expected)) {
      return true
    }
  }

  return false
}

export async function stripeRequest<T>(
  cfg: StripeBillingConfig,
  method: 'GET' | 'POST',
  path: string,
  options: {
    params?: Record<string, string>
    idempotencyKey?: string
    fetchFn?: typeof fetch
  } = {},
): Promise<T> {
  const fetchFn = options.fetchFn ?? fetch
  const base = cfg.apiUrl.replace(/\/$/, '')
  const url = `${base}${path}`
  const headers: Record<string, string> = {
    Authorization: `Bearer ${cfg.secretKey}`,
  }

  if (options.idempotencyKey) headers['Idempotency-Key'] = options.idempotencyKey

  let body: string | undefined

  if (method === 'POST' && options.params) {
    headers['Content-Type'] = 'application/x-www-form-urlencoded'
    body = new URLSearchParams(options.params).toString()
  }

  let response: Response

  try {
    response = await fetchFn(url, {
      method,
      headers,
      ...(body !== undefined ? { body } : {}),
      redirect: 'error',
      signal: AbortSignal.timeout(STRIPE_TIMEOUT_MS),
    })
  } catch {
    throw new AppError(
      502,
      'billing_upstream_unavailable',
      'Billing provider is temporarily unavailable.',
    )
  }

  const parsed = (await response.json().catch(() => null)) as
    (T & { error?: { message?: string; code?: string } }) | null

  if (!response.ok) {
    throw new AppError(
      response.status >= 500 ? 502 : 400,
      'billing_provider_error',
      parsed?.error?.message ?? `Billing provider returned ${String(response.status)}`,
    )
  }
  if (!parsed) {
    throw new AppError(
      502,
      'billing_upstream_invalid_response',
      'Billing provider returned an unreadable response.',
    )
  }

  return parsed
}

const MAX_SUBSCRIPTION_PAGES = 10

/** Lists all Stripe subscriptions for `customerId`, following `has_more` pagination up to 10 pages. */
export async function listAllCustomerSubscriptions(
  cfg: StripeBillingConfig,
  customerId: string,
  options: { expandDefaultPaymentMethod?: boolean; fetchFn?: typeof fetch } = {},
): Promise<StripeSubscription[]> {
  const all: StripeSubscription[] = []
  let startingAfter: string | undefined
  const cid = encodeURIComponent(customerId)
  const expand = options.expandDefaultPaymentMethod ? '&expand[]=data.default_payment_method' : ''

  for (let page = 0; page < MAX_SUBSCRIPTION_PAGES; page += 1) {
    const cursor = startingAfter ? `&starting_after=${encodeURIComponent(startingAfter)}` : ''
    const res = await stripeRequest<{ data?: StripeSubscription[]; has_more?: boolean }>(
      cfg,
      'GET',
      `/v1/subscriptions?customer=${cid}&status=all&limit=100${expand}${cursor}`,
      { fetchFn: options.fetchFn },
    )
    const items = res.data ?? []

    all.push(...items)
    if (!res.has_more || items.length === 0) break
    startingAfter = items.at(-1)?.id
    if (!startingAfter) break
  }

  return all
}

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
  | { mode: 'subscription'; priceId: string; vcpus: number }
  | { mode: 'payment'; priceId: string; usd: number }
  | null {
  const box = cfg.boxPlans[planId]

  if (box) return { mode: 'subscription', priceId: box.priceId, vcpus: box.vcpus }
  const pack = cfg.creditPacks[planId]

  if (pack) return { mode: 'payment', priceId: pack.priceId, usd: pack.usd }

  return null
}
