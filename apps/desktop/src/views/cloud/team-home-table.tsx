import { useQuery } from '@tanstack/react-query'
import { useContext, useEffect, useMemo, useRef, useState } from 'react'

import { Button } from '../../components/ui/button'
import { t } from '../../i18n'
import { personalCredentialsQuery, teamConnectorSharingQuery } from '../../lib/query/connectors'
import { credentialsFor } from '../settings/personalAccounts'
import { matchingPersonalConnectors } from '../settings/personalCredentials'

import { BusinessGroups, BusinessResults } from './business-catalog'
import { useCatalogPages, useDebouncedValue } from './business-catalog-hooks'
import { serviceKeyOf, toggled } from './business-catalog-model'
import { CatalogMyConnections } from './catalog-my-connections'
import {
  LISTED,
  catalogNames,
  connectionTarget,
  counterpartsOf,
  entryTarget,
  serviceTarget,
  visibleCategoriesFor,
} from './catalog-services'
import { CatalogScopeToggle, ManageTabs, NoMatches } from './catalog-tabs'
import { ConnectorGroups } from './connector-groups'
import { ConnectorHeaderContext } from './connector-header'
import { ConnectorSearch } from './connector-search'
import { searchTerms } from './connector-suggestions'
import { ConnectorServiceDetail } from './ConnectorServiceDetail'
import { NativeCatalogSections } from './native-catalog-sections'
import { PersonalConnectors } from './personal-connectors'
import { InstalledList } from './team-home-installed'
import { useServiceDetail } from './use-service-detail'

import type { IntegrationPlatformRow } from './team-home-bind'
import type { GithubInstallation } from '../../types'
import type {
  BusinessGroupId,
  CatalogScope,
  ConnectorCatalogItem,
} from '../../types/business-connectors'
import type { AddIntegrationKey } from '../addIntegrationCatalog'

