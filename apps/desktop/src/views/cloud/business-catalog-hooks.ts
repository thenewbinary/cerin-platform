import { useInfiniteQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'

import { isRouteMissing } from '../../api/errors'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { connectorCatalogQuery, revisionsDiffer } from '../../lib/query/connectors'

import { entriesOf } from './business-catalog-model'

import type { CatalogRequest } from '../../lib/query/connectors'
import type { BusinessConnectorCatalogPage } from '../../types/business-connectors'

/** A typed value that settles once typing pauses, so each keystroke is not a server search. */
export function useDebouncedValue<T>(value: T, ms = 250): T {
  const [settled, setSettled] = useState(value)

  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), ms)

    return () => clearTimeout(timer)
  }, [value, ms])

  return settled
}

/**
 * One catalog page sequence. Only its first page loads on its own. A sequence whose revision
 * changed between pages restarts rather than stitching two catalogs together, and a failure is
 * announced once per failed read, never read as "no matches".
 */
export function useCatalogPages(
  teamId: string,
  request: CatalogRequest,
  enabled: boolean,
  explicit: boolean,
) {
  const queryClient = useQueryClient()
  const options = connectorCatalogQuery(teamId, request)
  const query = useInfiniteQuery({ ...options, enabled })
  const pages = query.data?.pages ?? []
  const toasted = useRef(0)

  useEffect(() => {
    if (revisionsDiffer(pages)) void queryClient.resetQueries({ queryKey: options.queryKey })
  }, [pages, queryClient, options.queryKey])

  const unsupported = query.isError && isRouteMissing(query.error)

  useEffect(() => {
    if (!query.isError || unsupported || toasted.current === query.errorUpdatedAt) return
    toasted.current = query.errorUpdatedAt
    // A background refresh that failed keeps the rows already shown; only say so when the
    // member asked for this read, and keep a retry beside the rows either way.
    if (query.data && !explicit) return
    toast.apiError(
      t('Could not load business connectors'),
      query.error,
      explicit ? { fallback: t('Please try again.') } : undefined,
    )
  }, [query.isError, query.errorUpdatedAt, query.error, query.data, unsupported, explicit])

  return {
    query,
    pages,
    entries: entriesOf(pages),
    first: pages[0] as BusinessConnectorCatalogPage | undefined,
    unsupported,
  }
}

export type CatalogPages = ReturnType<typeof useCatalogPages>
