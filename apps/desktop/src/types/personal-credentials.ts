/** Google grants are per team and have no team binding to act as the member. */
export const GOOGLE_PROVIDERS = ['gmail', 'google-drive', 'google-calendar'] as const

/**
 * The Personal Credentials Desktop has always known by name. Linear stays here: the backend's
 * generic catalog does not list it, but existing Linear connections keep working as before.
 */
export const PERSONAL_CREDENTIAL_PROVIDERS = ['github', 'linear', ...GOOGLE_PROVIDERS] as const

export type NativePersonalProvider = (typeof PERSONAL_CREDENTIAL_PROVIDERS)[number]

/** A personal connection made through the business catalog: `composio:<toolkit>`. */
export type ComposioProviderId = `composio:${string}`

/** Every Personal Credential, as `personalCredentialIds` and a question's `credentials` name it. */
export type PersonalCredentialProvider = NativePersonalProvider | ComposioProviderId

// Mirrors the backend's provider check: a lowercase toolkit slug after the exact namespace. Dots,
// slashes, percent signs and uppercase never pass, so a decoded deep link cannot smuggle a path.
const COMPOSIO_PROVIDER = /^composio:[a-z0-9_-]{1,100}$/

export function isNativePersonalProvider(value: unknown): value is NativePersonalProvider {
  return (PERSONAL_CREDENTIAL_PROVIDERS as readonly unknown[]).includes(value)
}

export function isComposioProvider(value: unknown): value is ComposioProviderId {
  return typeof value === 'string' && COMPOSIO_PROVIDER.test(value)
}

export function isPersonalCredentialProvider(value: unknown): value is PersonalCredentialProvider {
  return isNativePersonalProvider(value) || isComposioProvider(value)
}

export const isGoogle = (provider: PersonalCredentialProvider) =>
  (GOOGLE_PROVIDERS as readonly string[]).includes(provider)

/** Google and catalog connections belong to one team; GitHub and Linear follow the member. */
export const isTeamScopedProvider = (provider: PersonalCredentialProvider) =>
  isGoogle(provider) || isComposioProvider(provider)

export type PersonalCredential = {
  /** The connection's own id: a member can connect several accounts of one provider. */
  id: string
  provider: PersonalCredentialProvider
  /** A safe account label. null: connected, but the service did not say as whom. */
  login: string | null
  workspaceName?: string | null
  /** Google and catalog connections: the team the grant belongs to. */
  teamId?: string | null
  connectedAt: string
  /** Catalog connections: the service's display name. */
  name?: string
  /** Catalog connections: the exact catalog toolkit, used only to match a Cerin service. */
  toolkit?: string | null
  /** Older backends omit it, and `unknown` is unchecked; neither is shown as a warning. */
  status?: 'active' | 'needs_attention' | 'unknown'
}

/** Outcome of a cerin://personal-credential deep link, claimed by the main process. */
export type PersonalCredentialDeepLinkPayload = {
  provider: PersonalCredentialProvider
  /** Set once the claim succeeded, even when the service gave no account label. */
  completed?: boolean
  login?: string | null
  /** The team of the claimed connection, when it has one. */
  teamId?: string | null
  /** The attempt this return answers; the renderer received it when it started the attempt. */
  state?: string
  error?: string
}
