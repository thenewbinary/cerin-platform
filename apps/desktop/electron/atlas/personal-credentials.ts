import { call } from './client'

import type {
  BusinessConnectorCatalogPage,
  BusinessConnectorCatalogQuery,
  ConnectorToolPage,
} from '../../src/types/business-connectors'
import type { PersonalCredential, PersonalCredentialProvider } from '../../src/types/team'

// A catalog id carries `composio:`; encode it once where it becomes a path segment.
const segment = (provider: PersonalCredentialProvider) => encodeURIComponent(provider)

// The signed-in member's own GitHub / Linear grants — user-scoped, not team-scoped.
export async function listPersonalCredentials(): Promise<PersonalCredential[]> {
  const res = await call<{ credentials: PersonalCredential[] }>('GET', '/personal-credentials')

  return res.credentials
}

// Gmail / Google Drive connect through a team's own Google OAuth client.
export function startPersonalCredential(
  provider: PersonalCredentialProvider,
  teamId?: string,
): Promise<{ authorizeUrl: string; state: string }> {
  return call(
    'POST',
    `/personal-credentials/${segment(provider)}/start`,
    teamId ? { teamId } : undefined,
    {
      retry: false,
    },
  )
}

/** The team's own client, and whether members can connect through Composio without one. */
export async function getTeamGoogleClient(
  teamId: string,
): Promise<{ clientId: string | null; composio: boolean }> {
  const res = await call<{ clientId: string | null; composio?: boolean }>(
    'GET',
    `/teams/${teamId}/google-oauth-client`,
  )

  return { clientId: res.clientId, composio: res.composio ?? false }
}

export async function setTeamGoogleClient(
  teamId: string,
  clientId: string,
  clientSecret: string,
): Promise<void> {
  await call(
    'PUT',
    `/teams/${teamId}/google-oauth-client`,
    { clientId, clientSecret },
    {
      retry: false,
    },
  )
}

export async function deleteTeamGoogleClient(teamId: string): Promise<void> {
  await call('DELETE', `/teams/${teamId}/google-oauth-client`, undefined, { retry: false })
}

export async function deletePersonalCredential(
  provider: PersonalCredentialProvider,
  teamId?: string,
  connectionId?: string,
): Promise<void> {
  const params = new URLSearchParams()

  if (teamId) params.set('teamId', teamId)
  if (connectionId) params.set('connectionId', connectionId)
  const query = params.size ? `?${params.toString()}` : ''

  await call('DELETE', `/personal-credentials/${segment(provider)}${query}`, undefined, {
    retry: false,
  })
}

export function completePersonalCredential(
  provider: PersonalCredentialProvider,
  state: string,
  code: string,
): Promise<PersonalCredential> {
  return call(
    'POST',
    `/personal-credentials/${segment(provider)}/complete`,
    { state, code },
    { retry: false },
  )
}

/** One page of the team's business connector catalog; the server searches and pages it. */
export function listConnectorCatalog(
  teamId: string,
  query: BusinessConnectorCatalogQuery,
): Promise<BusinessConnectorCatalogPage> {
  const params = new URLSearchParams()

  if (query.q) params.set('q', query.q)
  if (query.scope) params.set('scope', query.scope)
  if (query.group) params.set('group', query.group)
  if (query.limit) params.set('limit', String(query.limit))
  if (query.cursor) params.set('cursor', query.cursor)
  const search = params.size ? `?${params.toString()}` : ''

  return call('GET', `/teams/${teamId}/connectors/catalog${search}`)
}

/** One page of a catalog service's tools, read only when someone asks to see them. */
export function listConnectorTools(
  teamId: string,
  provider: PersonalCredentialProvider,
  cursor?: string,
): Promise<ConnectorToolPage> {
  const params = new URLSearchParams({ limit: '20' })

  if (cursor) params.set('cursor', cursor)

  return call(
    'GET',
    `/teams/${teamId}/connectors/catalog/${segment(provider)}/tools?${params.toString()}`,
  )
}
