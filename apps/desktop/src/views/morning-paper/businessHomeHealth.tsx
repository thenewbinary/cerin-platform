import { ArrowUpRight } from 'lucide-react'

import { t } from '../../i18n/index.ts'

import { HomeCard, HomeEmpty } from './businessHomeCards.tsx'

import type { useBusinessHome } from './useBusinessHome.ts'

type Feed = ReturnType<typeof useBusinessHome>

export function HomeHealth({ feed, onSources }: { feed: Feed; onSources: () => void }) {
  const rows = [
    ...feed.servers.flatMap((query, index) =>
      query.isError
        ? []
        : (query.data ?? []).map((server) => ({
            id: `${feed.accounts[index].id}:${server.id}`,
            name: server.name,
            source: `Hetzner · ${feed.accounts[index].label}`,
            state:
              server.status === 'running' ? 'up' : server.status === 'off' ? 'paused' : 'unknown',
            label: server.status,
          })),
    ),
    ...(feed.monitoring.isError ? [] : (feed.monitoring.data?.rows ?? [])).map((row) => ({
      id: `${row.provider}:${row.integrationId}:${row.providerResourceId}`,
      name: row.name,
      source: row.integrationLabel,
      state: row.status,
      label: row.statusLabel,
    })),
  ]
  const errors =
    feed.servers.filter((query) => query.isError).length +
    (feed.monitoring.isError ? 1 : (feed.monitoring.data?.providerErrors.length ?? 0)) +
    (feed.connectors.isError ? 1 : 0)
  const loading =
    feed.connectors.isPending ||
    feed.monitoring.isPending ||
    feed.servers.some((query) => query.isPending)
  const updated = Math.max(
    feed.monitoring.dataUpdatedAt,
    ...feed.servers.map((query) => query.dataUpdatedAt),
  )

  return (
    <HomeCard
      title={t('Computers & services')}
      subtitle={t('Current state')}
      action={onSources}
      actionLabel={t('View source status')}
      footer={
        <>
          <button type="button" onClick={onSources}>
            {t('Sources')} <ArrowUpRight size={12} />
          </button>
          <span>
            {errors
              ? t('Some checks failed')
              : updated
                ? `${t('Checked')} ${new Date(updated).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}`
                : t('Awaiting data')}
          </span>
        </>
      }
    >
      {rows.length > 0 ? (
        <div className="business-home-health">
          {rows.slice(0, 8).map((row) => (
            <div key={row.id} title={`${row.name} · ${row.source} · ${row.label}`}>
              <span>{row.name}</span>
              <span className="business-home-health-track">
                <i data-status={row.state} />
              </span>
              <small>{row.label}</small>
            </div>
          ))}
        </div>
      ) : (
        <HomeEmpty action={onSources} label={t('View sources')}>
          {loading
            ? t('Checking connected services…')
            : errors
              ? t('Could not read service status. Check source access.')
              : t('Connect infrastructure or monitoring to see live service status.')}
        </HomeEmpty>
      )}
      {errors > 0 && rows.length > 0 && (
        <p role="status" className="business-home-note business-home-warning">
          {t('Some sources could not refresh. Their status is unknown.')}
        </p>
      )}
      {rows.length > 8 && (
        <button type="button" className="business-home-text-button" onClick={onSources}>
          {t('More services in Connectors')} <ArrowUpRight size={12} />
        </button>
      )}
    </HomeCard>
  )
}
