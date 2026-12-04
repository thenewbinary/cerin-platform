import { useId } from 'react'

import { Button } from '../../components/ui/button'
import { t } from '../../i18n'
import { BUSINESS_GROUP_IDS } from '../../types/business-connectors'

import { useCatalogPages } from './business-catalog-hooks'
import { groupLabel, groupOf, previewOf } from './business-catalog-model'
import { CatalogSection, MorePages, RetryRow, Status } from './catalog-section'
import { entriesByGroup, mergeCatalogSections } from './catalog-sections-model'

import type { CatalogPages } from './business-catalog-hooks'
import type { CatalogSectionPlan } from './catalog-sections-model'
import type { VisibleCategory } from './native-catalog-sections'
import type { BusinessGroupId, ConnectorCatalogItem } from '../../types/business-connectors'
import type { ReactNode } from 'react'

/** Cerin's own categories on this page, and the rows each one renders into its section. */
export type NativeSlot = {
  categories: readonly VisibleCategory[]
  render: (category: VisibleCategory) => ReactNode
}

type Plan = CatalogSectionPlan<VisibleCategory>

const titleOf = (section: Plan) => section.native?.title ?? groupLabel(section.group ?? 'other')

/** Cerin's own sections alone: the catalog is off, still loading, or failed to load. */
function NativeOnly({
  teamId,
  native,
  onOpen,
}: {
  teamId: string
  native?: NativeSlot
  onOpen: (entry: ConnectorCatalogItem) => void
}) {
  return mergeCatalogSections(native?.categories ?? [], []).map((section) => (
    <CatalogSection
      key={section.key}
      teamId={teamId}
      title={titleOf(section)}
      native={section.native && native?.render(section.native)}
      onOpen={onOpen}
    />
  ))
}

/**
 * The default view: one section per kind of work, Cerin's own connectors and the business groups
 * the server has side by side, each group previewing a few ready services. Show all reads that
 * group's own pages; a group with only services that still need setup keeps its section so they
 * stay reachable.
 */
export function BusinessGroups({
  teamId,
  browse,
  hidden,
  expanded,
  onExpandedChange,
  onOpen,
  native,
}: {
  teamId: string
  browse: CatalogPages
  /** Services already shown as a Cerin connector on this page. */
  hidden: (entry: ConnectorCatalogItem) => boolean
  expanded: ReadonlySet<BusinessGroupId>
  onExpandedChange: (group: BusinessGroupId, open: boolean) => void
  onOpen: (entry: ConnectorCatalogItem) => void
  native?: NativeSlot
}) {
  const { query, first } = browse
  const nativeOnly = <NativeOnly teamId={teamId} native={native} onOpen={onOpen} />

  if (browse.unsupported || (first && !first.enabled)) return nativeOnly
  if (query.isPending) {
    return (
      <>
        {nativeOnly}
        <Status text={t('Loading…')} />
      </>
    )
  }
  if (query.isError && !first) {
    return (
      <>
        {nativeOnly}
        <RetryRow busy={query.isFetching} onRetry={() => void query.refetch()} />
      </>
    )
  }
  const counts = new Map<BusinessGroupId, number>()

  for (const facet of first?.groups ?? []) {
    const group = groupOf({ group: facet.id })

    counts.set(group, (counts.get(group) ?? 0) + facet.count)
  }
  const entries = browse.entries.filter((entry) => !hidden(entry))
  const groups = BUSINESS_GROUP_IDS.filter(
    (group) => (counts.get(group) ?? 0) > 0 || entries.some((entry) => groupOf(entry) === group),
  )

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
      {mergeCatalogSections(native?.categories ?? [], groups).map(({ key, native: own, group }) =>
        group ? (
          <BusinessGroupSection
            key={key}
            teamId={teamId}
            title={titleOf({ key, native: own, group })}
            nativeRows={own && native?.render(own)}
            group={group}
            count={counts.get(group) ?? 0}
            loaded={entries.filter((entry) => groupOf(entry) === group)}
            hidden={hidden}
            open={expanded.has(group)}
            onOpenChange={(open) => onExpandedChange(group, open)}
            onOpen={onOpen}
          />
        ) : (
          <CatalogSection
            key={key}
            teamId={teamId}
            title={titleOf({ key, native: own, group })}
            native={own && native?.render(own)}
            onOpen={onOpen}
          />
        ),
      )}
    </>
  )
}

function BusinessGroupSection({
  teamId,
  title,
  nativeRows,
  group,
  count,
  loaded,
  hidden,
  open,
  onOpenChange,
  onOpen,
}: {
  teamId: string
  title: string
  nativeRows: ReactNode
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
    <CatalogSection
      teamId={teamId}
      title={title}
      native={nativeRows}
      entries={shown}
      onOpen={onOpen}
      listId={listId}
    >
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
    </CatalogSection>
  )
}

/**
 * Search results, or All integrations: Cerin's matching connectors and the server's matches page
 * by page, filed into the same sections as the default view. While a search is still running or
 * failed, nothing claims there are no matches.
 */
export function BusinessResults({
  teamId,
  results,
  pending,
  hidden,
  onOpen,
  native,
}: {
  teamId: string
  results: CatalogPages
  /** The typed search has not reached the server yet. */
  pending: boolean
  hidden: (entry: ConnectorCatalogItem) => boolean
  onOpen: (entry: ConnectorCatalogItem) => void
  native?: NativeSlot
}) {
  const { first } = results
  const off = results.unsupported || (first !== undefined && !first.enabled)
  const entries = off ? [] : results.entries.filter((entry) => !hidden(entry))
  const byGroup = entriesByGroup(entries, groupOf)

  return (
    <>
      {mergeCatalogSections(native?.categories ?? [], [...byGroup.keys()]).map((section) => (
        <CatalogSection
          key={section.key}
          teamId={teamId}
          title={titleOf(section)}
          native={section.native && native?.render(section.native)}
          entries={section.group ? byGroup.get(section.group) : []}
          onOpen={onOpen}
        />
      ))}
      {!off && <ResultsProgress results={results} pending={pending} found={entries.length > 0} />}
    </>
  )
}

/** Searching, Retry and Load more for the whole result list, under its last section. */
function ResultsProgress({
  results,
  pending,
  found,
}: {
  results: CatalogPages
  pending: boolean
  found: boolean
}) {
  const { query } = results
  const loading = pending || query.isPending || (query.isFetching && !query.isFetchingNextPage)
  const failed = !loading && query.isError && !query.data

  // Nothing found: the page's own "no matches" line speaks for the whole search.
  if (!loading && !failed && !found && !query.hasNextPage) return null

  return (
    <div>
      <Status text={loading ? t('Searching…') : null} />
      {failed && <RetryRow busy={query.isFetching} onRetry={() => void query.refetch()} />}
      {!pending && query.data && <MorePages pages={results} />}
    </div>
  )
}
