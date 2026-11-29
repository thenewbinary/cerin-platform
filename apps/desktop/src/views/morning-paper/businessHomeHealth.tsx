import { ArrowUpRight } from 'lucide-react'

import { t } from '../../i18n/index.ts'

import { HomeCard, HomeEmpty } from './businessHomeCards.tsx'
import { homeTime } from './businessHomeFormat.ts'
import { oldestCheck } from './businessHomeSources.ts'

import type { HomeSource, HomeSourceTarget } from './businessHomeSources.ts'
import type { useBusinessHome } from './useBusinessHome.ts'

type Feed = ReturnType<typeof useBusinessHome>
type Row = {
  id: string
  name: string
  source: string
  state: string
  label: string
  checkedAt: number | null
  target: HomeSourceTarget
}

const ROWS = 6

/** Current state of each computer and service, each with the time its own source answered. */
export function HomeHealth({
  feed,
  sources,
  onSources,
  onTarget,
}: {
  feed: Feed
  sources: readonly HomeSource[]
  onSources: () => void
  onTarget: (target: HomeSourceTarget) => void
}) {
  const services = sources.filter((source) => source.group === 'services')
  const failed = services.filter((source) => source.state === 'failed')
  const rows: Row[] = [
    ...feed.servers.flatMap((query, index) => {
      const account = feed.accounts[index]

      if (!account) return []
      const target = { kind: 'hetzner' as const, accountId: account.id }
      const source = `Hetzner · ${account.label}`

      return query.isError
        ? [
            {
              id: `hetzner:${account.id}`,
              name: account.label,
              source,
              state: 'unknown',
              label: t('Unknown'),
              checkedAt: null,
              target,
            },
          ]
        : (query.data ?? []).map((server) => ({
            id: `${account.id}:${String(server.id)}`,
            name: server.name,
            source,
            state:
              server.status === 'running' ? 'up' : server.status === 'off' ? 'paused' : 'unknown',
            label: server.status,
            checkedAt: query.dataUpdatedAt || null,
            target,
          }))
    }),
    ...(feed.monitoring.isError
      ? [
          {
            id: 'monitoring',
            name: t('Monitoring'),
            source: t('Monitoring'),
            state: 'unknown',
            label: t('Unknown'),
            checkedAt: null,
            target: { kind: 'monitoring' as const },
          },
        ]
      : [
          ...(feed.monitoring.data?.rows ?? []).map((row) => ({
            id: `${row.provider}:${row.integrationId}:${row.providerResourceId}`,
            name: row.name,
            source: row.integrationLabel,
            state: row.status,
            label: row.statusLabel,
            checkedAt: feed.monitoring.dataUpdatedAt || null,
            target: { kind: 'monitoring' as const },
          })),
          ...(feed.monitoring.data?.providerErrors ?? []).map((error) => ({
            id: `${error.provider}:${error.integrationId}`,
            name: error.integrationLabel,
            source: error.integrationLabel,
            state: 'unknown',
            label: t('Unknown'),
            checkedAt: null,
            target: { kind: 'monitoring' as const },
          })),
        ]),
  ]
  // Problems first, so a failure is never hidden past the visible rows.
  const ordered = [...rows].sort((a, b) => Number(a.state === 'up') - Number(b.state === 'up'))
  const loading =
    feed.connectors.isPending ||
    feed.monitoring.isPending ||
    feed.servers.some((query) => query.isPending)
  const checked = oldestCheck(services)

  return (
    <HomeCard
      title={t('Computers & services')}
      subtitle={t('Current state')}
      action={onSources}
      actionLabel={t('View source status')}
      className="business-home-card-compact"
      footer={
        <>
          <button type="button" onClick={onSources}>
            {t('Sources')} <ArrowUpRight size={12} />
          </button>
          <span>
            {failed.length
              ? t('{count} could not refresh', { count: String(failed.length) })
              : checked
                ? `${t('Checked')} ${homeTime(checked)}`
                : t('Awaiting data')}
          </span>
        </>
      }
    >
      {ordered.length > 0 ? (
        <ul className="business-home-health">
          {ordered.slice(0, ROWS).map((row) => {
            const detail = `${row.name} · ${row.source} · ${row.label} · ${
              row.checkedAt ? `${t('Checked')} ${homeTime(row.checkedAt)}` : t('Refresh failed')
            }`

            return (
              <li key={row.id}>
                <button
                  type="button"
                  title={detail}
                  aria-label={detail}
                  onClick={() => onTarget(row.target)}
                >
                  <span>{row.name}</span>
                  <span className="business-home-health-track">
                    <i data-status={row.state} />
                  </span>
                  <small>{row.label}</small>
                </button>
              </li>
            )
          })}
        </ul>
      ) : (
        <HomeEmpty compact action={onSources} label={t('View sources')}>
          {loading
            ? t('Checking connected services…')
            : failed.length
              ? t('Could not read service status. Check source access.')
              : t('Connect infrastructure or monitoring to see live service status.')}
        </HomeEmpty>
      )}
      {ordered.length > ROWS && (
        <details className="business-home-more">
          <summary>
            {t('Show all')} ({ordered.length})
          </summary>
          {ordered.slice(ROWS).map((row) => (
            <button type="button" key={row.id} onClick={() => onTarget(row.target)}>
              {row.name} · {row.label}
            </button>
          ))}
        </details>
      )}
    </HomeCard>
  )
}
