import { Hono } from 'hono'

import { figmaScoped } from '@/routes/agent-sessions/figma'
import { gitlabScoped } from '@/routes/agent-sessions/gitlab'
import { plaudScoped } from '@/routes/agent-sessions/plaud'
import { posthogScoped } from '@/routes/agent-sessions/posthog'
import { resendScoped, sentryScoped } from '@/routes/agent-sessions/resend-sentry'
import { slackScoped } from '@/routes/agent-sessions/slack'
import { supabaseScoped } from '@/routes/agent-sessions/supabase'
import { trelloScoped } from '@/routes/agent-sessions/trello'

import type { TeamAuthVariables } from '@/middleware/auth'
import type { AgentVars } from '@/routes/agent-sessions/shared'

// Connectors whose credential is handed out only to a conversation that selected
// the binding (their *IntegrationIds default to []), mounted under the team scope.
export const sessionScopedConnectors = new Hono<{ Variables: AgentVars & TeamAuthVariables }>()

sessionScopedConnectors.route('/gitlab-bindings/:bindingId', gitlabScoped)
sessionScopedConnectors.route('/resend-integrations/:integrationId', resendScoped)
sessionScopedConnectors.route('/trello-integrations/:integrationId', trelloScoped)
sessionScopedConnectors.route('/slack-integrations/:integrationId', slackScoped)
sessionScopedConnectors.route('/sentry-accounts/:bindingId', sentryScoped)
sessionScopedConnectors.route('/posthog-integrations/:integrationId', posthogScoped)
sessionScopedConnectors.route('/plaud-accounts/:bindingId', plaudScoped)
sessionScopedConnectors.route('/figma-integrations/:integrationId', figmaScoped)
sessionScopedConnectors.route('/supabase-integrations/:integrationId', supabaseScoped)
