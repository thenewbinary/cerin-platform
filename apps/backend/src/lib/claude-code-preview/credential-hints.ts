import { providerName } from '@/lib/personal-credentials/exchange'
import { isComposioPersonalProvider } from '@/models'

import type { PersonalCredentialProvider } from '@/models/personal-credentials'

type SetupScript = {
  /** Arguments after `$TEAM <id>`. */
  extraArgs?: string
  /** Shell to run after the script, e.g. sourcing the env file it wrote. */
  after?: string
  /** The script prints exports instead of writing a file. */
  sourced?: boolean
  note?: string
}

const SETUP_SCRIPTS: Record<string, SetupScript> = {
  linode: {},
  hetzner: {},
  tencent: { extraArgs: '[region]' },
  aliyun: { extraArgs: '[region]' },
  volcengine: { extraArgs: '[region]', after: 'source ~/.volc/credentials.env' },
  azure: { sourced: true },
  huawei: {
    extraArgs: '[region]',
    after: 'source ~/.huawei/credentials.env',
    note: 'call APIs with skills/huawei/scripts/hw-api.py (there is no Huawei CLI)',
  },
  posthog: { after: 'source ~/.posthog/cerin.env' },
  plaud: { after: 'source ~/.plaud/cerin.env' },
}

export function setupHint(skill: string, args: string, script: SetupScript = {}): string {
  const run = `bash skills/${skill}/scripts/setup-credentials.sh $TEAM ${args}`
  const command = script.sourced ? `source <(${run})` : run
  const steps = [script.after ? `${command} && ${script.after}` : command, script.note]

  return `Use the ${skill} skill: ${steps.filter(Boolean).join(', then ')}; see skills/${skill}/SKILL.md.`
}

/** The hint for an account vended by `<provider>-accounts/:id/credentials`, if its skill has a setup script. */
export function vendedAccountHint(provider: string, id: string): string | undefined {
  const script = SETUP_SCRIPTS[provider]

  if (!script) return undefined

  return setupHint(provider, [id, script.extraArgs].filter(Boolean).join(' '), script)
}

/** Listing details for a binding whose skill fetches `<collection>/:id/credentials`. */
export function vended<T>(provider: string, collection: string, labelOf: (item: T) => string) {
  return (item: T, id: string) => ({
    label: labelOf(item),
    credentialPath: `${collection}/${id}/credentials`,
    hint: vendedAccountHint(provider, id),
  })
}

function personalSetupHint(provider: PersonalCredentialProvider): string {
  if (provider === 'github') return setupHint('github', 'personal')

  return setupHint('google-workspace', provider, { after: `source ~/.google/${provider}.env` })
}

/** How the agent lists and sets up one of the member's own Personal Credentials. */
export function personalCredentialDetails(c: {
  id: string
  provider: PersonalCredentialProvider
  login: string | null
}) {
  const label = `${c.login ?? providerName(c.provider)} (your own ${providerName(c.provider)})`

  if (isComposioPersonalProvider(c.provider)) {
    return {
      label,
      usage: `No raw token to fetch; discover tools with GET /teams/$TEAM/composio/tools?providerId=${encodeURIComponent(c.provider)} and run them with POST /teams/$TEAM/composio/execute via skills/composio.`,
      hint: `Use the composio skill (skills/composio/SKILL.md): list tools with \`bash skills/composio/scripts/tools.sh $TEAM ${c.provider} [query]\`, then run one with \`bash skills/composio/scripts/execute.sh $TEAM <TOOL_SLUG> '<arguments JSON>'\`. If multiple accounts are connected for this service, omit COMPOSIO_CONNECTION_ID first — a 409 personal_credential_account_required response lists the available account connectionIds — ask the user which account to use, then pass COMPOSIO_CONNECTION_ID=<accountId>.`,
    }
  }

  return {
    label,
    credentialPath: `personal-credentials/${c.provider}/token`,
    hint: `${personalSetupHint(c.provider)} This account's connectionId is ${c.id}: pass it when several accounts are connected, and ask which one when the request does not say.`,
  }
}
