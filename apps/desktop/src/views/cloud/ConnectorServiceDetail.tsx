import { useInfiniteQuery, useQuery } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'

import { Button } from '../../components/ui/button'
import { t } from '../../i18n'
import {
  connectorCatalogQuery,
  connectorToolsQuery,
  teamRecordQuery,
} from '../../lib/query/connectors'
import { isNativePersonalProvider } from '../../types'
import { CATALOG } from '../addIntegrationCatalog'
import { nameOf } from '../settings/personalCredentials'
import { TEAM_SETTINGS_DEFAULT_SECTION } from '../settings/settingsNav'

import { capabilityText, entriesOf, serviceKeyOf } from './business-catalog-model'
import { PersonalAccountManager } from './personal-account-manager'

import type { PersonalCredentialProvider } from '../../types'
import type { ConnectorCatalogItem } from '../../types/business-connectors'
import type { AddIntegrationKey } from '../addIntegrationCatalog'
import type { IntegrationPlatformRow } from './team-home-bind'

const TEAM_KEYS = new Set<string>(CATALOG.flatMap((category) => category.items.map((i) => i.key)))

/** What a service detail shows: a Cerin connector, its catalog personal paths, or both. */
export type ServiceDetailTarget = {
  /** The service's Cerin key (`notion`, `github`, `google-drive`), when Cerin lists it. */
  key: string | null
  title: string
  /** What to search the catalog for, when the title is not the service's name. */
  search?: string
  /** The member's native own-account path (GitHub, Linear, Google). */
  nativePersonal: PersonalCredentialProvider | null
  /** Catalog personal paths, each its own provider id, as known when the detail opened. */
  catalog: { provider: PersonalCredentialProvider; entry?: ConnectorCatalogItem; name?: string }[]
}

/**
 * The freshest catalog entry for each path. The detail reads one bounded search page for the
 * service's name, which also finds a personal path the browse page had not loaded.
 */
function useCatalogPaths(teamId: string, target: ServiceDetailTarget, listed: ReadonlySet<string>) {
  // Always one bounded read, so a connection that just completed shows the server's new verdict.
  const search = useInfiniteQuery(
    connectorCatalogQuery(teamId, { q: target.search ?? target.title, scope: 'all', group: null }),
  )
  const found = entriesOf(search.data?.pages ?? [])
  const byProvider = new Map(found.map((entry) => [entry.providerId, entry]))
  const paths = target.catalog.map((path) => ({
    ...path,
    entry: byProvider.get(path.provider) ?? path.entry,
  }))

  // A personal path the browse page did not carry, matched to this service by identity only.
  if (target.key) {
    for (const entry of found) {
      if (paths.some((path) => path.provider === entry.providerId)) continue
      if (entry.providerId === target.nativePersonal) continue
      if (serviceKeyOf(entry, listed) === target.key) {
        paths.push({ provider: entry.providerId, entry, name: entry.displayName })
      }
    }
  }

  return paths
}

/** A catalog service's tools, read only when asked, page by page, with what the server allows. */
function ServiceTools({
  teamId,
  provider,
}: {
  teamId: string
  provider: PersonalCredentialProvider
}) {
  const [shown, setShown] = useState(false)
  const tools = useInfiniteQuery({ ...connectorToolsQuery(teamId, provider), enabled: shown })

  if (!shown) {
    return (
      <Button
        className="mt-4"
        variant="ghost"
        size="sm"
        aria-expanded={false}
        onClick={() => setShown(true)}
      >
        {t('Tools')}
      </Button>
    )
  }
  const entries = tools.data?.pages.flatMap((page) => page.entries) ?? []
  // What the server allows for each tool; a denied one says so rather than vanishing.
  const availability = (value: string) =>
    value === 'allowed'
      ? t('Allowed')
      : value === 'approval_required'
        ? t('Approval required')
        : t('Unavailable')

  return (
    <section className="mt-6">
      <h2 className="mb-2 text-[13px] font-medium text-main">{t('Tools')}</h2>
      {tools.isPending && <p role="status">{t('Loading…')}</p>}
      {tools.isError && !tools.data && (
        <Button variant="secondary" size="sm" onClick={() => void tools.refetch()}>
          {t('Retry')}
        </Button>
      )}
      <ul className="space-y-1">
        {entries.map((tool) => (
          <li key={tool.slug} className="flex items-baseline justify-between gap-3 text-[12.5px]">
            <span className="min-w-0">
              <span className="block truncate text-main" title={tool.description || undefined}>
                {tool.name}
              </span>
              {tool.availability !== 'allowed' && tool.availability !== 'approval_required' && (
                <span className="block text-[11.5px] text-tertiary">
                  {t("Bots can't run this action.")}
                </span>
              )}
            </span>
            <span className="flex-none text-tertiary">{availability(tool.availability)}</span>
          </li>
        ))}
      </ul>
      {tools.isFetchNextPageError ? (
        <Button variant="secondary" size="sm" onClick={() => void tools.fetchNextPage()}>
          {t('Retry')}
        </Button>
      ) : (
        tools.hasNextPage && (
          <Button
            variant="ghost"
            size="sm"
            disabled={tools.isFetchingNextPage}
            onClick={() => void tools.fetchNextPage()}
          >
            {tools.isFetchingNextPage ? t('Loading…') : t('Load more')}
          </Button>
        )
      )}
    </section>
  )
}

