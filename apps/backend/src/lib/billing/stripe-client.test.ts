import { describe, expect, test } from 'bun:test'

import { createTeamCheckout, createTeamPortal, getTeamBillingSummary } from '@/lib/billing/stripe'
import { verifyStripeSignature } from '@/lib/billing/stripe-client'
import {
  fetchUrl,
  makeMemoryBillingEnv,
  signStripeEvent,
  TEST_STRIPE_CFG,
} from '@/lib/billing/stripe-test-fixtures'
import { cliTokenDenied } from '@/lib/identity/cli-tokens'
import { createBillingRoutes } from '@/routes/billing'

import type { BillingDeps } from '@/lib/billing/stripe-deps'
import type { FetchInput } from '@/lib/billing/stripe-test-fixtures'

describe('Stripe webhook signature verification', () => {
  test('accepts valid signatures (including rotated v1), rejects tampered/expired/missing', () => {
    const body = '{"id":"evt_1","type":"ping"}'
    const ts = 1_700_000_000
    const good = signStripeEvent(body, 'whsec_abc', ts)

    expect(verifyStripeSignature(body, good, 'whsec_abc', ts + 10)).toBe(true)
    expect(
      verifyStripeSignature(
        body,
        `t=${String(ts)},v1=deadbeef,${good.split(',')[1] ?? ''}`,
        'whsec_abc',
        ts,
      ),
    ).toBe(true)
    expect(verifyStripeSignature(`${body} `, good, 'whsec_abc', ts)).toBe(false)
    expect(verifyStripeSignature(body, good, 'whsec_abc', ts + 301)).toBe(false)
    expect(verifyStripeSignature(body, good, undefined, ts)).toBe(false)
    expect(verifyStripeSignature(body, undefined, 'whsec_abc', ts)).toBe(false)
  })
})

describe('CLI / agent token billing guard', () => {
  test('denies personal, agent, and run tokens on all /billing routes', () => {
    for (const kind of [
      { kind: 'personal' as const },
      { kind: 'agent' as const },
      { kind: 'run' as const },
    ]) {
      expect(cliTokenDenied(kind, 'GET', '/billing/teams/t1/subscription')).not.toBeNull()
      expect(cliTokenDenied(kind, 'POST', '/billing/teams/t1/checkout')).not.toBeNull()
      expect(cliTokenDenied(kind, 'POST', '/billing/teams/t1/portal')).not.toBeNull()
    }
  })
})

