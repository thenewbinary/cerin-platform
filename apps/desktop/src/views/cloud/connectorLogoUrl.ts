import { isComposioProvider } from '../../types/personal-credentials.ts'

export const NATIVE_TOOLKIT_ICON_KEYS: Readonly<Record<string, string>> = {
  asana: 'asana',
  cloudflare: 'cloudflare',
  github: 'github',
  gitlab: 'gitlab',
  gmail: 'gmail',
  googledrive: 'google-drive',
  googlecalendar: 'google-calendar',
  jira: 'jira',
  lark: 'lark',
  linear: 'linear',
  notion: 'notion',
  notion_mcp: 'notion',
  sentry: 'sentry',
  slack: 'slack',
  slackbot: 'slack',
}

const TOOLKIT_SLUG = /^[a-z0-9_-]{1,100}$/
const CONNECTOR_LOGO_PATH = /^\/connector-logos\/[a-z0-9_-]{1,100}$/

export function toolkitSlugOf(toolkit?: string | null, provider?: string | null): string | null {
  if (toolkit && TOOLKIT_SLUG.test(toolkit)) return toolkit
  if (provider && isComposioProvider(provider)) return provider.slice('composio:'.length)

  return null
}

function backendOrigin(): string | null {
  if (typeof window === 'undefined') return null
  const apiUrlSync = (window as { api?: { apiUrlSync?: () => string } }).api?.apiUrlSync

  if (typeof apiUrlSync !== 'function') return null
  try {
    return new URL(apiUrlSync()).origin
  } catch {
    return null
  }
}

export function resolveConnectorLogoSrc({
  logoUrl,
  toolkit,
  provider,
}: {
  logoUrl?: string | null
  toolkit?: string | null
  provider?: string | null
}): string | null {
  // Explicit null from a catalog entry means Composio has no logo for this toolkit.
  if (logoUrl === null) return null

  const slug = toolkitSlugOf(toolkit, provider)
  let path: string | null = null

  if (typeof logoUrl === 'string' && CONNECTOR_LOGO_PATH.test(logoUrl)) {
    path = logoUrl
  } else if (logoUrl === undefined && slug) {
    path = `/connector-logos/${slug}`
  }

  if (!path) return null
  const origin = backendOrigin()

  return origin ? `${origin}${path}` : null
}
