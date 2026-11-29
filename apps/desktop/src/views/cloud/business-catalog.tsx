import { useId } from 'react'

import { Button } from '../../components/ui/button'
import { t } from '../../i18n'
import { BUSINESS_GROUP_IDS } from '../../types/business-connectors'

import { useCatalogPages } from './business-catalog-hooks'
import { groupLabel, groupOf, previewOf } from './business-catalog-model'
import { BusinessRow } from './business-catalog-rows'

import type { CatalogPages } from './business-catalog-hooks'
import type {
  BusinessGroupId,
  CatalogScope,
  ConnectorCatalogItem,
} from '../../types/business-connectors'

/** Retry for one failed read, kept in the region that failed. */
function RetryRow({ onRetry, busy }: { onRetry: () => void; busy: boolean }) {
  return (
    <div className="flex items-center gap-2 px-2 py-2">
      <Button variant="secondary" size="sm" disabled={busy} onClick={onRetry}>
        {t('Retry')}
      </Button>
    </div>
  )
}

/** Load more while the server has another page, or Retry when the last read of it failed. */
function MorePages({ pages }: { pages: CatalogPages }) {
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

function Rows({
  teamId,
  entries,
  onOpen,
  id,
}: {
  teamId: string
  entries: ConnectorCatalogItem[]
  onOpen: (entry: ConnectorCatalogItem) => void
  id?: string
}) {
  return (
    <div id={id} className="-mx-2 grid grid-cols-1 gap-x-5 gap-y-0.5 sm:grid-cols-2">
      {entries.map((entry) => (
        <BusinessRow key={entry.providerId} teamId={teamId} entry={entry} onOpen={onOpen} />
      ))}
    </div>
  )
}

function SectionHeading({ children }: { children: string }) {
  return (
    <h2 className="mb-1.5 border-b border-line-control/55 pb-2.5 text-[13px] font-medium text-main">
      {children}
    </h2>
  )
}

/** A restrained live status for loading and search progress. */
function Status({ text }: { text: string | null }) {
  return (
    <p role="status" aria-live="polite" className="min-h-0 px-2 text-[12px] text-tertiary">
      {text}
    </p>
  )
}

/**
 * The default business view: one section per business group the server has, each previewing a
 * few ready services. Show all reads that group's own pages; a group with only services that
 * still need setup keeps its section so they stay reachable.
 */
export function BusinessGroups({
  teamId,
  browse,
  hidden,
  expanded,
  onExpandedChange,
  onOpen,
}: {
  teamId: string
  browse: CatalogPages
  /** Services already shown as a Cerin connector on this page. */
  hidden: (entry: ConnectorCatalogItem) => boolean
  expanded: ReadonlySet<BusinessGroupId>
  onExpandedChange: (group: BusinessGroupId, open: boolean) => void
  onOpen: (entry: ConnectorCatalogItem) => void
}) {
  const { query, first } = browse

  if (browse.unsupported || (first && !first.enabled)) return null
  if (query.isPending) return <Status text={t('Loading…')} />
  if (query.isError && !first) {
    return <RetryRow busy={query.isFetching} onRetry={() => void query.refetch()} />
  }
  const counts = new Map<BusinessGroupId, number>()

  for (const facet of first?.groups ?? []) {
    const group = groupOf({ group: facet.id })

    counts.set(group, (counts.get(group) ?? 0) + facet.count)
  }
  const entries = browse.entries.filter((entry) => !hidden(entry))

  return (
    <>
      {first?.stale && (
        <div className="flex items-center gap-2 text-[12px] text-tertiary">
          <span>{t('This list might be out of date.')}</span>
          <Button
            variant="ghost"
            size="sm"
            disabled={query.isFetching}
            onClick={() => void query.refetch()}
          >
            {t('Retry')}
          </Button>
        </div>
      )}
      {BUSINESS_GROUP_IDS.filter(
        (group) =>
          (counts.get(group) ?? 0) > 0 || entries.some((entry) => groupOf(entry) === group),
      ).map((group) => (
        <BusinessGroupSection
          key={group}
          teamId={teamId}
          group={group}
          count={counts.get(group) ?? 0}
          loaded={entries.filter((entry) => groupOf(entry) === group)}
          hidden={hidden}
          open={expanded.has(group)}
          onOpenChange={(open) => onExpandedChange(group, open)}
          onOpen={onOpen}
        />
      ))}
    </>
  )
}

function BusinessGroupSection({
  teamId,
  group,
  count,
  loaded,
  hidden,
  open,
  onOpenChange,
  onOpen,
}: {
  teamId: string
  group: BusinessGroupId
  count: number
  loaded: ConnectorCatalogItem[]
  hidden: (entry: ConnectorCatalogItem) => boolean
  open: boolean
  onOpenChange: (open: boolean) => void
  onOpen: (entry: ConnectorCatalogItem) => void
}) {
  const listId = useId()
  // The first page of the whole catalog may carry nothing for this group although the server
  // counts some. Then the group's own first page (one bounded read, the same one Show all uses)
  // gives its preview, so no section stands with a heading and no rows.
  const needsOwnPage = loaded.length === 0 && count > 0
  const more = useCatalogPages(
    teamId,
    { q: '', scope: 'business', group },
    open || needsOwnPage,
    open,
  )
  const own = more.query.data ? more.entries.filter((entry) => !hidden(entry)) : []
  const source = loaded.length > 0 ? loaded : own
  const preview = previewOf(source)
  const shown = open ? (more.query.data ? own : loaded) : preview
  // The facet counts catalog records, so it only decides whether more exist, never a number shown.
  const hasMore = open || count > preview.length || source.length > preview.length
  const reading = open || (needsOwnPage && shown.length === 0)

  return (
    <section>
      <SectionHeading>{groupLabel(group)}</SectionHeading>
      <Rows teamId={teamId} entries={shown} onOpen={onOpen} id={listId} />
      {reading && more.query.isPending && <Status text={t('Loading…')} />}
      {reading && more.query.isError && !more.query.data && (
        <RetryRow busy={more.query.isFetching} onRetry={() => void more.query.refetch()} />
      )}
      {open && more.query.data && <MorePages pages={more} />}
      {hasMore && (
        <div className="px-0 pt-1">
          <Button
            variant="ghost"
            size="sm"
            aria-expanded={open}
            aria-controls={listId}
            onClick={() => onOpenChange(!open)}
          >
            {open ? t('Show less') : t('Show all')}
          </Button>
        </div>
      )}
    </section>
  )
}

/**
 * Search results, or All integrations: the server's matches page by page. While a search is
 * still running or failed, nothing claims there are no matches.
 */
export function BusinessResults({
  teamId,
  results,
  scope,
  pending,
  hidden,
  onOpen,
}: {
  teamId: string
  results: CatalogPages
  scope: CatalogScope
  /** The typed search has not reached the server yet. */
  pending: boolean
  hidden: (entry: ConnectorCatalogItem) => boolean
  onOpen: (entry: ConnectorCatalogItem) => void
}) {
  const { query, first } = results

  if (results.unsupported || (first && !first.enabled)) return null
  const entries = results.entries.filter((entry) => !hidden(entry))
  const loading = pending || query.isPending || (query.isFetching && !query.isFetchingNextPage)
  const failed = !loading && query.isError && !query.data

  // Nothing found: the page's own "no matches" line speaks for the whole search.
  if (!loading && !failed && entries.length === 0 && !query.hasNextPage) return null

  return (
    <section>
      <SectionHeading>
        {scope === 'all' ? t('All integrations') : t('Business tools')}
      </SectionHeading>
      <Rows teamId={teamId} entries={entries} onOpen={onOpen} />
      <Status text={loading ? t('Searching…') : null} />
      {failed && <RetryRow busy={query.isFetching} onRetry={() => void query.refetch()} />}
      {!pending && query.data && <MorePages pages={results} />}
    </section>
  )
}