export function ConnectorServiceDetail({
  teamId,
  target,
  listed,
  rows,
  sharing,
  onOpen,
  onAdd,
  onOpenSettingsSection,
}: {
  teamId: string
  target: ServiceDetailTarget
  /** Every service key Cerin lists, for matching a catalog path to this service. */
  listed: ReadonlySet<string>
  rows: IntegrationPlatformRow[]
  sharing: Record<string, { owned: boolean; shared: boolean }> | undefined
  onOpen: (rows: IntegrationPlatformRow[]) => void
  onAdd: (key: AddIntegrationKey) => void
  onOpenSettingsSection: (section: string) => void
}) {
  const heading = useRef<HTMLHeadingElement>(null)
  const nativePersonal = target.nativePersonal
  const teamQuery = useQuery({
    ...teamRecordQuery(teamId),
    enabled: nativePersonal !== null && isNativePersonalProvider(nativePersonal),
  })
  const paths = useCatalogPaths(teamId, target, listed)
  const connections = target.key ? rows.filter((row) => row.provider === target.key) : []
  const groups = [
    {
      title: t('My connections'),
      rows: connections.filter((row) => sharing?.[row.key]?.owned && !sharing[row.key].shared),
    },
    {
      title: t('Shared with the team'),
      rows: connections.filter((row) => sharing?.[row.key]?.shared),
    },
    { title: t('Installed'), rows: connections.filter((row) => !sharing?.[row.key]) },
  ]
  const openTeamSettings = () => onOpenSettingsSection(TEAM_SETTINGS_DEFAULT_SECTION)
  const teamKey = target.key && TEAM_KEYS.has(target.key) ? (target.key as AddIntegrationKey) : null
  const only = paths.length === 1 && !nativePersonal && !teamKey ? paths[0] : null

  // A detail replaces the list in place: move focus to its heading so keyboard users land here.
  useEffect(() => {
    heading.current?.focus()
  }, [])

  return (
    <div className="flex-1 overflow-y-auto px-6 pb-8 pt-2 selectable">
      <h1
        ref={heading}
        tabIndex={-1}
        className="mb-2 text-[24px] font-medium tracking-[-0.025em] text-main outline-none"
      >
        {target.key === null ? (only?.entry?.displayName ?? target.title) : target.title}
      </h1>
      {only?.entry?.description && (
        <p className="mb-1 text-[13px] text-secondary">{only.entry.description}</p>
      )}
      {only?.entry && capabilityText(only.entry) && (
        <p className="mb-4 text-[12px] text-tertiary">{capabilityText(only.entry)}</p>
      )}
      {nativePersonal && (
        <section className="mt-4">
          <h2 className="mb-1 text-[13px] font-medium text-main">{t('My connections')}</h2>
          <p className="mb-3 text-[12px] text-secondary">{t('Only me')}</p>
          {teamQuery.data ? (
            <PersonalAccountManager
              teamId={teamQuery.data.id}
              provider={nativePersonal}
              onOpenTeamSettings={openTeamSettings}
            />
          ) : teamQuery.isError ? (
            <Button variant="secondary" size="sm" onClick={() => void teamQuery.refetch()}>
              {t('Retry')}
            </Button>
          ) : (
            <p role="status">{t('Loading…')}</p>
          )}
        </section>
      )}
      {paths.map((path) => (
        <section key={path.provider} className="mt-6">
          <h2 className="mb-1 text-[13px] font-medium text-main">
            {nativePersonal || teamKey ? t('Your personal account') : t('My connections')}
          </h2>
          <p className="mb-3 text-[12px] text-secondary">{t('Only me')}</p>
          <PersonalAccountManager
            teamId={teamId}
            provider={path.provider}
            entry={path.entry}
            name={path.entry?.displayName ?? path.name ?? nameOf(path.provider)}
            onOpenTeamSettings={openTeamSettings}
          />
          {only && (path.entry?.capability?.tools ?? 0) > 0 && (
            <ServiceTools teamId={teamId} provider={path.provider} />
          )}
        </section>
      ))}
      {teamKey && (paths.length > 0 || nativePersonal) && (
        <h2 className="mb-1 mt-8 text-[13px] font-medium text-main">{t('Team connector')}</h2>
      )}
      {groups.map(
        (group) =>
          group.rows.length > 0 && (
            <section key={group.title} className="mt-6">
              <h2 className="mb-3 text-[13px] font-medium text-main">{group.title}</h2>
              <div className="space-y-2">
                {group.rows.map((row) => (
                  <button
                    key={row.key}
                    type="button"
                    onClick={() => onOpen([row])}
                    className="flex w-full items-center justify-between gap-3 rounded-lg border border-line-control px-4 py-3 text-left hover:bg-state-hover"
                  >
                    <span className="text-[13.5px] font-medium text-main">{row.account}</span>
                    <span className="text-[12px] text-secondary">{t('Manage')}</span>
                  </button>
                ))}
              </div>
            </section>
          ),
      )}
      {teamKey && (
        <Button className="mt-4" variant="secondary" onClick={() => onAdd(teamKey)}>
          {t('Add a connector')}
        </Button>
      )}
    </div>
  )
}
