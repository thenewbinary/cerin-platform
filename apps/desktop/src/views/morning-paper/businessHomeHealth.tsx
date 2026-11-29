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

/** Hetzner's server states in words; anything else reads Unknown, never a healthy state. */
function hetznerStatus(status: string) {
  switch (status) {
    case 'running':
      return t('Running')
    case 'initializing':
      return t('Initializing')
    case 'starting':
      return t('Starting')
    case 'stopping':
      return t('Stopping')
    case 'off':
      return t('Off')
    case 'rebuilding':
      return t('Rebuilding')
    case 'migrating':
      return t('Migrating')
    case 'deleting':
      return t('Deleting')
    default:
      return t('Unknown')
  }
}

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
            label: hetznerStatus(server.status),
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
  // One count per state as the source names it, problems first.
  const tally = [...new Map(ordered.map((row) => [`${row.state}:${row.label}`, row])).values()].map(
    (row) => ({
      key: `${row.state}:${row.label}`,
      state: row.state,
      label: row.label,
      count: ordered.filter((other) => other.state === row.state && other.label === row.label)
        .length,
    }),
  )

  return (
    <HomeCard
      title={t('Computers & services')}
      badge={t('Live')}
      subtitle={
        <>
          {t('Current state')}
          <span className="sr-only">
            {' '}
            {t('Live status. The reporting period does not change it.')}
          </span>
        </>
      }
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
        <>
          <p className="business-home-tally">
            {tally.map((group) => (
              <span key={group.key} data-state={group.state}>
                <i aria-hidden className="business-home-marker" data-status={group.state} />
                {group.count} {group.label}
              </span>
            ))}
          </p>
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
                    <span className="business-home-health-name">
                      <strong>{row.name}</strong>
                      <small>{row.source}</small>
                    </span>
                    {/* Keyed by state: the chip settles in once when the state changes, never on a poll that keeps it. */}
                    <span className="business-home-status" data-state={row.state} key={row.state}>
                      <i aria-hidden className="business-home-marker" data-status={row.state} />
                      {row.label}
                    </span>
                  </button>
                </li>
              )
            })}
          </ul>
        </>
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
