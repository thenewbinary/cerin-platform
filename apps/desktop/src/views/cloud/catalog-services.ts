// Which Cerin service a catalog entry or a personal account belongs to, and the detail each one
// opens. No JSX, so `node --test` loads it directly.

import { t } from '../../i18n/index.ts'
import { isComposioProvider, isNativePersonalProvider } from '../../types/personal-credentials.ts'
import { CATALOG } from '../addIntegrationCatalog.ts'
import {
  PERSONAL_CONNECTORS,
  matchingPersonalConnectors,
  nameOf,
} from '../settings/personalCredentials.ts'

import { serviceKeyOf } from './business-catalog-model.ts'
import {
  githubConnectedSummary,
  visibleGithubInstallations,
} from './github-installation-display.ts'

import type { ServiceDetailTarget } from './ConnectorServiceDetail'
import type { VisibleCategory } from './native-catalog-sections'
import type { IntegrationPlatformRow } from './team-home-bind'
import type { ConnectorCatalogItem } from '../../types/business-connectors.ts'
import type { GithubInstallation, PersonalCredential } from '../../types.ts'
import type { CatalogItem } from '../addIntegrationCatalog.ts'

const CATALOG_ITEMS = CATALOG.flatMap((category) => category.items)

/** Every service Cerin lists by its own key: team connectors and native personal accounts. */
export const LISTED: ReadonlySet<string> = new Set<string>([
  ...CATALOG_ITEMS.map((item) => item.key),
  ...PERSONAL_CONNECTORS.map((item) => item.provider),
])

/** Cerin's own catalog narrowed to a search, with the Google accounts filed beside it. */
export function visibleCategoriesFor(terms: string[]): VisibleCategory[] {
  return CATALOG.map((category) => ({
    ...category,
    items: category.items.filter((item) => terms.every((term) => item.haystack.includes(term))),
    personalItems: matchingPersonalConnectors(terms).filter(
      ({ provider }) =>
        (category.id === 'messaging' && provider === 'gmail') ||
        (category.id === 'document' && provider === 'google-drive') ||
        (category.id === 'project-management' && provider === 'google-calendar'),
    ),
  })).filter((category) => category.items.length > 0 || category.personalItems.length > 0)
}

/**
 * Whether a catalog entry is a service these categories already show as a Cerin row: then it
 * joins that row instead of listing beside it.
 */
export function shownAsNative(
  categories: readonly VisibleCategory[],
): (entry: Pick<ConnectorCatalogItem, 'providerId' | 'toolkit' | 'collision'>) => boolean {
  const shown = new Set<string>(
    categories.flatMap((category) => [
      ...category.items.map((item) => item.key),
      ...category.personalItems.map((item) => item.provider),
    ]),
  )

  return (entry) => {
    const key = serviceKeyOf(entry, LISTED)

    return key !== null && shown.has(key)
  }
}

export function serviceName(key: string): string {
  const item = CATALOG_ITEMS.find((candidate) => candidate.key === key)

  if (item) return item.name

  return isNativePersonalProvider(key) ? nameOf(key) : key
}

export function summarizeConnection(
  item: CatalogItem,
  installed: IntegrationPlatformRow[],
  githubInstallations: GithubInstallation[],
): { text: string; attention: boolean } | null {
  if (installed.length === 0) return null
  const needing = installed.filter((row) => row.attention)

  if (needing.length > 0) {
    const text =
      installed.length === 1
        ? `${installed[0].account} · ${String(needing[0].attention)}`
        : t('{n} of {total} connections need attention', {
            n: needing.length,
            total: installed.length,
          })

    return { text, attention: true }
  }
  if (item.key === 'github') {
    const github = visibleGithubInstallations(
      githubInstallations,
      installed.map((row) => row.key),
    )

    if (github.length > 0) return { text: githubConnectedSummary(github), attention: false }
  }

  return {
    text:
      installed.length === 1 ? installed[0].account : t('{n} connections', { n: installed.length }),
    attention: false,
  }
}

export type CatalogPath = ServiceDetailTarget['catalog'][number]
export type Counterparts = ReadonlyMap<string, CatalogPath[]>

/**
 * Catalog personal paths per Cerin service, from what is loaded and from the member's own
 * catalog accounts, so a service the browse page did not reach still offers its personal path.
 */
export function counterpartsOf(
  entries: readonly ConnectorCatalogItem[],
  credentials: readonly PersonalCredential[],
): Counterparts {
  const map = new Map<string, CatalogPath[]>()
  const add = (key: string | null, path: CatalogPath) => {
    if (!key) return
    const list = map.get(key) ?? []

    if (!list.some((known) => known.provider === path.provider)) list.push(path)
    map.set(key, list)
  }

  for (const entry of entries) {
    // A legacy alias is the service's own native path, not a second one.
    if (isNativePersonalProvider(entry.providerId)) continue
    add(serviceKeyOf(entry, LISTED), {
      provider: entry.providerId,
      entry,
      name: entry.displayName,
    })
  }
  for (const credential of credentials) {
    if (!isComposioProvider(credential.provider) || !credential.toolkit) continue
    add(
      serviceKeyOf(
        { providerId: credential.provider, toolkit: credential.toolkit, collision: undefined },
        LISTED,
      ),
      { provider: credential.provider, name: credential.name },
    )
  }

  return map
}

/** A catalog account's detail, opened from My connections, whatever the catalog shows. */
export function connectionTarget(
  provider: CatalogPath['provider'],
  name: string,
  toolkit?: string | null,
): ServiceDetailTarget {
  return {
    key: null,
    title: name,
    // The account list may not carry a name; the toolkit still finds its catalog entry.
    ...(toolkit ? { search: toolkit } : {}),
    nativePersonal: null,
    catalog: [{ provider, name }],
  }
}

/** Display names the loaded catalog pages give, for accounts listed without one. */
export function catalogNames(entries: readonly ConnectorCatalogItem[]): Map<string, string> {
  return new Map(entries.map((entry) => [entry.providerId, entry.displayName]))
}

/** A Cerin service's detail: its own paths, plus any catalog personal path for it. */
export function serviceTarget(key: string, counterparts: Counterparts): ServiceDetailTarget {
  return {
    key,
    title: serviceName(key),
    nativePersonal: isNativePersonalProvider(key) ? key : null,
    catalog: (counterparts.get(key) ?? []).filter((path) => path.provider !== key),
  }
}

/** A catalog entry's detail: inside its Cerin service when it is one, else its own. */
export function entryTarget(
  entry: ConnectorCatalogItem,
  counterparts: Counterparts,
): ServiceDetailTarget {
  const key = serviceKeyOf(entry, LISTED)
  const own = { provider: entry.providerId, entry, name: entry.displayName }

  if (!key) {
    return { key: null, title: entry.displayName, nativePersonal: null, catalog: [own] }
  }
  const known = counterparts.get(key) ?? []

  return {
    key,
    title: serviceName(key),
    nativePersonal: isNativePersonalProvider(key) ? key : null,
    catalog: isNativePersonalProvider(entry.providerId)
      ? known
      : [own, ...known.filter((path) => path.provider !== entry.providerId)],
  }
}
