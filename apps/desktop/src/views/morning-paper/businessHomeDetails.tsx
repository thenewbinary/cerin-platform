import { ArrowUpRight } from 'lucide-react'

import { Modal } from '../../components/Modal.tsx'
import { t } from '../../i18n/index.ts'

import { homeSourceName, homeTime, homeXLabel } from './businessHomeFormat.ts'

import type { HomeSource, HomeSourceTarget } from './businessHomeSources.ts'
import type { HomeActivityReading } from './homeCalendarTypes.ts'
import type { useBusinessHome } from './useBusinessHome.ts'

export type HomeDetail = { kind: 'sources' } | { kind: 'activity'; date?: string } | null

type Props = {
  feed: ReturnType<typeof useBusinessHome>
  sources: readonly HomeSource[]
  activeDays: HomeActivityReading['days']
  teamId: string
  detail: HomeDetail
  onClose: () => void
  onOpenConnectors: () => void
  onTarget: (target: HomeSourceTarget) => void
}

function sourceState(source: HomeSource) {
  const at = source.checkedAt

  switch (source.state) {
    case 'current':
      return at ? `${t('Checked')} ${homeTime(at)}` : t('Checked')
    case 'stale':
      return `${t('Last checked over an hour ago')} · ${homeTime(at, true)}`
    case 'running':
      return t('This source is refreshing.')
    case 'empty':
      return t('Awaiting data')
    case 'loading':
      return t('Loading…')
    case 'failed': {
      const reason =
        source.reason === 'not_connected'
          ? t('Not connected')
          : source.reason === 'runtime'
            ? t('Runtime unavailable')
            : source.reason === 'check'
              ? t('Check failed')
              : t('Read failed · check access')

      return at ? `${reason} · ${t('Last success')} ${homeTime(at, true)}` : reason
    }
  }
}

function SourceRow({
  source,
  onTarget,
}: {
  source: HomeSource
  onTarget: (target: HomeSourceTarget) => void
}) {
  const name = homeSourceName(source)

  return (
    <div className="business-home-source" data-kind={source.kind} data-state={source.state}>
      <strong>
        {source.kind === 'panel' && source.parent ? <small>{source.parent} · </small> : null}
        {name}
      </strong>
      <span>{sourceState(source)}</span>
      {source.target ? (
        <button
          type="button"
          aria-label={t('Open {name}', { name })}
          onClick={() => onTarget(source.target!)}
        >
          <ArrowUpRight size={13} />
        </button>
      ) : (
        <i />
      )}
    </div>
  )
}

export function HomeDetails({
  feed,
  sources,
  activeDays,
  teamId,
  detail,
  onClose,
  onOpenConnectors,
  onTarget,
}: Props) {
  const inventory = feed.connectors.isError
    ? []
    : Object.entries(feed.connectors.data ?? {}).flatMap(([provider, value]) =>
        Array.isArray(value) && value.length ? [{ name: provider, count: value.length }] : [],
      )
  const personal = feed.personal.isError
    ? []
    : (feed.personal.data ?? []).filter(
        (credential) => !credential.teamId || credential.teamId === teamId,
      )
  const failed = sources.filter((source) => source.state === 'failed')
  const groups = [
    { key: 'business', name: t('Business trends') },
    { key: 'services', name: t('Computers & services') },
    { key: 'work', name: t('Work in motion') },
  ] as const
  const go = (target: HomeSourceTarget) => {
    onClose()
    onTarget(target)
  }

  return (
    <Modal
      open={detail !== null}
      onClose={onClose}
      title={detail?.kind === 'activity' ? t('Activity') : t('Sources')}
      width={640}
    >
      <div className="business-home-details">
        {detail?.kind === 'activity' ? (
          <>
            <p>
              {t(
                'Distinct conversations active each day, based on transcript turns in your time zone. Updated every five minutes. This measures activity, not completed tasks.',
              )}
            </p>
            {feed.activity.data?.capped && (
              <p role="status">
                {t('Partial history: showing the most recent 2,000 conversations.')}
              </p>
            )}
            {feed.activity.isError ? (
              <p role="status">{t('Execution history could not refresh.')}</p>
            ) : (
              <table>
                <thead>
                  <tr>
                    <th>{t('Date')}</th>
                    <th>{t('Active conversations')}</th>
                  </tr>
                </thead>
                <tbody>
                  {activeDays.map((day) => (
                    <tr key={day.date} aria-current={day.date === detail.date ? 'date' : undefined}>
                      <td>{homeXLabel(day.date, true)}</td>
                      <td>{day.active}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </>
        ) : (
          <>
            <p>
              {t(
                'Home lists every source it reads and when it last responded. Failed reads are never shown as current.',
              )}
            </p>
            {failed.length > 0 && (
              <>
                <h3>{t('Needs attention')}</h3>
                {failed.map((source) => (
                  <SourceRow key={`failed:${source.id}`} source={source} onTarget={go} />
                ))}
              </>
            )}
            {groups.map((group) => (
              <div key={group.key}>
                <h3>{group.name}</h3>
                {sources
                  .filter((source) => source.group === group.key)
                  .map((source) => (
                    <SourceRow key={source.id} source={source} onTarget={go} />
                  ))}
              </div>
            ))}
            <h3>{t('Team connections')}</h3>
            <p>
              {t(
                'These connections are registered in Cerin. Registration alone does not confirm access to the source.',
              )}
            </p>
            {feed.connectors.isError ? (
              <p role="status">{t('Could not refresh connections.')}</p>
            ) : (
              inventory.map((item) => (
                <div className="business-home-source" key={item.name}>
                  <strong>{item.name}</strong>
                  <span>{item.count}</span>
                  <i />
                </div>
              ))
            )}
            <h3>{t('Your accounts')}</h3>
            {feed.personal.isError ? (
              <p role="status">{t('Could not refresh your accounts.')}</p>
            ) : (
              personal.map((item) => (
                <div className="business-home-source" key={item.id}>
                  <strong>{item.provider}</strong>
                  <span>{item.login}</span>
                  <i />
                </div>
              ))
            )}
            <button
              type="button"
              onClick={() => {
                onClose()
                onOpenConnectors()
              }}
            >
              {t('Manage connections')} <ArrowUpRight size={14} />
            </button>
          </>
        )}
      </div>
    </Modal>
  )
}
