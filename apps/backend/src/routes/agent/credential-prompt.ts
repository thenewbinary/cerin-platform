import { providerName } from '@/lib/personal-credentials/exchange'
import { isComposioPersonalProvider } from '@/models'

import {
  appendAliyunAccountLines,
  appendAwsRoleLines,
  appendAzureAccountLines,
  appendBetterStackIntegrationLines,
  appendDeviceLines,
  appendGcpServiceAccountLines,
  appendHetznerAccountLines,
  appendHuaweiAccountLines,
  appendLinodeAccountLines,
  appendOnpremClusterLines,
  appendTencentAccountLines,
  appendUptimeKumaInstanceLines,
  appendVolcengineAccountLines,
  safePromptField,
} from './credential-prompt-sections'
import {
  appendCloudflareAccountLines,
  appendFigmaIntegrationLines,
  appendSupabaseIntegrationLines,
  appendGithubInstallationLines,
  appendGitlabBindingLines,
  appendGrafanaInstanceLines,
  appendNotionIntegrationLines,
  appendPlaudAccountLines,
  appendPosthogIntegrationLines,
  appendSonarqubeIntegrationLines,
  appendUpstashAccountLines,
} from './credential-prompt-sections-devtools'
import {
  appendAsanaAccountLines,
  appendJiraSiteLines,
  appendLinearWorkspaceLines,
  appendResendIntegrationLines,
  appendSecureframeIntegrationLines,
  appendSentryAccountLines,
  appendTailscaleClientLines,
  appendVantaIntegrationLines,
  appendZeaburProviderLines,
} from './credential-prompt-sections-saas'
import { hasNoSelectedCredentials, selectAgentCredentials } from './credential-prompt-selection'

import type { AgentCredentialAccessSelection } from './credential-prompt-selection'
import type { AgentCredentialOptions } from './types'

function appendPersonalCredentialLines(
  lines: string[],
  personalCredentials: AgentCredentialOptions['personalCredentials'],
  teamId: string,
) {
  if (personalCredentials.length === 0) return
  lines.push('', 'Personal & connected business accounts:')
  for (const credential of personalCredentials) {
    const name = safePromptField(credential.name ?? providerName(credential.provider))
    const account = credential.login ? `, account=${safePromptField(credential.login)}` : ''

    if (isComposioPersonalProvider(credential.provider)) {
      const multi =
        (credential.accountCount ?? 1) > 1
          ? ' (multiple accounts connected; check list_credentials or pass COMPOSIO_CONNECTION_ID=<id>)'
          : ''

      lines.push(
        `- ${name} (Composio connector, providerId=${credential.provider}${account}${multi}); list tools with "bash skills/composio/scripts/tools.sh ${teamId} ${credential.provider} [query]" and run one with "bash skills/composio/scripts/execute.sh ${teamId} <TOOL_SLUG> '<arguments JSON>'" (see skills/composio/SKILL.md). Check this Cerin connector directly before saying ${name} is unavailable. Never print credentials.`,
      )
    } else if (credential.provider === 'github') {
      lines.push(
        `- GitHub (personal account${account}); setupCommand="bash skills/github/scripts/setup-credentials.sh ${teamId} personal"; see skills/github/SKILL.md. Never print credentials.`,
      )
    } else {
      lines.push(
        `- ${name} (personal account${account}); use the google-workspace skill for team ${teamId} (skills/google-workspace/SKILL.md). Never print credentials.`,
      )
    }
  }
}

