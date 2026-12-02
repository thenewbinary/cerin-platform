import { useState } from 'react'

import { CloudLogo } from '../../components/CloudLogo'
import { DatabaseEngineGlyph } from '../../components/DatabaseEngineIcon'
import { LinearMark } from '../../components/LinearMark'

import {
  NATIVE_TOOLKIT_ICON_KEYS,
  resolveConnectorLogoSrc,
  toolkitSlugOf,
} from './connectorLogoUrl'

import type { AddIntegrationKey } from '../addIntegrationCatalog'

export function CatalogLogo({
  provider,
  size = 20,
}: {
  provider: AddIntegrationKey
  size?: number
}) {
  if (provider === 'linear') return <LinearMark size={size} />
  if (provider === 'mongodb') {
    return <DatabaseEngineGlyph engine="mongodb" className={size < 20 ? 'h-4 w-4' : 'h-5 w-5'} />
  }

  return <CloudLogo provider={provider} size={size} />
}

type LocalMark = Parameters<typeof CloudLogo>[0]['provider']

// Marks bundled in the app. A few CloudLogo entries still come from a CDN; those are left out so a
// catalog service prefers the backend-cached Composio logo or a local mark over third-party CDNs.
const LOCAL_MARKS = new Set<string>([
  'aws',
  'gcp',
  'cloudflare',
  'linode',
  'hetzner',
  'betterstack',
  'uptime-kuma',
  'jira',
  'asana',
  'sentry',
  'posthog',
  'plaud',
  'tailscale',
  'grafana',
  'github',
  'gitlab',
  'linear',
  'gmail',
  'google-drive',
  'google-calendar',
  'zeabur',
  'vanta',
  'secureframe',
  'sonarqube',
  'notion',
  'instabox',
  'tencent',
  'aliyun',
  'volcengine',
  'azure',
  'slack',
  'lark',
  'mongodb',
])

/**
 * A service's mark: a bundled local icon when its key is known, otherwise the backend-cached
 * Composio connector logo, falling back to a neutral tile with its initial when unavailable.
 */
export function ServiceMark({
  iconKey,
  logoUrl,
  toolkit,
  provider,
  name,
  size = 20,
}: {
  iconKey?: string | null
  logoUrl?: string | null
  toolkit?: string | null
  provider?: string | null
  name: string
  size?: number
}) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null)
  const slug = toolkitSlugOf(toolkit, provider)
  const resolvedIconKey = iconKey ?? (slug ? (NATIVE_TOOLKIT_ICON_KEYS[slug] ?? null) : null)

  if (resolvedIconKey === 'linear') return <LinearMark size={size} />
  if (resolvedIconKey && LOCAL_MARKS.has(resolvedIconKey)) {
    return <CloudLogo provider={resolvedIconKey as LocalMark} size={size} />
  }

  const src = resolveConnectorLogoSrc({ logoUrl, toolkit, provider })

  if (src && failedSrc !== src) {
    return (
      <img
        src={src}
        alt=""
        aria-hidden="true"
        width={size}
        height={size}
        loading="lazy"
        decoding="async"
        className="flex-none rounded-[4px] object-contain"
        style={{ width: size, height: size }}
        onError={() => setFailedSrc(src)}
      />
    )
  }

  const initial = Array.from(name.trim())[0]?.toUpperCase() ?? '?'

  return (
    <span
      aria-hidden="true"
      className="flex flex-none items-center justify-center rounded-[5px] bg-surface-sunken font-semibold leading-none text-secondary"
      style={{ width: size, height: size, fontSize: Math.round(size * 0.55) }}
    >
      {initial}
    </span>
  )
}
