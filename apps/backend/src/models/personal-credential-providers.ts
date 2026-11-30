// No imports: the API schemas read this list without loading the database.
export const NATIVE_PERSONAL_CREDENTIAL_PROVIDERS = [
  'github',
  'gmail',
  'google-drive',
  'google-calendar',
] as const

/** Retained name for existing imports of the legacy provider allowlist. */
export const PERSONAL_CREDENTIAL_PROVIDERS = NATIVE_PERSONAL_CREDENTIAL_PROVIDERS

export type NativePersonalCredentialProvider = (typeof NATIVE_PERSONAL_CREDENTIAL_PROVIDERS)[number]
export type ComposioPersonalCredentialProvider = `composio:${string}`
export type PersonalCredentialProvider =
  NativePersonalCredentialProvider | ComposioPersonalCredentialProvider

export const COMPOSIO_PROVIDER_PREFIX = 'composio:'

const TOOLKIT_SLUG = /^[a-z0-9_-]{1,100}$/u
const COMPOSIO_PROVIDER = /^composio:[a-z0-9_-]{1,100}$/u

export function isToolkitSlug(value: string): boolean {
  return TOOLKIT_SLUG.test(value)
}

export function isComposioPersonalProvider(
  value: string,
): value is ComposioPersonalCredentialProvider {
  return COMPOSIO_PROVIDER.test(value)
}

export function isNativePersonalProvider(value: string): value is NativePersonalCredentialProvider {
  return (NATIVE_PERSONAL_CREDENTIAL_PROVIDERS as readonly string[]).includes(value)
}

export function isPersonalCredentialProvider(value: string): value is PersonalCredentialProvider {
  return isNativePersonalProvider(value) || isComposioPersonalProvider(value)
}

export function composioProviderForToolkit(toolkit: string): ComposioPersonalCredentialProvider {
  if (!isToolkitSlug(toolkit)) throw new Error('Invalid Composio toolkit slug')

  return `composio:${toolkit}`
}

/**
 * Existing Google Personal Credentials have dedicated aliases and restrictive
 * policies. Generic catalog records canonicalize to these aliases so there is
 * no second identity that can bypass those guards.
 */
export const GOOGLE_TOOLKIT_TO_PROVIDER = {
  gmail: 'gmail',
  googledrive: 'google-drive',
  googlecalendar: 'google-calendar',
} as const satisfies Record<string, NativePersonalCredentialProvider>

export function personalProviderForToolkit(toolkit: string): PersonalCredentialProvider {
  if (toolkit in GOOGLE_TOOLKIT_TO_PROVIDER) {
    return GOOGLE_TOOLKIT_TO_PROVIDER[toolkit as keyof typeof GOOGLE_TOOLKIT_TO_PROVIDER]
  }

  return composioProviderForToolkit(toolkit)
}

export function toolkitForPersonalProvider(provider: string): string | null {
  if (provider === 'github') return 'github'
  if (provider === 'gmail') return 'gmail'
  if (provider === 'google-drive') return 'googledrive'
  if (provider === 'google-calendar') return 'googlecalendar'
  if (isComposioPersonalProvider(provider)) return provider.slice(COMPOSIO_PROVIDER_PREFIX.length)

  return null
}

export function isGenericGoogleProvider(provider: string): boolean {
  const toolkit = toolkitForPersonalProvider(provider)

  return (
    isComposioPersonalProvider(provider) &&
    toolkit !== null &&
    toolkit in GOOGLE_TOOLKIT_TO_PROVIDER
  )
}
