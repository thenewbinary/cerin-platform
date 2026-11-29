import { config } from '@/config'
import { AppError } from '@/lib/errors'

export async function composioRequest<T>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(`${config.byos.composio.apiBaseUrl}${path}`, {
    method,
    headers: { 'x-api-key': config.byos.composio.apiKey ?? '', 'Content-Type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    redirect: 'error',
    signal: AbortSignal.timeout(30_000),
  })
  const json = (await res.json().catch(() => ({}))) as T & { error?: { message?: string } }

  if (!res.ok) {
    // A 4xx is the caller's request being refused (an unknown tool, a bad argument): hand it back
    // as that status, with Composio's reason, so the agent can correct itself instead of retrying.
    // 401/403 mean our own Composio key is refused, which is ours to fix, so they stay a 502 with
    // no upstream text; 429 keeps its status and generic text.
    const refused =
      res.status >= 400 && res.status < 500 && res.status !== 401 && res.status !== 403
    const reason =
      refused && res.status !== 429 && json.error?.message ? `: ${json.error.message}` : ''

    throw new AppError(
      refused ? (res.status as 400) : 502,
      res.status === 429 ? 'composio_rate_limited' : 'composio_request_failed',
      `Composio request failed (HTTP ${String(res.status)})${reason}`,
      { upstreamStatus: res.status },
    )
  }

  return json
}

type AuthConfig = { id: string; created_at?: string; auth_scheme?: string }

export type ComposioAuthConfigRecord = AuthConfig & {
  auth_scheme?: string
  is_composio_managed?: boolean
  status?: string
  toolkit?: { slug?: string }
}

export type ComposioGenericAuthMode = 'managed_oauth' | 'hosted_api_key' | 'dcr_oauth'
type ComposioGenericAuthScheme = 'OAUTH1' | 'OAUTH2' | 'API_KEY' | 'DCR_OAUTH'

export type ExactComposioAuthConfig =
  | {
      status: 'ready'
      id: string
      scheme: ComposioGenericAuthScheme
      mode: ComposioGenericAuthMode
    }
  | {
      status: 'needs_setup'
      reason: 'auth_config_ambiguous' | 'auth_config_missing' | 'auth_mode_unsupported'
    }

export async function listComposioAuthConfigs(
  toolkitSlug: string,
): Promise<ComposioAuthConfigRecord[]> {
  const res = await composioRequest<{ items: ComposioAuthConfigRecord[] }>(
    'GET',
    `/auth_configs?toolkit_slug=${encodeURIComponent(toolkitSlug)}&limit=200`,
  )

  return res.items.filter(
    (config) =>
      config.status === 'ENABLED' && (!config.toolkit?.slug || config.toolkit.slug === toolkitSlug),
  )
}

function matchingSchemes(
  configs: ComposioAuthConfigRecord[],
  mode: ComposioGenericAuthMode,
): (ComposioAuthConfigRecord & { auth_scheme: ComposioGenericAuthScheme })[] {
  return configs.filter((config) => {
    if (mode === 'managed_oauth')
      return (
        config.is_composio_managed === true &&
        (config.auth_scheme === 'OAUTH1' || config.auth_scheme === 'OAUTH2')
      )
    if (mode === 'hosted_api_key')
      return config.is_composio_managed === false && config.auth_scheme === 'API_KEY'

    return config.is_composio_managed === false && config.auth_scheme === 'DCR_OAUTH'
  }) as (ComposioAuthConfigRecord & {
    auth_scheme: ComposioGenericAuthScheme
  })[]
}

function exact(
  config: ComposioAuthConfigRecord,
  mode: ComposioGenericAuthMode,
): ExactComposioAuthConfig {
  return {
    status: 'ready',
    id: config.id,
    scheme: config.auth_scheme as ComposioGenericAuthScheme,
    mode,
  }
}

/**
 * Generic Composio connections pin one enabled config. Catalog reads call this
 * without creation. An explicit start may create a managed OAuth or hosted
 * API-key config, then must settle on exactly one candidate.
 */
export async function resolveExactComposioAuthConfig(args: {
  toolkitSlug: string
  mode: ComposioGenericAuthMode
  createIfMissing?: boolean
}): Promise<ExactComposioAuthConfig> {
  const initial = matchingSchemes(await listComposioAuthConfigs(args.toolkitSlug), args.mode)

  if (initial.length === 1) return exact(initial[0]!, args.mode)
  if (initial.length > 1) return { status: 'needs_setup', reason: 'auth_config_ambiguous' }

  if (!args.createIfMissing || args.mode === 'dcr_oauth') {
    return { status: 'needs_setup', reason: 'auth_config_missing' }
  }

  await composioRequest('POST', '/auth_configs', {
    toolkit: { slug: args.toolkitSlug },
    auth_config:
      args.mode === 'hosted_api_key'
        ? {
            type: 'use_custom_auth',
            authScheme: 'API_KEY',
            credentials: {},
          }
        : { type: 'use_composio_managed_auth' },
  })
  const created = matchingSchemes(await listComposioAuthConfigs(args.toolkitSlug), args.mode)

  if (created.length === 1) return exact(created[0]!, args.mode)

  return {
    status: 'needs_setup',
    reason: created.length > 1 ? 'auth_config_ambiguous' : 'auth_config_missing',
  }
}

/** Managed = Composio's own OAuth app; apiKey = our custom API_KEY config (Cloudflare). */
export type ComposioAuthConfigKind = 'managed' | 'apiKey'

const oldest = (items: AuthConfig[]) =>
  items.toSorted(
    (a, b) => (a.created_at ?? '').localeCompare(b.created_at ?? '') || a.id.localeCompare(b.id),
  )[0]?.id

async function resolveAuthConfigId(
  toolkitSlug: string,
  kind: ComposioAuthConfigKind,
): Promise<string> {
  const list = () =>
    composioRequest<{ items: AuthConfig[] }>(
      'GET',
      `/auth_configs?toolkit_slug=${encodeURIComponent(toolkitSlug)}&is_composio_managed=${kind === 'managed' ? 'true' : 'false'}&limit=200`,
    ).then((res) =>
      oldest(kind === 'apiKey' ? res.items.filter((c) => c.auth_scheme === 'API_KEY') : res.items),
    )
  const existing = await list()

  if (existing) return existing
  await composioRequest('POST', '/auth_configs', {
    toolkit: { slug: toolkitSlug },
    auth_config:
      kind === 'apiKey'
        ? // The user pastes their provider API token on the hosted Connect Link page;
          // no credential of theirs is ever configured here.
          { type: 'use_custom_auth', authScheme: 'API_KEY', credentials: {} }
        : { type: 'use_composio_managed_auth' },
  })
  // Another process may have created one at the same moment: every process settles on the oldest.
  const created = await list()

  if (!created) {
    throw new AppError(502, 'composio_request_failed', 'Composio returned no auth config')
  }

  return created
}

const authConfigIds = new Map<string, Promise<string>>()

/**
 * The project's Composio-managed auth config for a toolkit: the oldest one,
 * created when there is none. Every connection is made and checked against it.
 * For an API-key toolkit (Cloudflare) it is instead the oldest non-managed
 * API_KEY config, since Composio has no managed app for those.
 */
export function composioAuthConfigId(
  toolkitSlug: string,
  kind: ComposioAuthConfigKind = 'managed',
): Promise<string> {
  const key = `${kind}:${toolkitSlug}`
  let id = authConfigIds.get(key)

  if (!id) {
    id = resolveAuthConfigId(toolkitSlug, kind)
    id.catch(() => authConfigIds.delete(key))
    authConfigIds.set(key, id)
  }

  return id
}
