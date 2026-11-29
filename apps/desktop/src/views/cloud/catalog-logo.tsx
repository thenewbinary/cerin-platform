import { CloudLogo } from '../../components/CloudLogo'
import { DatabaseEngineGlyph } from '../../components/DatabaseEngineIcon'
import { LinearMark } from '../../components/LinearMark'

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
// catalog service never depends on a remote image.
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
 * A service's mark: the bundled one when its key is known, otherwise a neutral tile with its
 * initial. Never a remote image, so a service stays recognisable offline.
 */
export function ServiceMark({
  iconKey,
  name,
  size = 20,
}: {
  iconKey: string | null | undefined
  name: string
  size?: number
}) {
  if (iconKey === 'linear') return <LinearMark size={size} />
  if (iconKey && LOCAL_MARKS.has(iconKey)) {
    return <CloudLogo provider={iconKey as LocalMark} size={size} />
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
