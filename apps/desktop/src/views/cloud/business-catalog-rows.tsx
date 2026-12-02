import clsx from 'clsx'
import { useId } from 'react'

import { t } from '../../i18n'
import { useConnecting } from '../settings/personalCredentials'

import { entryState, needsAttention, rowActionLabel, stateLine } from './business-catalog-model'
import { ServiceMark } from './catalog-logo'
import { CONNECTOR_HOVER } from './connector-actions'
import { OverflowMarquee } from './overflow-marquee'

import type { ConnectorCatalogItem } from '../../types/business-connectors'

/**
 * One catalog service as one button: name, state or description, and the action word all belong
 * to it, so a screen reader hears the whole row and keyboard focus shows on the row itself.
 */
export function BusinessRow({
  teamId,
  entry,
  onOpen,
}: {
  teamId: string
  entry: ConnectorCatalogItem
  onOpen: (entry: ConnectorCatalogItem) => void
}) {
  const id = useId()
  const connecting = useConnecting(entry.providerId, teamId)
  const state = entryState(entry)
  const attention = needsAttention(entry)
  const line = stateLine(entry)
  const accounts = entry.connectedAccounts

  return (
    <button
      type="button"
      data-service-row={entry.providerId}
      aria-labelledby={`${id}-name`}
      aria-describedby={`${id}-state ${id}-action`}
      onClick={() => onOpen(entry)}
      className={clsx(
        'group flex w-full min-w-0 items-center gap-3 rounded-lg px-2 py-2.5 text-left',
        CONNECTOR_HOVER,
      )}
    >
      <span className="flex h-9 w-9 flex-none items-center justify-center rounded-lg border border-line-control/55 bg-surface shadow-[0_1px_2px_rgba(0,0,0,0.04)]">
        <ServiceMark
          iconKey={entry.iconKey}
          logoUrl={entry.logoUrl}
          toolkit={entry.toolkit}
          provider={entry.providerId}
          name={entry.displayName}
        />
      </span>
      <span className="min-w-0 flex-1">
        <span id={`${id}-name`} className="block truncate text-[13.5px] font-medium text-main">
          {entry.displayName}
        </span>
        <span id={`${id}-state`} className="mt-0.5 flex items-center gap-1.5 text-[12px]">
          {state === 'connected' ? (
            <>
              <span
                aria-hidden="true"
                className={clsx(
                  'h-1.5 w-1.5 flex-none rounded-full',
                  attention ? 'bg-warning' : 'bg-success',
                )}
              />
              <OverflowMarquee
                className="min-w-0 text-secondary"
                text={[
                  attention ? t('Needs attention') : t('Connected'),
                  t('Only me'),
                  ...(accounts.length === 1
                    ? accounts[0].label
                      ? [accounts[0].label]
                      : []
                    : accounts.length > 1
                      ? [t('{n} connections', { n: accounts.length })]
                      : []),
                ].join(' · ')}
              />
            </>
          ) : line ? (
            <OverflowMarquee className="min-w-0 text-tertiary" text={line} />
          ) : (
            <OverflowMarquee className="min-w-0 text-secondary" text={entry.description} />
          )}
        </span>
      </span>
      <span
        id={`${id}-action`}
        className="flex h-7 min-w-[76px] flex-none items-center justify-center rounded-lg border border-line-control bg-surface-sheet px-2 text-[12px] font-medium text-secondary transition-colors group-hover:text-main"
      >
        {connecting ? t('Connecting…') : rowActionLabel(entry)}
      </span>
    </button>
  )
}

/**
 * A catalog provider the member has connected, listed under My connections from their own
 * accounts, whether or not any catalog page carries it.
 */
export function CatalogConnectionRow({
  provider,
  toolkit,
  name,
  accounts,
  onOpen,
}: {
  provider: string
  toolkit?: string | null
  name: string
  accounts: { login: string | null; status?: 'active' | 'needs_attention' | 'unknown' }[]
  onOpen: () => void
}) {
  const id = useId()
  const attention = accounts.some((account) => account.status === 'needs_attention')
  const labels = accounts.flatMap(({ login }) => (login ? [login] : []))

  return (
    <button
      type="button"
      data-service-row={provider}
      aria-labelledby={`${id}-name`}
      aria-describedby={`${id}-state ${id}-action`}
      onClick={onOpen}
      className={clsx(
        'group flex w-full min-w-0 items-center gap-3 rounded-lg px-2 py-2.5 text-left',
        CONNECTOR_HOVER,
      )}
    >
      <span className="flex h-9 w-9 flex-none items-center justify-center rounded-lg border border-line-control/55 bg-surface shadow-[0_1px_2px_rgba(0,0,0,0.04)]">
        <ServiceMark provider={provider} toolkit={toolkit} name={name} />
      </span>
      <span className="min-w-0 flex-1">
        <span id={`${id}-name`} className="block truncate text-[13.5px] font-medium text-main">
          {name}
        </span>
        <span id={`${id}-state`} className="mt-0.5 flex items-center gap-1.5 text-[12px]">
          <span
            aria-hidden="true"
            className={clsx(
              'h-1.5 w-1.5 flex-none rounded-full',
              attention ? 'bg-warning' : 'bg-success',
            )}
          />
          <OverflowMarquee
            className="min-w-0 text-secondary"
            text={[
              attention ? t('Needs attention') : t('Connected'),
              t('Only me'),
              ...(labels.length > 0
                ? [t('Connected as {login}', { login: labels.join(', ') })]
                : []),
            ].join(' · ')}
          />
        </span>
      </span>
      <span
        id={`${id}-action`}
        className="flex h-7 min-w-[76px] flex-none items-center justify-center rounded-lg border border-line-control bg-surface-sheet px-2 text-[12px] font-medium text-secondary transition-colors group-hover:text-main"
      >
        {t('Manage')}
      </span>
    </button>
  )
}