describe('Stripe checkout, portal, and billing summary', () => {
  test('creates customer via CAS, reuses same-plan checkout, blocks concurrent different-plan checkout, and returns already_subscribed', async () => {
    const env = makeMemoryBillingEnv()
    let stripeSubs: unknown[] = []
    const seenIdempotencyKeys: string[] = []
    let checkoutCalls = 0

    const fetchFn = ((input: FetchInput, init?: RequestInit) => {
      const url = fetchUrl(input)
      const idem = new Headers(init?.headers).get('Idempotency-Key')

      if (idem) seenIdempotencyKeys.push(idem)
      if (url.endsWith('/v1/customers') && init?.method === 'POST') {
        return Promise.resolve(new Response(JSON.stringify({ id: 'cus_team_1' }), { status: 200 }))
      }
      if (url.includes('/v1/subscriptions')) {
        return Promise.resolve(new Response(JSON.stringify({ data: stripeSubs }), { status: 200 }))
      }
      if (url.endsWith('/v1/checkout/sessions')) {
        checkoutCalls += 1

        return Promise.resolve(
          new Response(
            JSON.stringify({
              id: `cs_test_${String(checkoutCalls)}`,
              url: `https://checkout.stripe.test/session_${String(checkoutCalls)}`,
              expires_at: 1_700_001_800,
            }),
            { status: 200 },
          ),
        )
      }
      if (url.includes('/v1/invoices')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              data: [
                {
                  id: 'in_1',
                  number: 'INV-001',
                  total: 4900,
                  currency: 'usd',
                  status: 'paid',
                  created: 1_700_000_000,
                  hosted_invoice_url: 'https://invoice.stripe.test/1',
                },
              ],
            }),
            { status: 200 },
          ),
        )
      }
      if (url.endsWith('/v1/billing_portal/sessions')) {
        return Promise.resolve(
          new Response(JSON.stringify({ url: 'https://portal.stripe.test/1' }), { status: 200 }),
        )
      }

      return Promise.resolve(
        new Response(JSON.stringify({ error: { message: 'unexpected' } }), { status: 404 }),
      )
    }) as typeof fetch

    const deps: BillingDeps = { ...env.baseDeps(), fetchFn }

    await expect(createTeamPortal(env.teamId, deps)).rejects.toMatchObject({ code: 'no_customer' })

    const first = await createTeamCheckout(
      env.teamId,
      'cerin_box_2vcpu_monthly',
      'a@client.com',
      deps,
    )

    expect(first).toEqual({ url: 'https://checkout.stripe.test/session_1' })
    expect(env.team().stripeCustomerId).toBe('cus_team_1')
    expect(seenIdempotencyKeys.includes(`cerin-customer-${env.teamId}`)).toBe(true)
    expect(seenIdempotencyKeys.some((k) => k.startsWith('cerin-checkout-'))).toBe(true)

    const reused = await createTeamCheckout(
      env.teamId,
      'cerin_box_2vcpu_monthly',
      'a@client.com',
      deps,
    )

    expect(reused).toEqual(first)
    expect(checkoutCalls).toBe(1)

    await expect(
      createTeamCheckout(env.teamId, 'cerin_box_4vcpu_monthly', 'a@client.com', deps),
    ).rejects.toMatchObject({ status: 409, code: 'checkout_in_progress' })

    stripeSubs = [
      {
        id: 'sub_1',
        customer: 'cus_team_1',
        status: 'active',
        current_period_end: 1_702_592_000,
        cancel_at: null,
        items: { data: [{ price: { id: 'price_box_4' } }] },
        default_payment_method: { card: { brand: 'visa', last4: '4242' } },
      },
    ]
    await expect(
      createTeamCheckout(env.teamId, 'cerin_box_2vcpu_monthly', 'a@client.com', deps),
    ).rejects.toMatchObject({ status: 409, code: 'already_subscribed' })

    expect(await createTeamPortal(env.teamId, deps)).toEqual({
      url: 'https://portal.stripe.test/1',
    })

    const summary = await getTeamBillingSummary(env.teamId, deps)

    expect(summary).toEqual({
      plan: {
        vcpus: 4,
        baseVcpus: 4,
        hasBasePlan: true,
        status: 'active',
        currentPeriodEnd: new Date(1_702_592_000 * 1000).toISOString(),
        cancelAt: null,
        card: { brand: 'visa', last4: '4242' },
      },
      invoices: [
        {
          number: 'INV-001',
          total: 4900,
          currency: 'usd',
          status: 'paid',
          created: new Date(1_700_000_000 * 1000).toISOString(),
          url: 'https://invoice.stripe.test/1',
        },
      ],
    })
  })
})

