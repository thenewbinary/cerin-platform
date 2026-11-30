import { infiniteQueryOptions, queryOptions } from '@tanstack/react-query'

import { isRouteMissing } from '../../api/errors.ts'
import { api } from '../../api.ts'

import { retryRead } from './client.ts'
import { queryKeys } from './keys.ts'

import type {
  BusinessConnectorCatalogPage,
  BusinessConnectorCatalogQuery,
  BusinessGroupId,
  CatalogScope,
  ConnectorToolPage,
} from '../../types/business-connectors.ts'
import type { PersonalCredential, PersonalCredentialProvider } from '../../types.ts'

/** The longest search the server accepts. */
export const CATALOG_QUERY_MAX = 80

/** One server page: enough for a few previews, never the whole catalog. */
export const CATALOG_PAGE_LIMIT = 24

/** The member's own accounts. A failed read stays an error; it never reads as "none connected". */
export const personalCredentialsQuery = (
  teamId: string,
  read: () => Promise<PersonalCredential[]> = () => api.atlasListPersonalCredentials(),
) =>
  queryOptions({
    queryKey: queryKeys.personalCredentials(teamId),
    queryFn: read,
    staleTime: 30_000,
  })

/** Whether this team can connect Google accounts: its own OAuth client, or the shared one. */
export const teamGoogleClientQuery = (teamId: string) =>
  queryOptions({
    queryKey: queryKeys.teamGoogleClient(teamId),
    queryFn: () => api.atlasGetTeamGoogleClient(teamId),
    staleTime: 60_000,
  })

/** Which team connections the viewer owns or shares. */
export const teamConnectorSharingQuery = (teamId: string, rows = '') =>
  queryOptions({
    queryKey: queryKeys.teamConnectorSharing(teamId, rows),
    queryFn: () => api.atlasListTeamConnectors(teamId),
  })

/** The team itself, for a service detail that needs its settings. */
export const teamRecordQuery = (teamId: string) =>
  queryOptions({
    queryKey: queryKeys.teamRecord(teamId),
    queryFn: async () => {
      const team = (await api.atlasListTeams()).find((item) => item.id === teamId)

      if (!team) throw new Error('Team is unavailable')

      return team
    },
    staleTime: 60_000,
  })

export type CatalogRequest = { q: string; scope: CatalogScope; group: BusinessGroupId | null }

type ReadCatalog = (
  teamId: string,
  query: BusinessConnectorCatalogQuery,
) => Promise<BusinessConnectorCatalogPage>

/** An older backend has no catalog: nothing to retry, and no reason to call the catalog empty. */
export function retryCatalogRead(failures: number, error: unknown): boolean {
  return !isRouteMissing(error) && retryRead(failures, error)
}

/**
 * One page sequence of the catalog for a search, scope and group. Only the first page is read on
 * its own; every further page waits for someone to ask for it.
 */
export const connectorCatalogQuery = (
  teamId: string,
  request: CatalogRequest,
  read: ReadCatalog = (id, query) => api.atlasListConnectorCatalog(id, query),
) =>
  infiniteQueryOptions({
    queryKey: queryKeys.connectorCatalogPages(
      teamId,
      request.q,
      request.scope,
      request.group ?? '',
    ),
    queryFn: ({ pageParam }) =>
      read(teamId, {
        ...(request.q ? { q: request.q.slice(0, CATALOG_QUERY_MAX) } : {}),
        scope: request.scope,
        ...(request.group ? { group: request.group } : {}),
        limit: CATALOG_PAGE_LIMIT,
        ...(pageParam ? { cursor: pageParam } : {}),
      }),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor ?? null,
    staleTime: 5 * 60_000,
    retry: retryCatalogRead,
  })

/** A service's tools, page by page, read only once its detail asks to show them. */
export const connectorToolsQuery = (
  teamId: string,
  provider: PersonalCredentialProvider,
  read: (
    teamId: string,
    provider: PersonalCredentialProvider,
    cursor?: string,
  ) => Promise<ConnectorToolPage> = (id, p, cursor) => api.atlasListConnectorTools(id, p, cursor),
) =>
  infiniteQueryOptions({
    queryKey: queryKeys.connectorTools(teamId, provider),
    queryFn: ({ pageParam }) => read(teamId, provider, pageParam ?? undefined),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor ?? null,
    staleTime: 5 * 60_000,
    retry: retryCatalogRead,
  })

/** Pages whose catalog revision changed mid-sequence cannot be stitched together. */
export function revisionsDiffer(pages: readonly BusinessConnectorCatalogPage[]): boolean {
  return pages.some((page) => page.revision !== pages[0]?.revision)
}
