import { describe, expect, test } from 'bun:test'

import {
  fetchUrl,
  makeMemoryBillingEnv,
  signStripeEvent,
  TEST_STRIPE_CFG,
} from '@/lib/billing/stripe-test-fixtures'
import { processStripeWebhookEvent } from '@/lib/billing/stripe-webhook'

import type { BillingDeps } from '@/lib/billing/stripe-deps'
import type { FetchInput } from '@/lib/billing/stripe-test-fixtures'

describe('Stripe webhook fulfillment and bounded revocation', () => {
  test('reconciles subscription from live Stripe state, revokes to explicit 0, enforces livemode, and fulfills async credit payments', async () => {
    const env = makeMemoryBillingEnv()

    env.team().stripeCustomerId = 'cus_live_1'
    let liveSubs: unknown[] = [
      {
        id: 'sub_99',
        customer: 'cus_live_1',
        status: 'active',
        items: { data: [{ price: { id: 'price_box_8' } }] },
      },
    ]
    const granted: { teamId: string; usd: number; key: string }[] = []

    const fetchFn = ((input: FetchInput) => {
      const url = fetchUrl(input)

      if (url.includes('/v1/subscriptions')) {
        return Promise.resolve(new Response(JSON.stringify({ data: liveSubs }), { status: 200 }))
      }
      if (url.includes('/v1/checkout/sessions/cs_cred_1/line_items')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({ data: [{ quantity: 1, price: { id: 'price_cred_100' } }] }),
            { status: 200 },
          ),
        )
      }

      return Promise.resolve(new Response('{}', { status: 404 }))
    }) as typeof fetch

    const deps: BillingDeps = {
      ...env.baseDeps(),
      fetchFn,
      reconcileCredits: (teamId, usd, key) => {
        granted.push({ teamId, usd, key })

        return Promise.resolve()
      },
    }
    const ts = 1_700_000_000
    const secret = TEST_STRIPE_CFG.webhookSecret!

    const wrongMode = JSON.stringify({
      id: 'evt_wrong_mode',
      type: 'customer.subscription.updated',
      livemode: true,
      data: { object: { id: 'sub_99', customer: 'cus_live_1' } },
    })

    await expect(
      processStripeWebhookEvent(wrongMode, signStripeEvent(wrongMode, secret, ts), deps),
    ).rejects.toMatchObject({ status: 400, code: 'livemode_mismatch' })

    const subUpd = JSON.stringify({
      id: 'evt_sub_1',
      type: 'customer.subscription.updated',
      livemode: false,
      data: { object: { id: 'sub_99', customer: 'cus_live_1', metadata: { vcpus: '999' } } },
    })

    expect(
      await processStripeWebhookEvent(subUpd, signStripeEvent(subUpd, secret, ts), deps),
    ).toEqual({ received: true })
    expect(env.team().boxVcpuLimit).toBe(8)

    expect(
      await processStripeWebhookEvent(subUpd, signStripeEvent(subUpd, secret, ts), deps),
    ).toEqual({ received: true, duplicate: true })

    liveSubs = [
      {
        id: 'sub_99',
        customer: 'cus_live_1',
        status: 'canceled',
        items: { data: [{ price: { id: 'price_box_8' } }] },
      },
    ]
    const subDel = JSON.stringify({
      id: 'evt_sub_del',
      type: 'customer.subscription.deleted',
      livemode: false,
      data: { object: { id: 'sub_99', customer: 'cus_live_1' } },
    })

    await processStripeWebhookEvent(subDel, signStripeEvent(subDel, secret, ts), deps)
    expect(env.team().boxVcpuLimit).toBe(0)

    // Legacy 12-vCPU subscription still reconciles its entitlement without being purchasable
    liveSubs = [
      {
        id: 'sub_legacy_12',
        customer: 'cus_live_1',
        status: 'active',
        items: { data: [{ price: { id: 'price_box_12' } }] },
      },
    ]
    const legacyEvt = JSON.stringify({
      id: 'evt_sub_legacy',
      type: 'customer.subscription.updated',
      livemode: false,
      data: { object: { id: 'sub_legacy_12', customer: 'cus_live_1' } },
    })

    await processStripeWebhookEvent(legacyEvt, signStripeEvent(legacyEvt, secret, ts), deps)
    expect(env.team().boxVcpuLimit).toBe(12)

    const unpaidCheckout = JSON.stringify({
      id: 'evt_pay_unpaid',
      type: 'checkout.session.completed',
      livemode: false,
      data: {
        object: {
          id: 'cs_cred_1',
          mode: 'payment',
          payment_status: 'unpaid',
          customer: 'cus_live_1',
        },
      },
    })

    await processStripeWebhookEvent(
      unpaidCheckout,
      signStripeEvent(unpaidCheckout, secret, ts),
      deps,
    )
    expect(granted).toEqual([])

    const paidAsync = JSON.stringify({
      id: 'evt_pay_paid',
      type: 'checkout.session.async_payment_succeeded',
      livemode: false,
      data: {
        object: {
          id: 'cs_cred_1',
          mode: 'payment',
          payment_status: 'paid',
          customer: 'cus_live_1',
        },
      },
    })

    await processStripeWebhookEvent(paidAsync, signStripeEvent(paidAsync, secret, ts), deps)
    expect(granted).toEqual([{ teamId: env.teamId, usd: 100, key: 'stripe:cs_cred_1' }])
  })
})
