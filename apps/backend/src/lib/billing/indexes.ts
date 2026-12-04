import { billingLocks } from '@/lib/billing/lock'
import { billingCheckouts, stripeWebhookEvents } from '@/lib/billing/stripe-client'
import { teams } from '@/lib/identity/shared'

export async function setupBillingIndexes(): Promise<void> {
  await teams().createIndex(
    { stripeCustomerId: 1 },
    {
      unique: true,
      partialFilterExpression: { stripeCustomerId: { $exists: true } },
      name: 'teams_stripe_customer_unique',
    },
  )
  await billingCheckouts().createIndex(
    { teamId: 1, mode: 1 },
    {
      unique: true,
      partialFilterExpression: { status: { $in: ['creating', 'open', 'uncertain'] } },
      name: 'billing_checkouts_team_mode_active_unique',
    },
  )
  await billingCheckouts().createIndex(
    { sessionId: 1 },
    {
      partialFilterExpression: { sessionId: { $exists: true } },
      background: true,
      name: 'billing_checkouts_session',
    },
  )
  await billingCheckouts().createIndex(
    { expiresAt: 1 },
    { expireAfterSeconds: 86_400, background: true, name: 'billing_checkouts_ttl' },
  )
  await stripeWebhookEvents().createIndex(
    { processedAt: 1 },
    { expireAfterSeconds: 30 * 86_400, background: true, name: 'stripe_webhook_events_ttl' },
  )
  await billingLocks().createIndex(
    { until: 1 },
    { expireAfterSeconds: 60, background: true, name: 'billing_locks_ttl' },
  )
}
