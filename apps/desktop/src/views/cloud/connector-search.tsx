import { Search } from 'lucide-react'
import { useMemo, useState } from 'react'

import { CloudLogo } from '../../components/CloudLogo'
import {
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
} from '../../components/ui/combobox'
import { t } from '../../i18n'
import { CATALOG } from '../addIntegrationCatalog'
import { nameOf } from '../settings/personalCredentials'

import { rowActionLabel } from './business-catalog-model'
import { CatalogLogo, ServiceMark } from './catalog-logo'
import { connectorSuggestions, rankedSuggestions, searchTerms } from './connector-suggestions'

import type { RankedSuggestion } from './connector-suggestions'
import type { ConnectorCatalogItem } from '../../types/business-connectors'
import type { CatalogItem } from '../addIntegrationCatalog'
import type { PersonalConnector } from '../settings/personalCredentials'

type Suggestion = RankedSuggestion

function statusOf(suggestion: Suggestion, installed: ReadonlySet<string>) {
  // The subtitle already names it as personal.
  if (suggestion.kind === 'personal') return null
  if (suggestion.kind === 'business') return rowActionLabel(suggestion.item)

  return installed.has(suggestion.item.key) ? t('Connected') : t('Add')
}

function SuggestionMark({ suggestion }: { suggestion: Suggestion }) {
  if (suggestion.kind === 'personal')
    return <CloudLogo provider={suggestion.item.provider} size={16} />
  if (suggestion.kind === 'business') {
    return (
      <ServiceMark
        iconKey={suggestion.item.iconKey}
        logoUrl={suggestion.item.logoUrl}
        toolkit={suggestion.item.toolkit}
        provider={suggestion.item.providerId}
        name={suggestion.name}
        size={16}
      />
    )
  }

  return <CatalogLogo provider={suggestion.item.key} size={16} />
}

/**
 * The Connectors search field. It still filters the page as you type, and while focused it also
 * offers matching connectors: arrows move, Enter opens the detail or setup view, Esc closes the
 * list (a second Esc closes the dialog).
 */
export function ConnectorSearch({
  filter,
  onFilterChange,
  installed,
  personal,
  business = [],
  searching = false,
  onPick,
  onPickPersonal,
  onPickBusiness,
}: {
  filter: string
  onFilterChange: (filter: string) => void
  installed: ReadonlySet<string>
  /** The member's own accounts matching the search; listed after the team's while typing. */
  personal: PersonalConnector[]
  /**
   * Catalog matches for exactly what is typed now, never an earlier search's late answer:
   * the caller passes none while a search is still on its way.
   */
  business?: ConnectorCatalogItem[]
  /** The catalog search for what is typed is still running, or failed: not "no matches" yet. */
  searching?: boolean
  onPick: (item: CatalogItem) => void
  onPickPersonal: (provider: PersonalConnector['provider']) => void
  onPickBusiness?: (entry: ConnectorCatalogItem) => void
}) {
  const [open, setOpen] = useState(false)
  const items = useMemo<Suggestion[]>(() => {
    const terms = searchTerms(filter)

    if (terms.length === 0) {
      return connectorSuggestions(CATALOG, filter, installed).map((item) => ({
        kind: 'team' as const,
        key: item.key,
        name: item.name,
        item,
      }))
    }

    return rankedSuggestions(filter, {
      team: CATALOG.flatMap((category) => category.items).filter((item) =>
        terms.every((term) => item.haystack.includes(term)),
      ),
      personal: personal.map((item) => ({ item, name: nameOf(item.provider) })),
      business,
    })
  }, [filter, installed, personal, business])

  return (
    <Combobox<Suggestion>
      items={items}
      filter={null}
      value={null}
      open={open}
      onOpenChange={setOpen}
      inputValue={filter}
      onInputValueChange={(value, details) => {
        // Picking an item would write its name into the box; only typing changes the filter.
        if (details.reason === 'input-change' || details.reason === 'input-clear') {
          onFilterChange(value)
        }
      }}
      onValueChange={(suggestion) => {
        if (!suggestion) return
        setOpen(false)
        if (suggestion.kind === 'personal') onPickPersonal(suggestion.item.provider)
        else if (suggestion.kind === 'business') onPickBusiness?.(suggestion.item)
        else onPick(suggestion.item)
      }}
      itemToStringLabel={(item) => item.name}
      autoHighlight
    >
      <div className="relative">
        <Search
          aria-hidden
          className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-tertiary"
          strokeWidth={2}
        />
        <ComboboxInput
          aria-label={t('Search connectors')}
          placeholder={t('Search connectors')}
          showTrigger={false}
          onFocus={() => setOpen(true)}
          onKeyDown={(event) => {
            // The first Escape closes the open list and stops there; the dialog's own Escape
            // handler only sees the next one.
            if (event.key === 'Escape' && open) {
              event.stopPropagation()
              setOpen(false)
            }
          }}
          className="h-8 rounded-lg border-line-control/55 bg-transparent"
          inputClassName="pl-8 text-[12.5px]"
        />
      </div>
      <ComboboxContent className="p-1">
        <ComboboxEmpty className="empty:hidden">
          {searching ? t('Searching…') : t('No connectors match.')}
        </ComboboxEmpty>
        <ComboboxList>
          {(suggestion: Suggestion) => (
            <ComboboxItem key={suggestion.key} value={suggestion} className="rounded-md">
              <span className="flex min-w-0 items-center gap-2">
                <SuggestionMark suggestion={suggestion} />
                {/* The subtitle tells a team connector from a personal account of the same name. */}
                <span className="min-w-0">
                  <span className="block truncate">{suggestion.name}</span>
                  <span className="block truncate text-[11.5px] text-tertiary">
                    {suggestion.kind === 'team' ? t('Team connector') : t('Your personal account')}
                  </span>
                </span>
                <span className="ml-auto flex-none pl-3 text-[11.5px] text-tertiary">
                  {statusOf(suggestion, installed)}
                </span>
              </span>
            </ComboboxItem>
          )}
        </ComboboxList>
      </ComboboxContent>
    </Combobox>
  )
}
