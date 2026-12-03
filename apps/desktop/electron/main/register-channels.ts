import { ipcMain } from 'electron'

import { accountsChannels } from './channels-accounts'
import { agentChannels } from './channels-agent'
import { agentChannelChannels } from './channels-agent-channels'
import { agentReadChannels } from './channels-agent-read'
import { appChannels } from './channels-app'
import { boxChannels } from './channels-box'
import { businessContextChannels } from './channels-business-context'
import { cloudInfraChannels } from './channels-cloud-infra'
import { cloudOpsChannels } from './channels-cloud-ops'
import { cloudflareChannels } from './channels-cloudflare'
import { cloudflareAppsChannels } from './channels-cloudflare-apps'
import { connectChannels } from './channels-connect'
import { deviceChannels } from './channels-device'
import { gitChannels } from './channels-git'
import { instructionsChannels } from './channels-instructions'
import { integrationsChannels } from './channels-integrations'
import { k8sChannels } from './channels-k8s'
import { localTerminalChannels } from './channels-local-terminal'
import { monitoringChannels } from './channels-monitoring'
import { posthogChannels } from './channels-posthog'
import { teamChannels } from './channels-team'
import { socialGrowthChannels } from './channels-social-growth'
import { vaultChannels } from './channels-vault'
import { webhooksChannels } from './channels-webhooks'
import { browserProfileChannels } from './browser-profiles/channels'

const channels = {
  ...k8sChannels,
  ...appChannels,
  ...localTerminalChannels,
  ...teamChannels,
  ...accountsChannels,
  ...cloudflareChannels,
  ...cloudflareAppsChannels,
  ...monitoringChannels,
  ...integrationsChannels,
  ...posthogChannels,
  ...connectChannels,
  ...cloudInfraChannels,
  ...cloudOpsChannels,
  ...gitChannels,
  ...agentChannels,
  ...agentReadChannels,
  ...agentChannelChannels,
  ...instructionsChannels,
  ...webhooksChannels,
  ...businessContextChannels,
  ...socialGrowthChannels,
  ...deviceChannels,
  ...boxChannels,
  ...vaultChannels,
  ...browserProfileChannels,
} as const

/** Installs the main process's IPC surface after the app has defined its shared state. */
export function registerMainChannels(): void {
  for (const [name, handler] of Object.entries(channels)) ipcMain.handle(name, handler as never)
}