describe('Billing routes flat error contract and return page', () => {
  test('GET /return renders cerin://billing-return deep link and webhook returns flat error on bad sig', async () => {
    const env = makeMemoryBillingEnv()
    const routes = createBillingRoutes(env.baseDeps())

    expect(TEST_STRIPE_CFG.livemode).toBe(false)
    const ret = await routes.request('/return?status=success')

    expect(ret.status).toBe(200)
    expect(await ret.text()).toContain('cerin://billing-return?status=success')

    const badHook = await routes.request('/webhook', {
      method: 'POST',
      headers: { 'stripe-signature': 't=1,v1=00' },
      body: '{}',
    })

    expect(badHook.status).toBe(400)
    expect(await badHook.json()).toEqual({ error: 'invalid_signature' })
  })

  test('uncertain 5xx checkout failure retains pending row and reuses the same Idempotency-Key on retry', async () => {
    const env = makeMemoryBillingEnv()
    const keys: string[] = []
    let attempt = 0

    const fetchFn = ((input: FetchInput, init?: RequestInit) => {
      const url = fetchUrl(input)

      if (url.endsWith('/v1/customers')) {
        return Promise.resolve(new Response(JSON.stringify({ id: 'cus_retry' }), { status: 200 }))
      }
      if (url.includes('/v1/subscriptions')) {
        return Promise.resolve(new Response(JSON.stringify({ data: [] }), { status: 200 }))
      }
      if (url.endsWith('/v1/checkout/sessions')) {
        attempt += 1
        keys.push(new Headers(init?.headers).get('Idempotency-Key') ?? '')
        if (attempt === 1) {
          // Truncated HTTP 200 body must stay uncertain (502), never deleted as 400.
          return Promise.resolve(new Response('{"id":"cs_trunc', { status: 200 }))
        }

        return Promise.resolve(
          new Response(
            JSON.stringify({ id: 'cs_recovered', url: 'https://checkout.stripe.test/recovered' }),
            { status: 200 },
          ),
        )
      }

      return Promise.resolve(new Response('{}', { status: 404 }))
    }) as typeof fetch

    const deps: BillingDeps = { ...env.baseDeps(), fetchFn }

    await expect(
      createTeamCheckout(env.teamId, 'cerin_box_2vcpu_monthly', 'a@client.com', deps),
    ).rejects.toMatchObject({ status: 502 })

    // Different plan while uncertain -> 409 checkout_in_progress
    await expect(
      createTeamCheckout(env.teamId, 'cerin_box_4vcpu_monthly', 'a@client.com', deps),
    ).rejects.toMatchObject({ status: 409, code: 'checkout_in_progress' })

    // Retry same plan -> reuses exact same Idempotency-Key and recovers session
    const recovered = await createTeamCheckout(
      env.teamId,
      'cerin_box_2vcpu_monthly',
      'a@client.com',
      deps,
    )

    expect(recovered).toEqual({ url: 'https://checkout.stripe.test/recovered' })
    expect(keys).toHaveLength(2)
    expect(keys[0]).toBe(keys[1])
  })

  test('gates discounted add-on boxes behind an active base plan while allowing standalone boxes without one', async () => {
    const env = makeMemoryBillingEnv()

    env.team().stripeCustomerId = 'cus_dual'
    let liveSubs: unknown[] = []
    const fetchFn = ((input: FetchInput) => {
      const url = fetchUrl(input)

      if (url.includes('/v1/subscriptions')) {
        return Promise.resolve(new Response(JSON.stringify({ data: liveSubs }), { status: 200 }))
      }
      if (url.endsWith('/v1/checkout/sessions')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({ id: 'cs_box_1', url: 'https://checkout.stripe.test/box' }),
            { status: 200 },
          ),
        )
      }

      return Promise.resolve(new Response('{}', { status: 404 }))
    }) as typeof fetch

    const deps: BillingDeps = { ...env.baseDeps(), fetchFn }

    // Discounted member add-on fails without a base plan
    await expect(
      createTeamCheckout(env.teamId, 'cerin_box_addon_2vcpu_monthly', 'a@client.com', deps),
    ).rejects.toMatchObject({ status: 400, code: 'plan_required' })

    // Standalone full-price box succeeds without a base plan
    const standaloneRes = await createTeamCheckout(
      env.teamId,
      'cerin_box_standalone_2vcpu_monthly',
      'a@client.com',
      deps,
    )

    expect(standaloneRes).toEqual({ url: 'https://checkout.stripe.test/box' })

    // Once subscribed to a base plan, discounted member add-on succeeds
    const envSub = makeMemoryBillingEnv()

    envSub.team().stripeCustomerId = 'cus_dual'
    liveSubs = [
      {
        id: 'sub_base',
        customer: 'cus_dual',
        status: 'active',
        items: { data: [{ price: { id: 'price_box_2' }, quantity: 1 }] },
      },
    ]
    const addonRes = await createTeamCheckout(
      envSub.teamId,
      'cerin_box_addon_2vcpu_monthly',
      'a@client.com',
      { ...envSub.baseDeps(), fetchFn },
    )

    expect(addonRes).toEqual({ url: 'https://checkout.stripe.test/box' })
  })
})
