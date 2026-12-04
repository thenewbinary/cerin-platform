import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { z } from 'zod'

import { createTeamCheckout, createTeamPortal, getTeamBillingSummary } from '@/lib/billing/stripe'
import { processStripeWebhookEvent } from '@/lib/billing/stripe-webhook'
import { desktopCallbackResponse } from '@/lib/desktop-callback-page'
import { AppError } from '@/lib/errors'
import { requireAuth, requireTeamMember, requireTeamRole } from '@/middleware/auth'

import type { BillingDeps } from '@/lib/billing/stripe-deps'
import type { TeamAuthVariables } from '@/middleware/auth'
import type { ContentfulStatusCode } from 'hono/utils/http-status'

const MAX_WEBHOOK_BYTES = 1024 * 1024

const checkoutSchema = z.object({
  plan: z.string().trim().min(1).max(120),
})

export function createBillingRoutes(overrides: BillingDeps = {}) {
  const routes = new Hono<{ Variables: TeamAuthVariables }>()

  // Desktop's billing client (`apps/desktop/electron/atlas/boxes.ts`) reads flat
  // `{ error: 'already_subscribed' | 'no_customer' | 'checkout_in_progress' | 'forbidden' }`.
  routes.onError((err, c) => {
    if (err instanceof AppError) {
      return c.json({ error: err.code }, err.status as ContentfulStatusCode)
    }

    return c.json({ error: 'internal_error' }, 500)
  })

  routes.get('/return', (c) => {
    const status = c.req.query('status')
    const params: Record<string, string> = status ? { status } : {}

    return desktopCallbackResponse(c, 'cerin://billing-return', params)
  })

  routes.post('/webhook', bodyLimit({ maxSize: MAX_WEBHOOK_BYTES }), async (c) => {
    const rawBody = await c.req.text()
    const signature = c.req.header('stripe-signature')
    const result = await processStripeWebhookEvent(rawBody, signature, overrides)

    return c.json(result, 200)
  })

  routes.get(
    '/teams/:teamId/subscription',
    requireAuth,
    requireTeamMember(),
    requireTeamRole('ADMINISTRATOR'),
    async (c) => {
      const summary = await getTeamBillingSummary(c.get('teamId'), overrides)

      return c.json(summary)
    },
  )

  routes.post(
    '/teams/:teamId/checkout',
    requireAuth,
    requireTeamMember(),
    requireTeamRole('ADMINISTRATOR'),
    async (c) => {
      const raw = await c.req.json().catch(() => null)
      const parsed = checkoutSchema.safeParse(raw)

      if (!parsed.success) {
        return c.json({ error: 'invalid_plan' }, 400)
      }
      const result = await createTeamCheckout(
        c.get('teamId'),
        parsed.data.plan,
        c.get('userEmail'),
        overrides,
      )

      return c.json(result)
    },
  )

  routes.post(
    '/teams/:teamId/portal',
    requireAuth,
    requireTeamMember(),
    requireTeamRole('ADMINISTRATOR'),
    async (c) => {
      const result = await createTeamPortal(c.get('teamId'), overrides)

      return c.json(result)
    },
  )

  return routes
}

export const billingRoutes = createBillingRoutes()
