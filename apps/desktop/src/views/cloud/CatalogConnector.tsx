import clsx from 'clsx'

import { Tooltip } from '../../components/ui/tooltip'
import { t } from '../../i18n'

import { CatalogLogo } from './catalog-logo'
import { CONNECTOR_HOVER } from './connector-actions'
import { OverflowMarquee } from './overflow-marquee'

import type { IntegrationPlatformRow } from './team-home-bind'
import type { AddIntegrationKey, CatalogItem } from '../addIntegrationCatalog'

type ConnectedSummary = { text: string; attention: boolean }

/** One catalog row. The whole row opens the connector: its detail view once connected, the add flow before. */
export function CatalogConnector({
  item,
  installed,
  connectedSummary,
  sharingSummary,
  onAdd,
  onOpen,
  onActivate,
}: {
  onActivate?: () => void
  item: CatalogItem
  installed: IntegrationPlatformRow[]
  connectedSummary: ConnectedSummary | null
  sharingSummary?: string
  onAdd: (key: AddIntegrationKey) => void
  onOpen: (rows: IntegrationPlatformRow[]) => void
}) {
  const connected = installed.length > 0 || connectedSummary !== null
  const open = () => {
    if (onActivate) onActivate()
    else if (connected) onOpen(installed)
    else onAdd(item.key)
  }

  return (
    // One button for the whole row: its name, state and action word are what it reads.
    <button
      type="button"
      data-service-row={item.key}
      aria-describedby={`catalog-${item.key}-state catalog-${item.key}-action`}
      onClick={open}
      className={clsx(
        'group flex w-full min-w-0 items-center gap-3 rounded-lg px-2 py-2.5 text-left',
        CONNECTOR_HOVER,
      )}
    >
      <span className="flex h-9 w-9 flex-none items-center justify-center rounded-lg border border-line-control/55 bg-surface shadow-[0_1px_2px_rgba(0,0,0,0.04)]">
        <CatalogLogo provider={item.key} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[13.5px] font-medium text-main">{item.name}</span>
        <span id={`catalog-${item.key}-state`}>
          {connectedSummary ? (
            <span className="mt-0.5 flex items-center gap-1.5 text-[12px] text-secondary">
              <Tooltip content={connectedSummary.attention ? t('Needs attention') : t('Connected')}>
                <span
                  className={clsx(
                    'h-1.5 w-1.5 flex-none rounded-full',
                    connectedSummary.attention ? 'bg-warning' : 'bg-success',
                  )}
                />
              </Tooltip>
              <span className="sr-only">
                {connectedSummary.attention ? t('Needs attention:') : t('Connected:')}{' '}
              </span>
              <OverflowMarquee text={sharingSummary ?? connectedSummary.text} className="min-w-0" />
            </span>
          ) : (
            <OverflowMarquee
              text={item.description}
              className="mt-0.5 text-[12px] text-secondary"
            />
          )}
        </span>
      </span>
      <span
        id={`catalog-${item.key}-action`}
        className="flex h-7 min-w-[76px] flex-none items-center justify-center rounded-lg border border-line-control bg-surface-sheet px-2 text-[12px] font-medium text-secondary transition-colors group-hover:border-line-control group-hover:text-main"
      >
        {connected ? t('Manage') : t('Add')}
      </span>
    </button>
  )
}
