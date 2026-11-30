import { t } from '../../i18n'
import { credentialsFor } from '../settings/personalAccounts'

import { summarizeConnection } from './catalog-services'
import { CatalogConnector } from './CatalogConnector'
import { connectionOwnership } from './connector-ownership'
import { PersonalConnectors } from './personal-connectors'

import type { IntegrationPlatformRow } from './team-home-bind'
import type { GithubInstallation, PersonalCredential } from '../../types'
import type { AddIntegrationKey, CatalogCategory } from '../addIntegrationCatalog'
import type { PersonalConnector } from '../settings/personalCredentials'

export type VisibleCategory = CatalogCategory & { personalItems: PersonalConnector[] }

/** Cerin's own connectors, by category, as the catalog has always listed them. */
export function NativeCatalogSections({
  teamId,
  categories,
  rows,
  credentials,
  sharing,
  githubInstallations,
  hasPersonalPath,
  onOpenService,
  onAdd,
  onOpen,
}: {
  teamId: string
  categories: VisibleCategory[]
  rows: IntegrationPlatformRow[]
  credentials: PersonalCredential[] | null
  sharing: Record<string, { owned: boolean; shared: boolean }> | undefined
  githubInstallations: GithubInstallation[]
  /** A catalog personal path is known for this service. */
  hasPersonalPath: (key: string) => boolean
  onOpenService: (key: string) => void
  onAdd: (key: AddIntegrationKey) => void
  onOpen: (rows: IntegrationPlatformRow[]) => void
}) {
  return (
    <>
      {categories.map((category) => (
        <section key={category.id}>
          <h2 className="mb-1.5 border-b border-line-control/55 pb-2.5 text-[13px] font-medium text-main">
            {category.title}
          </h2>
          <div className="-mx-2 grid grid-cols-1 gap-x-5 gap-y-0.5 sm:grid-cols-2">
            {category.items.map((item) => {
              const installed = rows.filter((row) => row.provider === item.key)
              const personalProvider =
                item.key === 'github' || item.key === 'linear' ? item.key : null
              const own =
                personalProvider && credentialsFor(credentials, personalProvider, teamId).at(0)
              const summary = summarizeConnection(item, installed, githubInstallations)
              // A service with a personal path opens its detail, where the team connector and
              // the personal account are separate choices. Others keep their own flow.
              const service = personalProvider !== null || hasPersonalPath(item.key)

              return (
                <CatalogConnector
                  key={item.key}
                  item={item}
                  installed={installed}
                  connectedSummary={
                    own
                      ? {
                          text: installed.length
                            ? t('{n} connections', { n: installed.length + 1 })
                            : own.login
                              ? `${t('Only me')} · ${own.login}`
                              : t('Only me'),
                          attention: summary?.attention ?? false,
                        }
                      : summary
                  }
                  sharingSummary={connectionOwnership(installed, sharing, own ? 1 : 0)}
                  onActivate={service ? () => onOpenService(item.key) : undefined}
                  onAdd={onAdd}
                  onOpen={onOpen}
                />
              )
            })}
          </div>
          {category.personalItems.length > 0 && (
            <PersonalConnectors
              hideHeading
              teamId={teamId}
              items={category.personalItems}
              onOpenAccount={onOpenService}
            />
          )}
        </section>
      ))}
    </>
  )
}