export function renderAgentCredentialPrompt(
  access: AgentCredentialAccessSelection | undefined,
  options: AgentCredentialOptions,
  teamId: string | undefined,
): string {
  const selected = selectAgentCredentials(access, options)

  if (!teamId || hasNoSelectedCredentials(selected)) {
    return [
      '## Cloud credentials enabled for this agent session',
      '',
      'No credentials are selected for this session. That is background state, not news to deliver: raise it only when something the user asked for needs one.',
    ].join('\n')
  }

  const lines = [
    '## Cloud credentials enabled for this agent session',
    '',
    "Use only the credentials listed here; do not discover, request or use others. If a task needs one that is not listed, ask the user to update this session's credential selection.",
    "Run a credential's setupCommand exactly as shown before using that provider (never hand-write Cerin credential API URLs), then follow the provider's skill for its CLI, API and Cerin endpoints (skills/<name>/SKILL.md; read it there when a credential selected mid-conversation has no skill in your list). Entries without a setupCommand are proxied by Cerin with server-side credentials.",
    'Never print or paste a token, key or password into chat. Do not describe or guess where the credential selector appears in the Cerin UI.',
  ]

  appendAwsRoleLines(lines, selected.awsRoles, teamId)
  appendGcpServiceAccountLines(lines, selected.gcpServiceAccounts, teamId)
  appendLinodeAccountLines(lines, selected.linodeAccounts, teamId)
  appendHetznerAccountLines(lines, selected.hetznerAccounts, teamId)
  appendTencentAccountLines(lines, selected.tencentAccounts, teamId)
  appendAliyunAccountLines(lines, selected.aliyunAccounts, teamId)
  appendVolcengineAccountLines(lines, selected.volcengineAccounts, teamId)
  appendAzureAccountLines(lines, selected.azureAccounts, teamId)
  appendHuaweiAccountLines(lines, selected.huaweiAccounts, teamId)
  appendOnpremClusterLines(lines, selected.onpremClusters)
  appendBetterStackIntegrationLines(lines, selected.betterStackIntegrations, teamId)
  appendUptimeKumaInstanceLines(lines, selected.uptimeKumaInstances, teamId)
  appendLinearWorkspaceLines(lines, selected.linearWorkspaces, teamId)
  appendJiraSiteLines(lines, selected.jiraSites, teamId)
  appendAsanaAccountLines(lines, selected.asanaAccounts, teamId)
  appendSentryAccountLines(lines, selected.sentryAccounts, teamId)
  appendTailscaleClientLines(lines, selected.tailscaleClients, teamId)
  appendZeaburProviderLines(lines, selected.zeaburProviders, teamId)
  appendVantaIntegrationLines(lines, selected.vantaIntegrations)
  appendSecureframeIntegrationLines(lines, selected.secureframeIntegrations)
  appendResendIntegrationLines(lines, selected.resendIntegrations, teamId)
  for (const integration of selected.trelloIntegrations) {
    lines.push(
      `- Trello integrationId=${integration.integrationId}; executeCommand="bash skills/trello/scripts/composio.sh ${teamId} ${integration.integrationId} TOOL"; use the trello skill for boards, lists, cards, moves and comments. Never print credentials.`,
    )
  }
  for (const integration of selected.slackIntegrations) {
    lines.push(
      `- Slack integrationId=${integration.integrationId}; use the slack skill's session proxy for team ${teamId} to read channels and threads or post messages. This does not enable two-way chat with Cerin from Slack. Never request or print Slack tokens.`,
    )
  }
  appendPosthogIntegrationLines(lines, selected.posthogIntegrations, teamId)
  appendPlaudAccountLines(lines, selected.plaudAccounts, teamId)
  appendFigmaIntegrationLines(lines, selected.figmaIntegrations, teamId)
  appendSupabaseIntegrationLines(lines, selected.supabaseIntegrations, teamId)
  appendGithubInstallationLines(lines, selected.githubInstallations, teamId)
  appendGitlabBindingLines(lines, selected.gitlabBindings, teamId)
  appendGrafanaInstanceLines(lines, selected.grafanaInstances, teamId)
  appendSonarqubeIntegrationLines(lines, selected.sonarqubeIntegrations)
  appendNotionIntegrationLines(lines, selected.notionIntegrations, teamId)
  appendUpstashAccountLines(lines, selected.upstashAccounts, teamId)
  appendCloudflareAccountLines(lines, selected.cloudflareAccounts, teamId)
  appendPersonalCredentialLines(lines, selected.personalCredentials, teamId)
  appendDeviceLines(lines, selected.devices)

  return lines.join('\n')
}
