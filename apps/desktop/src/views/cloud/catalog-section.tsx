import { Button } from '../../components/ui/button'
import { t } from '../../i18n'

import { BusinessRow } from './business-catalog-rows'

import type { CatalogPages } from './business-catalog-hooks'
import type { ConnectorCatalogItem } from '../../types/business-connectors'
import type { ReactNode } from 'react'

/** Retry for one failed read, kept in the region that failed. */
export function RetryRow({ onRetry, busy }: { onRetry: () => void; busy: boolean }) {
  return (
    <div className="flex items-center gap-2 px-2 py-2">
      <Button variant="secondary" size="sm" disabled={busy} onClick={onRetry}>
        {t('Retry')}
      </Button>
    </div>
  )
}

/** Load more while the server has another page, or Retry when the last read of it failed. */
export function MorePages({ pages }: { pages: CatalogPages }) {
  const { query } = pages

  if (query.isFetchNextPageError) {
    return <RetryRow busy={query.isFetchingNextPage} onRetry={() => void query.fetchNextPage()} />
  }
  if (!query.hasNextPage) return null

  return (
    <div className="px-2 pt-1">
      <Button
        variant="ghost"
        size="sm"
        disabled={query.isFetchingNextPage}
        onClick={() => void query.fetchNextPage()}
      >
        {query.isFetchingNextPage ? t('Loading…') : t('Load more')}
      </Button>
    </div>
  )
}

/** A restrained live status for loading and search progress. */
export function Status({ text }: { text: string | null }) {
  return (
    <p role="status" aria-live="polite" className="min-h-0 px-2 text-[12px] text-tertiary">
      {text}
    </p>
  )
}

/**
 * One catalog section: Cerin's own connectors and the catalog's services for the same kind of
 * work, under one heading and in one grid, so where a service comes from never shows.
 */
export function CatalogSection({
  teamId,
  title,
  native,
  entries = [],
  onOpen,
  listId,
  children,
}: {
  teamId: string
  title: string
  /** Cerin's own rows, first in the grid. */
  native?: ReactNode
  entries?: readonly ConnectorCatalogItem[]
  onOpen: (entry: ConnectorCatalogItem) => void
  listId?: string
  /** Status, Retry and Show all, under the grid. */
  children?: ReactNode
}) {
  return (
    <section>
      <h2 className="mb-1.5 border-b border-line-control/55 pb-2.5 text-[13px] font-medium text-main">
        {title}
      </h2>
      <div id={listId} className="-mx-2 grid grid-cols-1 gap-x-5 gap-y-0.5 sm:grid-cols-2">
        {native}
        {entries.map((entry) => (
          <BusinessRow key={entry.providerId} teamId={teamId} entry={entry} onOpen={onOpen} />
        ))}
      </div>
      {children}
    </section>
  )
}