export function IntegrationCatalog({
  teamId,
  rows,
  visibleRows,
  githubInstallations,
  loading,
  filter,
  onFilterChange,
  onAdd,
  onOpen,
  onOpenSettingsSection,
}: {
  teamId: string
  rows: IntegrationPlatformRow[]
  visibleRows: IntegrationPlatformRow[]
  githubInstallations: GithubInstallation[]
  loading: boolean
  filter: string
  onFilterChange: (filter: string) => void
  onAdd: (key: AddIntegrationKey) => void
  onOpen: (rows: IntegrationPlatformRow[]) => void
  onOpenSettingsSection: (section: string) => void
}) {
  const [catalogTab, setCatalogTab] = useState<'mine' | 'shared' | 'browse'>('browse')
  // null: the default, business tools while empty and every integration once typing.
  const [scopeChoice, setScopeChoice] = useState<CatalogScope | null>(null)
  const [expanded, setExpanded] = useState<ReadonlySet<BusinessGroupId>>(new Set())
  const [lastTeam, setLastTeam] = useState(teamId)
  const page = useRef<HTMLDivElement>(null)
  const detail = useServiceDetail(page)

  // Another team's catalog, scope and open detail never carry over.
  if (teamId !== lastTeam) {
    setLastTeam(teamId)
    detail.close()
    setExpanded(new Set())
    setScopeChoice(null)
  }

  const terms = searchTerms(filter)
  const typed = filter.trim()
  const searched = useDebouncedValue(typed)
  const pending = typed !== searched
  const scope: CatalogScope = scopeChoice ?? (searched ? 'all' : 'business')
  const browsing = catalogTab === 'browse'
  const browse = useCatalogPages(teamId, { q: '', scope: 'business', group: null }, browsing, false)
  const results = useCatalogPages(
    teamId,
    { q: searched, scope, group: null },
    browsing && (searched !== '' || scope === 'all'),
    searched !== '',
  )
  const installedKeys = useMemo(() => new Set<string>(rows.map((row) => row.provider)), [rows])
  const visibleCategories = visibleCategoriesFor(terms)
  const personal = useMemo(() => matchingPersonalConnectors(searchTerms(filter)), [filter])
  const credentialsQuery = useQuery(personalCredentialsQuery(teamId))
  const credentials = credentialsQuery.data ?? null
  const sharingQuery = useQuery(
    teamConnectorSharingQuery(teamId, rows.map((row) => row.key).join(',')),
  )
  const sharing = sharingQuery.data?.sharing
  const setHeader = useContext(ConnectorHeaderContext)
  // Native rows on screen right now: a catalog entry for the same service joins that row.
  const shownNative = new Set<string>(
    visibleCategories.flatMap((category) => [
      ...category.items.map((item) => item.key),
      ...category.personalItems.map((item) => item.provider),
    ]),
  )
  const counterparts = useMemo(
    () => counterpartsOf([...browse.entries, ...results.entries], credentials ?? []),
    [browse.entries, results.entries, credentials],
  )
  const hiddenInBusiness = (entry: ConnectorCatalogItem) => {
    const key = serviceKeyOf(entry, LISTED)

    return key !== null && shownNative.has(key)
  }
  const { detail: open, close } = detail

  useEffect(() => {
    setHeader?.({
      title: open
        ? open.title
        : catalogTab === 'browse'
          ? t('Connectors')
          : t('Manage connections'),
      back: open ? close : catalogTab !== 'browse' ? () => setCatalogTab('browse') : undefined,
      manage: !open && catalogTab === 'browse' ? () => setCatalogTab('mine') : undefined,
    })

    return () => setHeader?.(null)
  }, [setHeader, catalogTab, open, close])

  const openService = (key: string) => detail.open(serviceTarget(key, counterparts), key)
  /** A catalog entry opens its detail first; connecting is an explicit step there. */
  const openEntry = (entry: ConnectorCatalogItem) =>
    detail.open(entryTarget(entry, counterparts), entry.providerId)

  if (open)
    return (
      <ConnectorServiceDetail
        teamId={teamId}
        target={open}
        listed={LISTED}
        rows={rows}
        sharing={sharing}
        onOpen={onOpen}
        onAdd={onAdd}
        onOpenSettingsSection={onOpenSettingsSection}
      />
    )

  // An older backend has no catalog, or this server turned it off: native connectors only.
  const businessOff =
    browse.unsupported ||
    results.unsupported ||
    browse.first?.enabled === false ||
    results.first?.enabled === false
  // Only the answer for exactly what is typed reaches the suggestions; a late one never does.
  const freshResults = !pending && !results.query.isFetching ? results.entries : []
  const noMatches =
    visibleCategories.length === 0 &&
    typed !== '' &&
    !pending &&
    (businessOff ||
      (results.query.isSuccess &&
        !results.query.isFetching &&
        results.entries.every((entry) => hiddenInBusiness(entry))))

  return (
    <div ref={page} className="connector-quiet-focus flex-1 overflow-y-auto">
      <div className="w-full px-6 pb-8 pt-2 selectable">
        <header className="mb-8">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <h1 className="text-[24px] font-medium tracking-[-0.025em] text-main">
              {catalogTab === 'browse' ? t('Connectors') : t('Manage connections')}
            </h1>
            {catalogTab === 'browse' && (
              <Button className="-mr-2" variant="secondary" onClick={() => setCatalogTab('mine')}>
                {t('Manage connections')}
              </Button>
            )}
          </div>
          <p className="mb-5 mt-1.5 text-[13.5px] text-secondary">
            {t('Connect Cerin to your code, data, cloud, and everyday tools.')}
          </p>
          <ConnectorSearch
            filter={filter}
            onFilterChange={onFilterChange}
            installed={installedKeys}
            personal={personal.filter(
              (item) =>
                item.provider === 'gmail' ||
                item.provider === 'google-drive' ||
                item.provider === 'google-calendar',
            )}
            business={freshResults.filter((entry) => serviceKeyOf(entry, LISTED) === null)}
            searching={
              !businessOff &&
              typed !== '' &&
              (pending || results.query.isFetching || results.query.isError)
            }
            onPickPersonal={openService}
            onPickBusiness={openEntry}
            onPick={(item) => {
              const installed = rows.filter((row) => row.provider === item.key)

              if (item.key === 'github' || item.key === 'linear' || counterparts.has(item.key)) {
                openService(item.key)
              } else if (installed.length > 0) onOpen(installed)
              else onAdd(item.key)
            }}
          />
          {browsing && !businessOff && (
            <CatalogScopeToggle scope={scope} onChange={setScopeChoice} />
          )}
          {catalogTab !== 'browse' && <ManageTabs tab={catalogTab} onChange={setCatalogTab} />}
        </header>
        {catalogTab === 'mine' && (
          <>
            <PersonalConnectors
              teamId={teamId}
              items={personal}
              onOpenAccount={openService}
              connectedOnly
              hideHeading
            />
            <CatalogMyConnections
              teamId={teamId}
              credentials={credentials}
              failed={credentialsQuery.isError && !credentialsQuery.data}
              onRetry={() => void credentialsQuery.refetch()}
              names={catalogNames([...browse.entries, ...results.entries])}
              onOpen={(provider, name, toolkit) =>
                detail.open(connectionTarget(provider, name, toolkit), provider)
              }
            />
          </>
        )}
        {!browsing && (
          <ConnectorGroups
            rows={visibleRows.filter(
              (row) =>
                catalogTab !== 'mine' ||
                !(
                  (row.provider === 'github' || row.provider === 'linear') &&
                  credentialsFor(credentials, row.provider, teamId).length > 0
                ),
            )}
            sharing={sharing}
            onOpen={onOpen}
            mode={catalogTab}
          />
        )}
        {loading && <InstalledList loading rows={[]} filter={filter} onOpen={onOpen} />}

        {browsing && (
          <div className="space-y-8 pt-4">
            <NativeCatalogSections
              teamId={teamId}
              categories={visibleCategories}
              rows={rows}
              credentials={credentials}
              sharing={sharing}
              githubInstallations={githubInstallations}
              hasPersonalPath={(key) => counterparts.has(key)}
              onOpenService={openService}
              onAdd={onAdd}
              onOpen={onOpen}
            />
            {searched === '' && scope === 'business' && !pending ? (
              <BusinessGroups
                teamId={teamId}
                browse={browse}
                hidden={hiddenInBusiness}
                expanded={expanded}
                onExpandedChange={(group, on) => setExpanded(toggled(expanded, group, on))}
                onOpen={openEntry}
              />
            ) : (
              <BusinessResults
                teamId={teamId}
                results={results}
                scope={scope}
                pending={pending}
                hidden={hiddenInBusiness}
                onOpen={openEntry}
              />
            )}
            {noMatches && <NoMatches query={typed} />}
          </div>
        )}
      </div>
    </div>
  )
}
