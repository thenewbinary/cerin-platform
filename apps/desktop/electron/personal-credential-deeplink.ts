import { parseAtlasError } from '../src/api/errors.ts'
import { isPersonalCredentialProvider } from '../src/types/personal-credentials.ts'

import type {
  PersonalCredential,
  PersonalCredentialDeepLinkPayload,
  PersonalCredentialProvider,
} from '../src/types/team.ts'

type Complete = (
  provider: PersonalCredentialProvider,
  state: string,
  code: string,
) => Promise<PersonalCredential>

// cerin://personal-credential?provider=…&state=…&code=… (or &error=…). The
// backend only stages the grant; the member who started the flow claims it
// with the one-time code, so the code never leaves the main process.
const PROTOCOL = 'cerin:'
const HOST = 'personal-credential'

function parse(rawUrl: string): URL | null {
  try {
    const url = new URL(rawUrl)

    return url.protocol === PROTOCOL && url.hostname === HOST ? url : null
  } catch {
    return null
  }
}

export function isPersonalCredentialUrl(rawUrl: string): boolean {
  return parse(rawUrl) !== null
}

export function personalCredentialProviderOf(rawUrl: string): PersonalCredentialProvider | null {
  const provider = parse(rawUrl)?.searchParams.get('provider')

  // An exact native id or `composio:<toolkit>`; anything else (uppercase, dots, slashes, a
  // percent-encoded separator once decoded, an overlong value) is not ours to claim.
  return isPersonalCredentialProvider(provider) ? provider : null
}

export async function completePersonalCredentialUrl(
  rawUrl: string,
  complete: Complete,
): Promise<PersonalCredentialDeepLinkPayload | null> {
  const provider = personalCredentialProviderOf(rawUrl)
  const params = parse(rawUrl)?.searchParams

  if (!provider || !params) return null
  const error = params.get('error')
  const state = params.get('state')
  const code = params.get('code')

  // The state goes back to the renderer that started this attempt (it received it then), so the
  // outcome settles that attempt and no other. The code never leaves the main process.
  const attempt = state ? { state } : {}

  if (error) return { provider, error, ...attempt }
  if (!state || !code) return { provider, error: 'missing_code', ...attempt }
  try {
    const credential = await complete(provider, state, code)

    // A claim that returned is a success, whether or not the service named the account.
    return {
      provider,
      completed: true,
      login: credential.login ?? null,
      teamId: credential.teamId ?? null,
      state,
    }
  } catch (e) {
    return { provider, error: parseAtlasError(e).code ?? 'complete_failed', state }
  }
}
