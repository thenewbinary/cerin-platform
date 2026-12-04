// The backend's single source of truth for environment variables. The value
// each key takes — and the comment explaining it — lives in one of the section
// modules under `src/config/`; this file only composes them into the `config`
// object every other module imports. Nothing outside `src/config.ts` and
// `src/config/` may read process.env (config.env-sync.test.ts enforces both
// that and .env.example staying in sync with the sections).

import { agentConfig } from './config/agent'
import { billingConfig } from './config/billing'
import { boxConfig } from './config/box'
import { byosCloudConfig } from './config/byos-cloud'
import { byosIntegrationsConfig } from './config/byos-integrations'
import { claudeCodePreviewConfig } from './config/claude-code-preview'
import { cliConfig } from './config/cli'
import { coreConfig } from './config/core'
import { dashboardsConfig } from './config/dashboards'
import { growthToolsConfig } from './config/growth-tools'
import { meetingsConfig } from './config/meetings'
import { messagingConfig } from './config/messaging'
import { modelRouterConfig } from './config/model-router'
import { otelConfig } from './config/otel'
import { platformConfig } from './config/platform'
import { storageConfig } from './config/storage'
import { voiceConfig } from './config/voice'

const core = coreConfig()
const billing = billingConfig()
const rawBox = boxConfig()
const box =
  !rawBox.billingUrl && billing.stripe
    ? { ...rawBox, billingUrl: `${core.auth.publicBaseUrl}/billing` }
    : rawBox

export const config = {
  ...core,
  ...platformConfig(),
  ...messagingConfig(),
  // Split across two modules purely for size: the cloud half is the federated
  // credential machinery, the integrations half is the per-team SaaS keys.
  byos: {
    ...byosCloudConfig(),
    ...byosIntegrationsConfig(),
  },
  otel: otelConfig(),
  ...storageConfig(),
  agent: agentConfig(),
  billing,
  claudeCodePreview: claudeCodePreviewConfig(),
  cli: cliConfig(),
  dashboards: dashboardsConfig(),
  box,
  growthTools: growthToolsConfig(),
  modelRouter: modelRouterConfig(),
  voice: voiceConfig(),
  meetings: meetingsConfig(),
}
